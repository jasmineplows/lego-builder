import { inflateSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { tick, type Job, type TickDeps } from "../lib/jobs/tick";
import { renderPng } from "../lib/render/raster";
import { solvePoses } from "../lib/geometry/pose";
import { validateBuild } from "../lib/geometry/validate";
import type { BuildPart } from "../lib/geometry/model";

const APP = "https://brick.example";
const T0 = Date.parse("2026-12-10T12:00:00Z");
const good = Array.from({ length: 8 }, (_, i) => ({ part: "3001", color: "Red", x: 10, y: i * 3, z: 10, rot: 0 }));
const better = Array.from({ length: 9 }, (_, i) => ({ part: "3001", color: "Blue", x: 10, y: i * 3, z: 10, rot: 0 }));
const bad = [...good, { part: "3001", color: "Red", x: 30, y: 0, z: 30, rot: 0 }];
const reply = (parts: unknown[], title: string) => ({
  type: "succeeded" as const,
  message: { role: "assistant", content: [{ type: "text", text: JSON.stringify({ title, description: "d", parts, poses: [] }) }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } },
});
type R = ReturnType<typeof reply> | { type: "errored" | "expired" | "canceled" };

function harness(replies: R[], now = T0 + 5 * 60_000) {
  let saved: Job = { id: "job1", status: "queued", request: "a red tower", size: "S", mode: "dream", email: "kid@example.com", inventory: [], seq: 1, createdAt: T0 } as Job;
  let n = 0;
  const deps = {
    getJob: vi.fn(async () => structuredClone(saved)),
    saveJob: vi.fn(async (j: Job) => void (saved = structuredClone(j))),
    saveBuild: vi.fn(async () => {}),
    batches: {
      create: vi.fn(async () => ({ id: `batch_${++n}` })),
      retrieve: vi.fn(async () => ({ processing_status: "ended" })),
      results: vi.fn(async () => {
        const r = replies.length > 1 ? replies.shift()! : replies[0];
        return (async function* () {
          yield { custom_id: "job1", result: r };
        })();
      }),
    },
    enqueue: vi.fn(async () => {}),
    sendEmail: vi.fn(async () => {}),
    render: vi.fn(() => [Buffer.from("a"), Buffer.from("b"), Buffer.from("c")]),
    now: () => now,
    appUrl: APP,
  };
  const run = async (max = 12) => {
    for (let i = 0; i < max && !["done", "failed"].includes(saved.status); i++) await tick({ id: "job1", seq: saved.seq }, deps as unknown as TickDeps);
  };
  return { deps, run, job: () => saved };
}
const lastUserContent = (h: ReturnType<typeof harness>) => {
  const calls = h.deps.batches.create.mock.calls as unknown as [{ requests: { params: { messages: { role: string; content: unknown }[] } }[] }][];
  const msgs = calls.at(-1)![0].requests[0].params.messages;
  return msgs.at(-1)!.content as { type: string; source?: { type: string; media_type: string; data: string }; text?: string }[];
};
const savedTitle = (h: ReturnType<typeof harness>) => (h.deps.saveBuild.mock.calls[0] as unknown as [{ title: string }])[0].title;

describe("look-again round", () => {
  it("a first valid build is kept as the fallback and sent back with pictures; nothing is saved yet", async () => {
    const h = harness([reply(good, "First")]);
    await tick({ id: "job1", seq: 1 }, h.deps as unknown as TickDeps); // submit design
    await tick({ id: "job1", seq: h.job().seq }, h.deps as unknown as TickDeps); // read valid result
    expect(h.deps.render).toHaveBeenCalledTimes(1);
    expect(h.deps.batches.create).toHaveBeenCalledTimes(2);
    const content = lastUserContent(h);
    const images = content.filter((b) => b.type === "image");
    expect(images).toHaveLength(3);
    for (const im of images) expect(im.source).toMatchObject({ type: "base64", media_type: "image/png" });
    expect(content.some((b) => b.type === "text" && /look/i.test(b.text ?? ""))).toBe(true);
    expect(h.deps.saveBuild).not.toHaveBeenCalled();
    expect(h.job().status).toBe("running");
    expect((h.job() as Job & { fallback?: { title: string } }).fallback?.title).toBe("First");
  });

  it("a valid look-again reply is the build that gets delivered", async () => {
    const h = harness([reply(good, "First"), reply(better, "Better")]);
    await h.run();
    expect(h.job().status).toBe("done");
    expect(h.deps.saveBuild).toHaveBeenCalledTimes(1);
    expect(savedTitle(h)).toBe("Better");
    expect(h.deps.render).toHaveBeenCalledTimes(1);
    expect(h.deps.sendEmail).toHaveBeenCalledTimes(1);
  });

  it("only one look-again round", async () => {
    const h = harness([reply(good, "First"), reply(better, "Better")]);
    await h.run();
    expect(h.deps.batches.create).toHaveBeenCalledTimes(2);
  });

  it("an invalid look-again reply gets at most 2 fix rounds, then the fallback is delivered (done, not failed)", async () => {
    const h = harness([reply(good, "First"), reply(bad, "Broken")]);
    await h.run(20);
    expect(h.job().status).toBe("done");
    expect(savedTitle(h)).toBe("First");
    expect(h.deps.batches.create.mock.calls.length).toBeLessThanOrEqual(4);
    expect(h.deps.sendEmail).toHaveBeenCalledTimes(1);
  });

  it("a batch error after the look-again delivers the fallback", async () => {
    const h = harness([reply(good, "First"), { type: "errored" }]);
    await h.run();
    expect(h.job().status).toBe("done");
    expect(savedTitle(h)).toBe("First");
  });

  it("if rendering throws, the valid build is delivered", async () => {
    const h = harness([reply(good, "First")]);
    h.deps.render.mockImplementation(() => {
      throw new Error("no render");
    });
    await h.run();
    expect(h.job().status).toBe("done");
    expect(savedTitle(h)).toBe("First");
  });

  it("replaying a tick does not render or submit twice", async () => {
    const h = harness([reply(good, "First")]);
    await tick({ id: "job1", seq: 1 }, h.deps as unknown as TickDeps);
    const seq = h.job().seq;
    await tick({ id: "job1", seq }, h.deps as unknown as TickDeps);
    await tick({ id: "job1", seq }, h.deps as unknown as TickDeps);
    expect(h.deps.render).toHaveBeenCalledTimes(1);
    expect(h.deps.batches.create).toHaveBeenCalledTimes(2);
  });
});

function pngSize(png: Buffer) {
  expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}
function pngPixelsVary(png: Buffer) {
  const chunks: Buffer[] = [];
  for (let o = 8; o < png.length; ) {
    const len = png.readUInt32BE(o);
    if (png.toString("ascii", o + 4, o + 8) === "IDAT") chunks.push(png.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  return new Set(inflateSync(Buffer.concat(chunks))).size > 8;
}

describe("server-side renderer", () => {
  const pair: BuildPart[] = [
    { part: "3022", color: "Red", x: 10, y: 0, z: 10, rot: 0 },
    { part: "14417", color: "Blue", x: 10, y: 1, z: 10, rot: 0 },
    { part: "14704", color: "Green", x: 10, y: 1, z: 8, rot: 180 },
    { part: "3022", color: "Red", x: 10, y: 0, z: 7, rot: 0 },
  ];

  it("renders a real 640x480 PNG with a picture in it", () => {
    const png = renderPng(pair, undefined, "front");
    expect(pngSize(png)).toEqual({ width: 640, height: 480 });
    expect(pngPixelsVary(png)).toBe(true);
  });

  it("a posed model renders differently from the straight one", () => {
    const v = validateBuild(pair, { inventory: [], mode: "dream" });
    const { transforms } = solvePoses(pair, [{ a: 1, b: 2, bend: 45, turn: 0 }], v);
    expect(renderPng(pair, transforms, "side").equals(renderPng(pair, undefined, "side"))).toBe(false);
  });

  it("a 200-part model renders 3 views fast and small enough to store", () => {
    const parts: BuildPart[] = [];
    for (let i = 0; i < 200; i++) parts.push({ part: i % 2 ? "3001" : "3020", color: i % 3 ? "Red" : "Dark Green", x: (i % 10) * 4, y: Math.floor(i / 10) * 3, z: (i % 7) * 2, rot: 0 });
    const t = Date.now();
    const pngs = (["front", "back", "side"] as const).map((view) => renderPng(parts, undefined, view));
    expect(Date.now() - t).toBeLessThan(9000);
    for (const p of pngs) expect(p.length).toBeLessThan(150_000);
  });
});
