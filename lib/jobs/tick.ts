import { randomUUID } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import type { InventoryItem } from "../inventory/parse";
import type { Build } from "../geometry/model";
import { KID_MESSAGES, MAX_ATTEMPTS, checkReply, designParams } from "../claude/design";
import { SYSTEM_PROMPT, lookAgainMessage, repairMessage, requestMessage } from "../claude/prompt";
import { attemptLog, attemptStartLog } from "../claude/log";
import type { EmailMessage } from "./email";
import { isOutOfCredit } from "./credit";

type Design = Omit<Build, "id" | "createdAt">;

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
  round?: number; // 0 = first design, then fix rounds, the look-again round and its fix rounds
  messages?: Anthropic.Beta.BetaMessageParam[];
  batchId?: string;
  submittedAt?: number;
  buildId?: string;
  message?: string; // kid-facing reason when failed
  fallback?: Design; // the valid build sent for a look-again; delivered if the look-again doesn't work out
  lookRound?: number; // round of the look-again batch
  holdSince?: number; // when we started waiting to retry a submit
  heldMs?: number; // total time spent waiting to retry, not counted toward the build limits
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
  alertOutOfCredit(): Promise<void>;
  /** PNG pictures of a (posed) build from a few angles, for the look-again round. */
  render(build: Pick<Build, "parts" | "poses">): Buffer[];
  now(): number;
  appUrl: string;
};

