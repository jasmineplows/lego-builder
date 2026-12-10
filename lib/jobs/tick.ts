import { randomUUID } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import type { InventoryItem } from "../inventory/parse";
import type { Build } from "../geometry/model";
import { KID_MESSAGES, MAX_ATTEMPTS, checkReply, designParams } from "../claude/design";
import { SYSTEM_PROMPT, repairMessage, requestMessage } from "../claude/prompt";
import { attemptLog, attemptStartLog } from "../claude/log";
import type { EmailMessage } from "./email";

export type Job = {
  id: string;
  status: "queued" | "running" | "done" | "failed";
  request: string;
  size: Build["size"];
  mode: Build["mode"];
  email: string;
  inventory: InventoryItem[];
  seq: number;
  createdAt: number;
  round?: number; // 0 = first design, then 1..3 fix rounds
  messages?: Anthropic.Beta.BetaMessageParam[];
  batchId?: string;
  submittedAt?: number;
  buildId?: string;
  message?: string; // kid-facing reason when failed
};

export type TickDeps = {
  getJob(id: string): Promise<Job | null>;
  saveJob(job: Job): Promise<void>;
  saveBuild(build: Build): Promise<void>;
  batches: {
    create(params: Anthropic.Beta.Messages.BatchCreateParams): Promise<{ id: string }>;
    retrieve(id: string): Promise<{ processing_status: string }>;
    results(id: string): Promise<AsyncIterable<Anthropic.Beta.Messages.BetaMessageBatchIndividualResponse>>;
    cancel?(id: string): Promise<unknown>;
  };
  enqueue(t: { id: string; seq: number; delaySeconds: number }): Promise<void>;
  sendEmail(msg: EmailMessage): Promise<void>;
  now(): number;
  appUrl: string;
};

const GIVE_UP_MS = 60 * 60_000;
const FAST_POLL_MS = 10 * 60_000;

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function tick({ id, seq }: { id: string; seq: number }, deps: TickDeps): Promise<void> {
  const job = await deps.getJob(id);
  if (!job || job.seq !== seq || job.status === "done" || job.status === "failed") return;
  const now = deps.now();
  const round = job.round ?? 0;
  const messages = job.messages ?? [{ role: "user", content: requestMessage({ request: job.request, size: job.size, mode: job.mode, items: job.inventory }) }];

  const advance = async (next: Partial<Job>) => {
    Object.assign(job, next, { seq: job.seq + 1 });
    await deps.saveJob(job);
    const fast = now - (job.submittedAt ?? now) < FAST_POLL_MS;
    await deps.enqueue({ id, seq: job.seq, delaySeconds: fast ? 60 : 120 });
  };

  const submit = async (msgs: Anthropic.Beta.BetaMessageParam[], r: number) => {
    const last = msgs[msgs.length - 1].content;
    const requestChars = typeof last === "string" ? last.length : JSON.stringify(last).length;
    console.log("design-start", JSON.stringify(attemptStartLog({ attempt: r + 1, size: job.size, effort: "high", requestChars, systemChars: SYSTEM_PROMPT.length })));
    const batch = await deps.batches.create({ requests: [{ custom_id: id, params: designParams(msgs) }] });
    await advance({ status: "running", batchId: batch.id, submittedAt: now, round: r, messages: msgs });
  };

  const finish = async (next: Pick<Job, "status"> & Partial<Job>, parts: number, title = "") => {
    Object.assign(job, next, { seq: job.seq + 1 });
    await deps.saveJob(job);
    console.log("design-done", JSON.stringify({ ms: now - job.createdAt, attempts: round + 1, parts, ok: job.status === "done" }));
    if (job.status === "done") {
      const link = `${deps.appUrl}/build/${job.buildId}`;
      await deps.sendEmail({
        to: job.email,
        subject: `Your ${title} is ready!`,
        text: `Your build "${title}" is ready! Open it here: ${link}`,
        html: `<p>Your build <b>${escapeHtml(title)}</b> is ready!</p><p><a href="${link}">Open it here</a></p>`,
      });
    } else {
      const reason = job.message ?? KID_MESSAGES.generic;
      await deps.sendEmail({
        to: job.email,
        subject: "Your build didn't work this time",
        text: `Sorry, your build "${job.request}" didn't work. ${reason} Try again: ${deps.appUrl}`,
        html: `<p>Sorry, your build <b>${escapeHtml(job.request)}</b> didn't work. ${escapeHtml(reason)}</p><p><a href="${deps.appUrl}">Try again</a></p>`,
      });
    }
  };
  const fail = (message: string) => finish({ status: "failed", message }, 0);

  if (job.status === "queued") {
    console.log("job-tick", JSON.stringify({ id, seq, status: job.status, round, batch: "" }));
    return submit(messages, 0);
  }

  const batchId = job.batchId ?? "";
  const { processing_status } = await deps.batches.retrieve(batchId);
  console.log("job-tick", JSON.stringify({ id, seq, status: job.status, round, batch: processing_status }));
  const overdue = now - job.createdAt > GIVE_UP_MS;
  if (processing_status !== "ended") {
    if (!overdue) return advance({});
    await deps.batches.cancel?.(batchId);
    return fail(KID_MESSAGES.tooSlow);
  }

  let entry: Anthropic.Beta.Messages.BetaMessageBatchIndividualResponse | undefined;
  for await (const r of await deps.batches.results(batchId)) if (r.custom_id === id) entry = r;
  if (entry?.result.type !== "succeeded") return fail(KID_MESSAGES.generic);

  const message = entry.result.message;
  const checked = checkReply(message, job);
  const thinkingChars = message.content.reduce((n, b) => n + (b.type === "thinking" ? b.thinking.length : 0), 0);
  const textChars = message.content.reduce((n, b) => n + (b.type === "text" ? b.text.length : 0), 0);
  const partCount = checked.kind === "ok" ? checked.build.parts.length : checked.kind === "fix" ? checked.parts : 0;
  console.log(
    "design-attempt",
    JSON.stringify(
      attemptLog({
        attempt: round + 1, startedAt: job.submittedAt ?? now, now, usage: message.usage, stopReason: message.stop_reason,
        partCount, errorCount: checked.kind === "fix" ? checked.errors.length : 0, thinkingChars, textChars,
      }),
    ),
  );

  if (checked.kind === "fail") return fail(checked.kidMessage);
  if (checked.kind === "fix") {
    if (round + 1 >= MAX_ATTEMPTS) return finish({ status: "failed", message: KID_MESSAGES.tooTricky }, partCount);
    if (overdue) return finish({ status: "failed", message: KID_MESSAGES.tooSlow }, partCount);
    return submit([...messages, { role: "assistant", content: message.content }, { role: "user", content: repairMessage(checked.errors, round + 1, MAX_ATTEMPTS) }], round + 1);
  }

  const build: Build = { ...checked.build, id: randomUUID(), createdAt: new Date(now).toISOString() };
  await deps.saveBuild(build);
  return finish({ status: "done", buildId: build.id }, build.parts.length, build.title);
}
