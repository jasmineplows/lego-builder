import { describe, expect, it, vi } from "vitest";
import { tick, type Job, type TickDeps } from "../lib/jobs/tick";
import { BUILD_SCHEMA, SYSTEM_PROMPT } from "../lib/claude/prompt";

const APP = "https://brick.example";
const T0 = Date.parse("2026-12-10T12:00:00Z");

const goodParts = Array.from({ length: 8 }, (_, i) => ({ part: "3001", color: "Red", x: 10, y: i * 3, z: 10, rot: 0 }));
const badParts = [...goodParts, { part: "3001", color: "Red", x: 30, y: 0, z: 30, rot: 0 }];
const reply = (parts: unknown[], title = "Red Tower") => ({
  role: "assistant",
  content: [{ type: "text", text: JSON.stringify({ title, description: "A tall tower!", parts }) }],
  stop_reason: "end_turn",
  usage: { input_tokens: 10, output_tokens: 20 },
});

function newJob(over: Partial<Job> = {}): Job {
  return {
    id: "job1",
    status: "queued",
    request: "a red tower",
    size: "S",
    mode: "dream",
    email: "kid@example.com",
    inventory: [],
    seq: 1,
    createdAt: T0,
    ...over,
  } as Job;
}

type Result = { custom_id: string; result: { type: "succeeded"; message: unknown } | { type: "errored" | "expired" | "canceled"; error?: unknown } };

function harness(job: Job, opts: { status?: "in_progress" | "ended"; results?: Result[]; now?: number } = {}) {
  let saved: Job = structuredClone(job);
  let batchN = 0;
  const deps = {
    getJob: vi.fn(async () => structuredClone(saved)),
    saveJob: vi.fn(async (j: Job) => {
      saved = structuredClone(j);
    }),
    saveBuild: vi.fn(async () => {}),
    batches: {
      create: vi.fn(async () => ({ id: `batch_${++batchN}` })),
      retrieve: vi.fn(async () => ({ processing_status: opts.status ?? "ended" })),
      results: vi.fn(async () =>
        (async function* () {
          for (const r of opts.results ?? []) yield r;
        })(),
      ),
    },
    enqueue: vi.fn(async () => {}),
    sendEmail: vi.fn(async () => {}),
    render: vi.fn(() => [Buffer.from("png")]),
    now: () => opts.now ?? T0 + 5 * 60_000,
    appUrl: APP,
  };
  return { deps: deps as unknown as TickDeps & typeof deps, job: () => saved };
}

const firstReq = (h: ReturnType<typeof harness>) => (h.deps.batches.create.mock.calls[0] as unknown as [{ requests: { custom_id: string; params: Record<string, unknown> }[] }])[0].requests[0].params;
const enqueuedSeq = (h: ReturnType<typeof harness>) => (h.deps.enqueue.mock.calls.at(-1) as unknown as [{ id: string; seq: number; delaySeconds: number }])[0];

