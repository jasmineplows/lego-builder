import { beforeEach, describe, expect, it, vi } from "vitest";
import { tick, type Job, type TickDeps } from "../lib/jobs/tick";
import { KID_MESSAGES } from "../lib/claude/design";
import { alertOutOfCredit, isOutOfCredit } from "../lib/jobs/credit";

const redis = vi.hoisted(() => {
  const counts = new Map<string, number>();
  const expire = vi.fn(async () => 1);
  const incr = vi.fn(async (k: string) => {
    counts.set(k, (counts.get(k) ?? 0) + 1);
    return counts.get(k)!;
  });
  return { counts, expire, incr };
});
vi.mock("server-only", () => ({}));
vi.mock("@upstash/redis", () => ({ Redis: class { incr = redis.incr; expire = redis.expire; } }));

const T0 = Date.parse("2026-12-10T12:00:00Z");
const MIN = 60_000;
const HOUR = 60 * MIN;

const CREDIT_MESSAGE = "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.";
const creditError = () => Object.assign(new Error(`400 {"type":"error","error":{"type":"invalid_request_error","message":"${CREDIT_MESSAGE}"}}`), { status: 400 });
const billingError = () => Object.assign(new Error("402 billing_error"), { status: 402 });
const erroredResult = (error: { type: string; message: string }) => ({ custom_id: "job1", result: { type: "errored", error: { type: "error", error, request_id: null } } });

const goodParts = Array.from({ length: 20 }, (_, i) => ({ part: "3001", color: "Red", x: 10, y: i * 3, z: 10, rot: 0 }));
const goodReply = {
  role: "assistant",
  content: [{ type: "text", text: JSON.stringify({ title: "Red Tower", description: "A tall tower!", parts: goodParts }) }],
  stop_reason: "end_turn",
  usage: { input_tokens: 10, output_tokens: 20 },
};
const FORBIDDEN = /credit|billing|\bAPI\b|error|resting/i;

function newJob(over: Partial<Job> = {}): Job {
  return { id: "job1", status: "queued", request: "a red tower", size: "M", mode: "dream", email: "kid@example.com", inventory: [], seq: 1, createdAt: T0, ...over } as Job;
}

function harness(job: Job) {
  let saved: Job = structuredClone(job);
  const clock = { now: T0 };
  let results: unknown[] = [];
  const deps = {
    getJob: vi.fn(async () => structuredClone(saved)),
    saveJob: vi.fn(async (j: Job) => void (saved = structuredClone(j))),
    saveBuild: vi.fn(async () => {}),
    batches: {
      create: vi.fn(async () => ({ id: "batch_1" })),
      retrieve: vi.fn(async () => ({ processing_status: "ended" })),
      results: vi.fn(async () =>
        (async function* () {
          for (const r of results) yield r;
        })(),
      ),
    },
    enqueue: vi.fn(async () => {}),
    sendEmail: vi.fn(async () => {}),
    alertOutOfCredit: vi.fn(async () => {}),
    render: vi.fn(() => [Buffer.from("png")]),
    now: () => clock.now,
    appUrl: "https://brick.example",
  };
  const run = () => tick({ id: "job1", seq: saved.seq }, deps as unknown as TickDeps);
  return { deps, clock, run, job: () => saved, setResults: (r: unknown[]) => void (results = r) };
}
const lastRetry = (h: ReturnType<typeof harness>) => (h.deps.enqueue.mock.calls.at(-1) as unknown as [{ id: string; seq: number; delaySeconds: number }])[0];

describe("out of Claude credit: the player sees nothing", () => {
  it.each([
    ["a 400 credit-balance error on batch create", creditError],
    ["a 402 billing error on batch create", billingError],
  ])("%s keeps the job queued, says nothing, and retries in 15 to 30 minutes", async (_n, boom) => {
    const h = harness(newJob());
    h.deps.batches.create.mockRejectedValueOnce(boom());
    await expect(h.run()).resolves.toBeUndefined();
    expect(h.job().status).toBe("queued");
    expect(h.job().message).toBeUndefined();
    expect(JSON.stringify(h.job())).not.toMatch(FORBIDDEN);
    expect(h.deps.sendEmail).not.toHaveBeenCalled();
    expect(h.deps.alertOutOfCredit).toHaveBeenCalledTimes(1);
    const retry = lastRetry(h);
    expect(retry.seq).toBe(h.job().seq);
    expect(retry.seq).toBeGreaterThan(1);
    expect(retry.delaySeconds).toBeGreaterThanOrEqual(15 * 60);
    expect(retry.delaySeconds).toBeLessThanOrEqual(30 * 60);
  });

  it("a credit failure inside the batch results resubmits later and the job stays running", async () => {
    const h = harness(newJob({ status: "running", batchId: "batch_0", submittedAt: T0, round: 0, messages: [{ role: "user", content: "a red tower" }] }));
    h.setResults([erroredResult({ type: "invalid_request_error", message: CREDIT_MESSAGE })]);
    h.deps.batches.create.mockRejectedValueOnce(creditError());
    await h.run();
    expect(h.job().status).toBe("running");
    expect(h.job().message).toBeUndefined();
    expect(h.deps.alertOutOfCredit).toHaveBeenCalledTimes(1);
    expect(h.deps.sendEmail).not.toHaveBeenCalled();
    expect(lastRetry(h).delaySeconds).toBeGreaterThanOrEqual(15 * 60);
  });

  it("once credit is back the retry submits, the build finishes, and the usual build-ready email goes out", async () => {
    const h = harness(newJob());
    h.deps.batches.create.mockRejectedValueOnce(creditError());
    await h.run();
    h.clock.now = T0 + 20 * MIN;
    await h.run();
    expect(h.deps.batches.create).toHaveBeenCalledTimes(2);
    expect(h.job()).toMatchObject({ status: "running", batchId: "batch_1" });
    h.setResults([{ custom_id: "job1", result: { type: "succeeded", message: goodReply } }]);
    h.clock.now = T0 + 22 * MIN;
    for (let i = 0; i < 3 && h.job().status !== "done"; i++) await h.run();
    expect(h.job().status).toBe("done");
    expect(h.deps.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "kid@example.com", subject: "Your Red Tower is ready!" }));
  });

  it("time spent waiting for credit does not count toward the 60-minute build limit", async () => {
    const h = harness(newJob());
    h.deps.batches.create.mockRejectedValueOnce(creditError());
    await h.run();
    h.clock.now = T0 + 5 * HOUR;
    await h.run();
    h.setResults([{ custom_id: "job1", result: { type: "succeeded", message: goodReply } }]);
    h.clock.now = T0 + 5 * HOUR + 5 * MIN;
    for (let i = 0; i < 4 && h.job().status !== "done"; i++) await h.run();
    expect(h.job().status).toBe("done");
  });

  it("still out of credit after 48 hours: the build fails with the usual generic message, no credit wording", async () => {
    const h = harness(newJob());
    h.deps.batches.create.mockRejectedValue(creditError());
    await h.run();
    h.clock.now = T0 + 24 * HOUR;
    await h.run();
    expect(h.job().status).toBe("queued");
    h.clock.now = T0 + 49 * HOUR;
    await h.run();
    expect(h.job()).toMatchObject({ status: "failed", message: KID_MESSAGES.generic });
    expect(h.job().message).not.toMatch(FORBIDDEN);
    const mail = h.deps.sendEmail.mock.calls.at(-1) as unknown as [{ to: string; subject: string; text: string; html: string }];
    expect(mail[0].to).toBe("kid@example.com");
    expect(`${mail[0].subject} ${mail[0].text} ${mail[0].html}`).not.toMatch(/credit|billing|\bAPI\b|resting/i);
  });
});