const GIVE_UP_MS = 60 * 60_000; // no valid build yet: fail after this
const LOOK_GIVE_UP_MS = 90 * 60_000; // look-again under way: deliver the fallback after this
const LOOK_FIX_ROUNDS = 2;
const FAST_POLL_MS = 10 * 60_000;
const CREDIT_RETRY_MS = 20 * 60_000;
const CREDIT_GIVE_UP_MS = 48 * 60 * 60_000;

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function tick({ id, seq }: { id: string; seq: number }, deps: TickDeps): Promise<void> {
  const job = await deps.getJob(id);
  if (!job || job.seq !== seq || job.status === "done" || job.status === "failed") return;
  const now = deps.now();
  if (job.holdSince !== undefined) {
    job.heldMs = (job.heldMs ?? 0) + now - job.holdSince;
    delete job.holdSince;
  }
  const round = job.round ?? 0;
  const messages = job.messages ?? [{ role: "user", content: requestMessage({ request: job.request, size: job.size, mode: job.mode, items: job.inventory }) }];
  const fallback = job.fallback;
  let usedFallback = false;

  const advance = async (next: Partial<Job>, delayMs?: number) => {
    Object.assign(job, next, { seq: job.seq + 1 });
    await deps.saveJob(job);
    const fast = now - (job.submittedAt ?? now) < FAST_POLL_MS;
    await deps.enqueue({ id, seq: job.seq, delaySeconds: delayMs === undefined ? (fast ? 60 : 120) : delayMs / 1000 });
  };

  const submit = async (msgs: Anthropic.Beta.BetaMessageParam[], r: number, next: Partial<Job> = {}) => {
    const last = msgs[msgs.length - 1].content ?? "";
    let requestChars = 0; // text only: pictures are not counted
    if (typeof last === "string") requestChars = last.length;
    else for (const b of last) if (b.type === "text") requestChars += b.text.length;
    const lookAgain = (next.fallback ?? fallback) !== undefined;
    const params = designParams(msgs, job.size);
    console.log("design-start", JSON.stringify(attemptStartLog({ attempt: r + 1, size: job.size, model: params.model, effort: params.output_config?.effort ?? "high", requestChars, systemChars: SYSTEM_PROMPT.length, lookAgain })));
    let batch: { id: string };
    try {
      batch = await deps.batches.create({ requests: [{ custom_id: id, params }] });
    } catch (e) {
      if (!isOutOfCredit(e)) throw e;
      await deps.alertOutOfCredit();
      if ((job.heldMs ?? 0) + CREDIT_RETRY_MS > CREDIT_GIVE_UP_MS) return fail(KID_MESSAGES.generic);
      return advance({ holdSince: now }, CREDIT_RETRY_MS);
    }
    await advance({ status: "running", batchId: batch.id, submittedAt: now, round: r, messages: msgs, ...next });
  };

  const finish = async (next: Pick<Job, "status"> & Partial<Job>, parts: number, title = "") => {
    Object.assign(job, next, { seq: job.seq + 1 });
    await deps.saveJob(job);
    console.log("design-done", JSON.stringify({ ms: now - job.createdAt, attempts: round + 1, parts, ok: job.status === "done", lookAgain: job.lookRound === undefined ? 0 : 1, fallback: usedFallback ? 1 : 0 }));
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
  const deliver = async (design: Design) => {
    const build: Build = { ...design, id: randomUUID(), createdAt: new Date(now).toISOString() };
    await deps.saveBuild(build);
    return finish({ status: "done", buildId: build.id }, build.parts.length, build.title);
  };
  // After the look-again has started, every dead end delivers the valid build from before it.
  const fail = (message: string) => {
    if (!fallback) return finish({ status: "failed", message }, 0);
    usedFallback = true;
    return deliver(fallback);
  };

  if (job.status === "queued") {
    console.log("job-tick", JSON.stringify({ id, seq, status: job.status, round, batch: "" }));
    return submit(messages, 0);
  }

  const batchId = job.batchId ?? "";
  const { processing_status } = await deps.batches.retrieve(batchId);
  console.log("job-tick", JSON.stringify({ id, seq, status: job.status, round, batch: processing_status }));
  const overdue = now - job.createdAt - (job.heldMs ?? 0) > (fallback ? LOOK_GIVE_UP_MS : GIVE_UP_MS);
  if (processing_status !== "ended") {
    if (!overdue) return advance({});
    await deps.batches.cancel?.(batchId);
    return fail(KID_MESSAGES.tooSlow);
  }

  let entry: Anthropic.Beta.Messages.BetaMessageBatchIndividualResponse | undefined;
  for await (const r of await deps.batches.results(batchId)) if (r.custom_id === id) entry = r;
  if (entry?.result.type === "errored" && isOutOfCredit(entry.result.error)) return submit(messages, round);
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
        partCount, errorCount: checked.kind === "fix" ? checked.errors.length : 0, thinkingChars, textChars, lookAgain: !!fallback,
      }),
    ),
  );

  if (checked.kind === "fail") return fail(checked.kidMessage);
  const reply: Anthropic.Beta.BetaMessageParam = { role: "assistant", content: message.content };
  if (checked.kind === "fix") {
    if (fallback) {
      const fixRound = round + 1 - (job.lookRound ?? round);
      if (fixRound > LOOK_FIX_ROUNDS || overdue) return fail(KID_MESSAGES.tooTricky);
      return submit([...messages, reply, { role: "user", content: repairMessage(checked.errors, fixRound, LOOK_FIX_ROUNDS) }], round + 1);
    }
    if (round + 1 >= MAX_ATTEMPTS) return finish({ status: "failed", message: KID_MESSAGES.tooTricky }, partCount);
    if (overdue) return finish({ status: "failed", message: KID_MESSAGES.tooSlow }, partCount);
    return submit([...messages, reply, { role: "user", content: repairMessage(checked.errors, round + 1, MAX_ATTEMPTS) }], round + 1);
  }

  if (fallback || overdue) return deliver(checked.build);
  let pngs: Buffer[];
  const t = performance.now();
  try {
    pngs = deps.render(checked.build);
  } catch (e) {
    console.log("look-render-error", JSON.stringify({ error: (e as Error).name }));
    return deliver(checked.build);
  }
  console.log("look-render", JSON.stringify({ ms: Math.round(performance.now() - t), images: pngs.length, bytes: pngs.reduce((n, p) => n + p.length, 0) }));
  const look: Anthropic.Beta.BetaMessageParam = {
    role: "user",
    content: [
      ...pngs.map((p) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/png" as const, data: p.toString("base64") } })),
      { type: "text", text: lookAgainMessage({ request: job.request, size: job.size, items: job.inventory }) },
    ],
  };
  return submit([...messages, reply, look], round + 1, { fallback: checked.build, lookRound: round + 1 });
}
