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

async function createJob(body: Record<string, unknown>) {
  const { POST } = await import("../app/api/design/route");
  store.saveJob.mockClear();
  const r = await POST(new Request("https://brick.example/api/design", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request: "a dragon", mode: "mine", email: "kid@example.com", ...body }) }));
  expect(r.status).toBe(200);
  return (store.saveJob.mock.calls[0] as unknown as [{ size: "S" | "M" | "L" }])[0];
}

describe("the Small / Medium / Large size picker is back", () => {
  it("the home page offers Small, Medium and Large under 'How big?'", () => {
    expect(home).toMatch(/How big\?/);
    for (const label of ["Small", "Medium", "Large"]) expect(home).toContain(`label: "${label}"`);
    expect(home).toMatch(/SIZES\.map/);
    expect(home).toMatch(/setSize\(s\.id\)/);
  });

  it("the request sends the chosen size", () => {
    expect(home).toMatch(/JSON\.stringify\(\{[^}]*\bsize\b[^}]*\}\)/);
  });

  it("POST /api/design with S, M or L creates a job with that size", async () => {
    for (const size of ["S", "M", "L"] as const) expect((await createJob({ size })).size, size).toBe(size);
  });

  it("no size creates a Medium job", async () => {
    expect((await createJob({})).size).toBe("M");
  });

  it("an unknown size falls back to Small, as before the picker was removed", async () => {
    expect((await createJob({ size: "XL" })).size).toBe("S");
  });

  it("every size designs on claude-opus-5-5, with effort medium / high / xhigh for S / M / L", async () => {
    const expected = { S: "medium", M: "high", L: "xhigh" } as const;
    for (const size of ["S", "M", "L"] as const) {
      const job = await createJob({ size });
      const p = designParams([], job.size);
      expect(p.model, size).toBe("claude-opus-5-5");
      expect(p.output_config?.effort, size).toBe(expected[size]);
    }
    expect(designParams([]).output_config?.effort).toBe("high");
  });
});