describe("other errors behave as before", () => {
  it("a different 400 from batch create is still thrown and never alerts Jasmine", async () => {
    const h = harness(newJob());
    h.deps.batches.create.mockRejectedValueOnce(Object.assign(new Error("400 max_tokens is too large"), { status: 400 }));
    await expect(h.run()).rejects.toThrow("max_tokens");
    expect(h.deps.alertOutOfCredit).not.toHaveBeenCalled();
    expect(h.deps.enqueue).not.toHaveBeenCalled();
    expect(h.job().status).toBe("queued");
  });

  it("a server error from batch create is still thrown", async () => {
    const h = harness(newJob());
    h.deps.batches.create.mockRejectedValueOnce(Object.assign(new Error("500 overloaded"), { status: 500 }));
    await expect(h.run()).rejects.toThrow("overloaded");
    expect(h.deps.alertOutOfCredit).not.toHaveBeenCalled();
  });

  it("an errored batch result that is not about credit fails the build with the generic message", async () => {
    const h = harness(newJob({ status: "running", batchId: "batch_0", submittedAt: T0, round: 0, messages: [{ role: "user", content: "a red tower" }] }));
    h.setResults([erroredResult({ type: "api_error", message: "Internal server error" })]);
    await h.run();
    expect(h.job()).toMatchObject({ status: "failed", message: KID_MESSAGES.generic });
    expect(h.deps.alertOutOfCredit).not.toHaveBeenCalled();
    expect(h.deps.batches.create).not.toHaveBeenCalled();
  });
});

describe("isOutOfCredit", () => {
  it("recognises the credit-balance 400, a 402 and a billing_error, and nothing else", () => {
    expect(isOutOfCredit(creditError())).toBe(true);
    expect(isOutOfCredit(billingError())).toBe(true);
    expect(isOutOfCredit(Object.assign(new Error("x"), { status: 400, error: { error: { type: "billing_error", message: "x" } } }))).toBe(true);
    expect(isOutOfCredit(Object.assign(new Error("400 bad"), { status: 400 }))).toBe(false);
    expect(isOutOfCredit(Object.assign(new Error(CREDIT_MESSAGE), { status: 500 }))).toBe(false);
    expect(isOutOfCredit(new Error("boom"))).toBe(false);
    expect(isOutOfCredit(undefined)).toBe(false);
  });
});

describe("the alert to Jasmine", () => {
  beforeEach(() => {
    redis.counts.clear();
    redis.incr.mockClear();
    redis.expire.mockClear();
    process.env.UPSTASH_REDIS_REST_URL = "https://redis.example";
    process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
  });

  it("emails jasmineplows@gmail.com once across two failures in the same 6 hours", async () => {
    const { claimCreditAlert } = await import("../lib/store");
    const sendEmail = vi.fn(async () => {});
    await alertOutOfCredit({ claim: claimCreditAlert, sendEmail });
    await alertOutOfCredit({ claim: claimCreditAlert, sendEmail });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [msg] = sendEmail.mock.calls[0] as unknown as [{ to: string; subject: string; text: string }];
    expect(msg.to).toBe("jasmineplows@gmail.com");
    expect(msg.subject).toBe("Brick Buddy is out of Claude credit");
    expect(msg.text).toMatch(/\$5/);
    expect(redis.expire).toHaveBeenCalledWith(expect.any(String), 6 * 60 * 60);
  });

  it("the throttle key is the only thing that gates it, so a new window sends again", async () => {
    const sendEmail = vi.fn(async () => {});
    const claims = [true, false, true];
    for (const c of claims) await alertOutOfCredit({ claim: async () => c, sendEmail });
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });
});
