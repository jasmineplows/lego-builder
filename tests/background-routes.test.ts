import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  saveJob: vi.fn(async () => {}),
  getJob: vi.fn(async () => null),
  getInventory: vi.fn(async () => ({ items: [{ key: "3001|Red", partNo: "3001", catalogId: "3001", printed: false, name: "", color: "Red", qty: 50, category: "", elementId: "", usable: true }], updatedAt: "" })),
  countDesignToday: vi.fn(async () => 1),
  saveBuild: vi.fn(async () => {}),
}));
const queue = vi.hoisted(() => ({ enqueueTick: vi.fn(async () => {}) }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/store", () => store);
vi.mock("@/lib/jobs/queue", () => queue);

const post = async (body: unknown) => {
  const { POST } = await import("../app/api/design/route");
  return POST(new Request("https://brick.example/api/design", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
};

describe("POST /api/design queues a background job", () => {
  beforeEach(() => {
    store.saveJob.mockClear();
    queue.enqueueTick.mockClear();
  });

  it("keeps maxDuration at 300", async () => {
    const mod = await import("../app/api/design/route");
    expect(mod.maxDuration).toBe(300);
  });

  it("rejects a missing idea", async () => {
    const r = await post({ request: "  ", size: "L", mode: "mine", email: "kid@example.com" });
    expect(r.status).toBe(400);
    expect(store.saveJob).not.toHaveBeenCalled();
  });

  it("rejects a missing or invalid email", async () => {
    for (const email of [undefined, "", "not-an-email", "a@b", "x@y.com\nBcc: z@w.com"]) {
      const r = await post({ request: "a dragon", size: "L", mode: "mine", email });
      expect(r.status, String(email)).toBe(400);
    }
    expect(store.saveJob).not.toHaveBeenCalled();
    expect(queue.enqueueTick).not.toHaveBeenCalled();
  });

  it("saves a queued job and returns its id right away, then enqueues the first tick", async () => {
    const r = await post({ request: "a dragon", size: "L", mode: "mine", email: "kid@example.com" });
    expect(r.status).toBe(200);
    const data = await r.json();
    expect(typeof data.id).toBe("string");
    expect(store.saveJob).toHaveBeenCalledTimes(1);
    const job = (store.saveJob.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(job).toMatchObject({ id: data.id, status: "queued", request: "a dragon", size: "L", mode: "mine", email: "kid@example.com" });
    expect(queue.enqueueTick).toHaveBeenCalledTimes(1);
    expect((queue.enqueueTick.mock.calls[0] as unknown as [{ id: string }])[0].id).toBe(data.id);
  });
});

describe("POST /api/jobs/tick checks the QStash signature", () => {
  it("rejects a request without a valid signature", async () => {
    process.env.QSTASH_CURRENT_SIGNING_KEY = "sig_current_test";
    process.env.QSTASH_NEXT_SIGNING_KEY = "sig_next_test";
    const { POST } = await import("../app/api/jobs/tick/route");
    for (const headers of [{}, { "Upstash-Signature": "not-a-jwt" }] as Record<string, string>[]) {
      const r = await POST(new Request("https://brick.example/api/jobs/tick?id=job1&seq=1", { method: "POST", headers, body: "{}" }));
      expect(r.status).toBeGreaterThanOrEqual(401);
      expect(r.status).toBeLessThan(404);
    }
    expect(store.getJob).not.toHaveBeenCalled();
  });

  it("the tick route is not behind the family passcode", async () => {
    const { readFileSync } = await import("node:fs");
    const proxy = readFileSync(new URL("../proxy.ts", import.meta.url), "utf8");
    expect(proxy).toMatch(/api\/jobs\/tick/);
  });
});
