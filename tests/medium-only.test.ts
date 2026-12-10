import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { designParams } from "../lib/claude/design";

const store = vi.hoisted(() => ({
  saveJob: vi.fn(async () => {}),
  getInventory: vi.fn(async () => ({ items: [{ key: "3001|Red", partNo: "3001", catalogId: "3001", printed: false, name: "", color: "Red", qty: 50, category: "", elementId: "", usable: true }], updatedAt: "" })),
  countDesignToday: vi.fn(async () => 1),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/store", () => store);
vi.mock("@/lib/jobs/queue", () => ({ enqueueTick: vi.fn(async () => {}) }));

const home = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");

describe("every build is Medium on Opus 5.5", () => {
  it("the home page has no size control and sends no size", () => {
    expect(home).not.toMatch(/How big\?/);
    expect(home).not.toMatch(/Small|Large/);
    expect(home).not.toMatch(/setSize|SIZES/);
    expect(home).not.toMatch(/JSON\.stringify\(\{[^}]*\bsize\b/);
  });

  it("new builds are created Medium whatever size is sent, and design on claude-opus-5-5", async () => {
    const { POST } = await import("../app/api/design/route");
    for (const size of [undefined, "S", "M", "L", "XL"]) {
      store.saveJob.mockClear();
      const r = await POST(new Request("https://brick.example/api/design", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request: "a dragon", size, mode: "mine", email: "kid@example.com" }) }));
      expect(r.status, String(size)).toBe(200);
      const job = (store.saveJob.mock.calls[0] as unknown as [{ size: "S" | "M" | "L" }])[0];
      expect(job.size, String(size)).toBe("M");
      expect(designParams([], job.size).model).toBe("claude-opus-5-5");
    }
  });
});