describe("tick state machine", () => {
  it("queued: submits one batch with the same model, prompt, schema, adaptive thinking and the size's effort, then re-enqueues", async () => {
    const h = harness(newJob());
    await tick({ id: "job1", seq: 1 }, h.deps);
    expect(h.deps.batches.create).toHaveBeenCalledTimes(1);
    const p = firstReq(h);
    expect(p.model).toBe("claude-opus-5-5");
    expect(p.system).toBe(SYSTEM_PROMPT);
    expect(p.thinking).toEqual({ type: "adaptive" });
    expect(p.output_config).toMatchObject({ effort: "medium", format: { type: "json_schema", schema: BUILD_SCHEMA } });
    expect(p).not.toHaveProperty("fallbacks");
    expect(p).not.toHaveProperty("stream");
    expect(h.job()).toMatchObject({ status: "running", batchId: "batch_1" });
    const e = enqueuedSeq(h);
    expect(e.id).toBe("job1");
    expect(e.seq).toBe(h.job().seq);
    expect(e.seq).toBeGreaterThan(1);
    expect(e.delaySeconds).toBeGreaterThanOrEqual(30);
    expect(e.delaySeconds).toBeLessThanOrEqual(120);
    expect(h.deps.sendEmail).not.toHaveBeenCalled();
  });

  it("effort is medium / high / xhigh for S / M / L", async () => {
    const expected = { S: "medium", M: "high", L: "xhigh" } as const;
    for (const size of ["S", "M", "L"] as const) {
      const h = harness(newJob({ size }));
      await tick({ id: "job1", seq: 1 }, h.deps);
      expect((firstReq(h).output_config as { effort: string }).effort, size).toBe(expected[size]);
    }
  });

  it("in progress: no new batch, just re-enqueues with the next seq", async () => {
    const h = harness(newJob({ status: "running", batchId: "batch_9", seq: 4 }), { status: "in_progress" });
    await tick({ id: "job1", seq: 4 }, h.deps);
    expect(h.deps.batches.create).not.toHaveBeenCalled();
    expect(h.deps.saveBuild).not.toHaveBeenCalled();
    expect(enqueuedSeq(h).seq).toBe(5);
    expect(h.job()).toMatchObject({ status: "running", batchId: "batch_9", seq: 5 });
  });

  it("valid result: after the look-again round, saves the build, marks done, emails the absolute build link once, stops ticking", async () => {
    const h = harness(newJob({ status: "running", batchId: "batch_1", seq: 2 }), { results: [{ custom_id: "job1", result: { type: "succeeded", message: reply(goodParts) } }] });
    await tick({ id: "job1", seq: 2 }, h.deps);
    expect(h.deps.saveBuild).not.toHaveBeenCalled();
    h.deps.enqueue.mockClear();
    await tick({ id: "job1", seq: h.job().seq }, h.deps);
    expect(h.deps.saveBuild).toHaveBeenCalledTimes(1);
    const build = (h.deps.saveBuild.mock.calls[0] as unknown as [{ id: string; title: string; parts: unknown[]; steps: unknown[]; request: string }])[0];
    expect(build.parts).toHaveLength(8);
    expect(build.steps.length).toBeGreaterThan(0);
    expect(build.title).toBe("Red Tower");
    expect(build.request).toBe("a red tower");
    expect(h.job()).toMatchObject({ status: "done", buildId: build.id });
    expect(h.deps.sendEmail).toHaveBeenCalledTimes(1);
    const mail = JSON.stringify(h.deps.sendEmail.mock.calls[0]);
    expect(mail).toContain("kid@example.com");
    expect(mail).toContain("Red Tower");
    expect(mail).toContain(`${APP}/build/${build.id}`);
    expect(h.deps.enqueue).not.toHaveBeenCalled();
  });

  it("invalid result: submits a fix batch with the earlier reply and the checker errors, then re-enqueues", async () => {
    const h = harness(newJob({ status: "running", batchId: "batch_0", seq: 2 }), { results: [{ custom_id: "job1", result: { type: "succeeded", message: reply(badParts) } }] });
    await tick({ id: "job1", seq: 2 }, h.deps);
    expect(h.deps.batches.create).toHaveBeenCalledTimes(1);
    const msgs = firstReq(h).messages as { role: string; content: unknown }[];
    expect(msgs.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(JSON.stringify(msgs[2].content)).toMatch(/The checker found 1 problem/);
    expect(JSON.stringify(msgs[2].content)).toMatch(/not connected/);
    expect((firstReq(h).output_config as { effort: string }).effort).toBe("medium");
    expect(h.job()).toMatchObject({ status: "running", batchId: "batch_1" });
    expect(h.deps.saveBuild).not.toHaveBeenCalled();
    expect(h.deps.sendEmail).not.toHaveBeenCalled();
    expect(enqueuedSeq(h).seq).toBe(3);
  });

  it("fails after the third fix round, emails a failure with a try-again link, and stops", async () => {
    // Run the whole chain: first design + 3 fix rounds, every reply invalid.
    const h = harness(newJob(), { results: [{ custom_id: "job1", result: { type: "succeeded", message: reply(badParts) } }] });
    for (let i = 0; i < 10 && !["done", "failed"].includes(h.job().status); i++) await tick({ id: "job1", seq: h.job().seq }, h.deps);
    expect(h.deps.batches.create).toHaveBeenCalledTimes(4);
    expect(h.job().status).toBe("failed");
    expect(h.deps.saveBuild).not.toHaveBeenCalled();
    expect(h.deps.sendEmail).toHaveBeenCalledTimes(1);
    const mail = JSON.stringify(h.deps.sendEmail.mock.calls[0]);
    expect(mail).toMatch(/fail|couldn't|could not|didn't work/i);
    expect(mail).toMatch(/try again/i);
    expect(mail).toContain(APP);
  });

  it("idempotent replay: a duplicate or stale tick does nothing", async () => {
    const h = harness(newJob());
    await tick({ id: "job1", seq: 1 }, h.deps);
    await tick({ id: "job1", seq: 1 }, h.deps); // QStash redelivery of the same message
    expect(h.deps.batches.create).toHaveBeenCalledTimes(1);
    expect(h.deps.enqueue).toHaveBeenCalledTimes(1);
  });

  it("idempotent replay: ticks for a finished job do nothing", async () => {
    for (const status of ["done", "failed"] as const) {
      const h = harness(newJob({ status, seq: 3, batchId: "batch_1" }), { results: [{ custom_id: "job1", result: { type: "succeeded", message: reply(goodParts) } }] });
      await tick({ id: "job1", seq: 3 }, h.deps);
      expect(h.deps.batches.create).not.toHaveBeenCalled();
      expect(h.deps.saveBuild).not.toHaveBeenCalled();
      expect(h.deps.sendEmail).not.toHaveBeenCalled();
      expect(h.deps.enqueue).not.toHaveBeenCalled();
    }
  });

  it("unknown job id does nothing", async () => {
    const h = harness(newJob());
    h.deps.getJob.mockResolvedValueOnce(null as never);
    await tick({ id: "nope", seq: 1 }, h.deps);
    expect(h.deps.batches.create).not.toHaveBeenCalled();
    expect(h.deps.enqueue).not.toHaveBeenCalled();
  });

  it("a batch error marks the job failed and emails", async () => {
    for (const type of ["errored", "expired", "canceled"] as const) {
      const h = harness(newJob({ status: "running", batchId: "batch_1", seq: 2 }), { results: [{ custom_id: "job1", result: { type } }] });
      await tick({ id: "job1", seq: 2 }, h.deps);
      expect(h.job().status, type).toBe("failed");
      expect(h.deps.sendEmail).toHaveBeenCalledTimes(1);
      expect(h.deps.enqueue).not.toHaveBeenCalled();
    }
  });

  it("gives up after about 60 minutes in total", async () => {
    const h = harness(newJob({ status: "running", batchId: "batch_1", seq: 7 }), { status: "in_progress", now: T0 + 61 * 60_000 });
    await tick({ id: "job1", seq: 7 }, h.deps);
    expect(h.job().status).toBe("failed");
    expect(h.deps.sendEmail).toHaveBeenCalledTimes(1);
    expect(h.deps.enqueue).not.toHaveBeenCalled();
  });
});
