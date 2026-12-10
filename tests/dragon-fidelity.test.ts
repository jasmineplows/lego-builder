import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { worldPorts } from "../lib/catalog/parts";
import { designParams } from "../lib/claude/design";
import { requestMessage } from "../lib/claude/prompt";
import { PLATE, partDef, type BuildPart, type Pose } from "../lib/geometry/model";
import { applyMat4, matedPorts, solvePoses } from "../lib/geometry/pose";
import { validateBuild } from "../lib/geometry/validate";
import { parseInventoryText } from "../lib/inventory/parse";
import { tick, type Job, type TickDeps } from "../lib/jobs/tick";
import { buildModelGroup } from "../lib/render/bricks";
import { renderPng } from "../lib/render/raster";

const hers = parseInventoryText(readFileSync(new URL("./fixtures/her-usable.tsv", import.meta.url), "utf8")).items;
const dragonIdea = "a dragon with a long bendy neck and tail";
const ask = (idea: string, size: "S" | "M" | "L") => requestMessage({ request: idea, size, mode: "mine", items: hers });

// ---------- 1. posed joints stay connected ----------

/** 8-bit RGB PNG with the "Up" filter on every row (what renderPng writes) → mask of non-background pixels. */
function silhouette(png: Buffer): { mask: Uint8Array; W: number; H: number } {
  const W = png.readUInt32BE(16);
  const H = png.readUInt32BE(20);
  const chunks: Buffer[] = [];
  for (let o = 8; o < png.length; ) {
    const len = png.readUInt32BE(o);
    if (png.toString("ascii", o + 4, o + 8) === "IDAT") chunks.push(png.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = W * 3;
  const px = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) {
    expect(raw[y * (stride + 1)]).toBe(2);
    for (let x = 0; x < stride; x++) px[y * stride + x] = (raw[y * (stride + 1) + 1 + x] + (y > 0 ? px[(y - 1) * stride + x] : 0)) & 255;
  }
  const bg = [px[0], px[1], px[2]];
  const mask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) mask[i] = px[i * 3] === bg[0] && px[i * 3 + 1] === bg[1] && px[i * 3 + 2] === bg[2] ? 0 : 1;
  return { mask, W, H };
}

function erode(mask: Uint8Array, W: number, H: number, r: number): Uint8Array {
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let keep = 1;
    for (let dy = -r; dy <= r && keep; dy++) for (let dx = -r; dx <= r && keep; dx++) {
      if (dx * dx + dy * dy > r * r) continue;
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H || !mask[yy * W + xx]) keep = 0;
    }
    out[y * W + x] = keep;
  }
  return out;
}

function components(mask: Uint8Array, W: number, H: number): number {
  const seen = new Uint8Array(W * H);
  let n = 0;
  for (let s = 0; s < W * H; s++) {
    if (!mask[s] || seen[s]) continue;
    n++;
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % W, y = (i - x) / W;
      for (const [xx, yy] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const j = yy * W + xx;
        if (mask[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
      }
    }
  }
  return n;
}

// A 4-segment neck running toward -z: each 2x2 plate carries a socket (front row) and a ball (back row) snapped to the next.
const neck: BuildPart[] = [];
for (let k = 0; k < 4; k++) {
  const z = 10 - 3 * k;
  neck.push({ part: "3022", color: "Tan", x: 10, y: 0, z, rot: 0 });
  if (k > 0) neck.push({ part: "14704", color: "Light Bluish Gray", x: 10, y: 1, z: z + 1, rot: 180 });
  if (k < 3) neck.push({ part: "14417", color: "Dark Bluish Gray", x: 10, y: 1, z, rot: 0 });
}

describe("posed joints stay connected", () => {
  it("every posed pair in the live dragon still meets at its joint point (distance 0)", () => {
    const b = JSON.parse(readFileSync(new URL("./fixtures/posed-dragon.json", import.meta.url), "utf8")) as { parts: BuildPart[]; poses: Pose[] };
    const v = validateBuild(b.parts, { inventory: [], mode: "dream" });
    const { errors, transforms } = solvePoses(b.parts, b.poses, v);
    expect(errors).toEqual([]);
    for (const { a, b: c } of b.poses) {
      const [pa, pb] = matedPorts(b.parts, a, c)!;
      const m = (w: typeof pa) => [w.world[0], w.world[1] * PLATE, w.world[2]] as [number, number, number];
      const d = Math.hypot(...applyMat4(transforms[a], m(pa)).map((x, i) => x - applyMat4(transforms[c], m(pb))[i]));
      expect(d, `#${a}-#${c}`).toBeLessThan(1e-6);
    }
  });

  it("a posed neck reads as one connected piece: the joints are solid knuckles, not thin sticks (side view, eroded by 0.15 stud)", () => {
    const v = validateBuild(neck, { inventory: [], mode: "dream" });
    expect(v.errors).toEqual([]);
    expect(v.mates).toHaveLength(3);
    const poses = v.mates.map(([a, b]) => ({ a, b, bend: 30, turn: 0 }));
    const { errors, transforms } = solvePoses(neck, poses, v);
    expect(errors).toEqual([]);
    const png = renderPng(neck, transforms, "side");
    const { mask, W, H } = silhouette(png);
    expect(components(mask, W, H)).toBe(1);
    let minX = W, maxX = 0;
    for (let i = 0; i < W * H; i++) if (mask[i]) { minX = Math.min(minX, i % W); maxX = Math.max(maxX, i % W); }
    const box = new THREE.Box3().setFromObject(buildModelGroup(neck, undefined, transforms));
    const pxPerStud = (maxX - minX) / box.getSize(new THREE.Vector3()).z;
    const r = Math.max(1, Math.round(0.15 * pxPerStud));
    expect(components(erode(mask, W, H, r), W, H)).toBe(1);
  });

  it("the drawn ball sits on the joint point, so posing turns it in place inside its socket", () => {
    const v = validateBuild(neck, { inventory: [], mode: "dream" });
    const [a, b] = v.mates[0];
    const ball = neck[a].part === "14417" ? a : b;
    const port = worldPorts(partDef(neck[ball])!, neck[ball])[0];
    const g = buildModelGroup([neck[ball]]);
    // buildModelGroup centres the model; undo that to get grid-space vertices
    const inner = g.children[0];
    inner.position.set(0, 0, 0);
    g.updateMatrixWorld(true);
    const pts: THREE.Vector3[] = [];
    g.traverse((o) => {
      const pos = (o as THREE.Mesh).geometry?.getAttribute?.("position");
      if (!pos) return;
      for (let i = 0; i < pos.count; i++) pts.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld));
    });
    // vertices beyond the plate body (z < part z) belong to the ball and its neck; the farthest tip is the ball's far side
    const out = pts.filter((p) => p.z < neck[ball].z - 1e-6);
    expect(out.length).toBeGreaterThan(0);
    const tip = Math.min(...out.map((p) => p.z));
    // the ball's equator (its widest ring across x) is its centre
    const cx = port.world[0];
    const widest = Math.max(...out.map((p) => Math.abs(p.x - cx)));
    const ring = out.filter((p) => Math.abs(p.x - cx) > widest - 1e-3);
    const cz = ring.reduce((s, p) => s + p.z, 0) / ring.length;
    expect(tip).toBeLessThan(port.world[2]);
    expect(Math.abs(cz - port.world[2])).toBeLessThan(0.08);
  });
});

// ---------- 2. leaf pieces are usable ----------

describe("leaf plates from his bin are usable building parts", () => {
  const rows = [
    "Category\tPiece\tColor\tPart No.\tElement ID\tQuantity",
    "Plants & flowers\tPlant Plate, Round 1 x 2 with Curved, Upright Leaf\tDark Green\t5151\t\t9",
    "Plants & flowers\tPlant Plate, Round 1 x 2 with Rounded Leaf\tGreen\t3565\t\t9",
    "Plants & flowers\tPlant, Plate 1 x 1 Round with 3 Leaves\tDark Green\t32607\t\t8",
  ].join("\n");

  it("5151, 3565 and 32607 parse as usable", () => {
    const items = parseInventoryText(rows).items;
    expect(items.map((i) => [i.partNo, i.usable])).toEqual([["5151", true], ["3565", true], ["32607", true]]);
  });

  it("the shared test inventory lists them, so the e2e dragon can use them", () => {
    for (const id of ["5151", "3565", "32607"]) expect(hers.some((i) => i.catalogId === id && i.usable && i.qty > 0), id).toBe(true);
  });

  it("they snap onto studs like plates and render", () => {
    const parts: BuildPart[] = [
      { part: "3020", color: "Dark Purple", x: 10, y: 0, z: 10, rot: 0 },
      { part: "5151", color: "Dark Green", x: 10, y: 1, z: 10, rot: 0 },
      { part: "3565", color: "Green", x: 10, y: 1, z: 11, rot: 0 },
      { part: "32607", color: "Dark Green", x: 13, y: 1, z: 10, rot: 0 },
    ];
    const v = validateBuild(parts, { inventory: [], mode: "dream" });
    expect(v.errors).toEqual([]);
    expect(silhouette(renderPng(parts, undefined, "front")).mask.some((m) => m === 1)).toBe(true);
  });

  it("the Large dragon request offers his leaf pieces for the wings", () => {
    const r = ask(dragonIdea, "L");
    expect(r).toMatch(/wings?[^\n]{0,200}(5151|3565|32607)/i);
  });
});

// ---------- 3. Large dragon template matches the reference ----------

describe("the Large dragon template describes the Forest Fang Dragon's look", () => {
  const r = ask(dragonIdea, "L");
  it("tall legs: thigh, knee joint, shin and a clawed foot, body lifted a set height", () => {
    for (const w of [/thigh/i, /knee/i, /shin/i, /claw/i, /feet|foot/i]) expect(r).toMatch(w);
    expect(r).toMatch(/at least \d+ plates[^\n]{0,40}(off|above) the (ground|table)/i);
  });
  it("slender, many small segments, and a spine ridge", () => {
    expect(r).toMatch(/slender/i);
    expect(r).toMatch(/spine ridge/i);
  });
  it("leaf or frond wings, not flat panels", () => {
    expect(r).toMatch(/wings?[^\n]{0,120}(leaf|leaves|frond)/i);
    expect(r).toMatch(/not (a )?flat/i);
  });
  it("a 2-3 colour palette", () => {
    expect(r).toMatch(/(2-3|2–3|two or three) colou?rs/i);
    expect(r).toMatch(/palette/i);
  });
  it("a head with jaw, horns and eyes", () => {
    for (const w of [/jaw/i, /horns?/i, /eyes?/i]) expect(r).toMatch(w);
  });
  it("Small and Medium get none of it", () => {
    for (const size of ["S", "M"] as const) expect(ask(dragonIdea, size)).not.toMatch(/spine ridge|palette|shin/i);
  });
});

// ---------- 4. look-again compares to the reference, 5. Large builds use Fable ----------

const T0 = Date.parse("2026-12-10T12:00:00Z");
const tower = (n: number) => Array.from({ length: n }, (_, i) => ({ part: "3020", color: "Red", x: 10, y: i, z: 10, rot: 0 }));
const reply = (parts: unknown[]) => ({
  type: "succeeded" as const,
  message: { role: "assistant", content: [{ type: "text", text: JSON.stringify({ title: "T", description: "d", parts, poses: [] }) }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } },
});
function harness(request: string, size: "S" | "M" | "L") {
  let saved = { id: "job1", status: "queued", request, size, mode: "dream", email: "kid@example.com", inventory: hers, seq: 1, createdAt: T0 } as Job;
  const deps = {
    getJob: vi.fn(async () => structuredClone(saved)),
    saveJob: vi.fn(async (j: Job) => void (saved = structuredClone(j))),
    saveBuild: vi.fn(async () => {}),
    batches: {
      create: vi.fn(async () => ({ id: "batch" })),
      retrieve: vi.fn(async () => ({ processing_status: "ended" })),
      results: vi.fn(async () => (async function* () { yield { custom_id: "job1", result: reply(tower(size === "L" ? 90 : 20)) }; })()),
    },
    enqueue: vi.fn(async () => {}),
    sendEmail: vi.fn(async () => {}),
    render: vi.fn(() => [Buffer.from("a"), Buffer.from("b"), Buffer.from("c")]),
    now: () => T0 + 60_000,
    appUrl: "https://brick.example",
  };
  return { deps, job: () => saved };
}
type Create = [{ requests: { params: { model: string; messages: { content: unknown }[] } }[] }];
async function lookAgainText(request: string, size: "S" | "M" | "L") {
  const h = harness(request, size);
  await tick({ id: "job1", seq: 1 }, h.deps as unknown as TickDeps);
  await tick({ id: "job1", seq: h.job().seq }, h.deps as unknown as TickDeps);
  const calls = h.deps.batches.create.mock.calls as unknown as Create[];
  const content = calls.at(-1)![0].requests[0].params.messages.at(-1)!.content as { type: string; text?: string }[];
  return { text: content.filter((c) => c.type === "text").map((c) => c.text).join("\n"), models: calls.map((c) => c[0].requests[0].params.model) };
}

describe("look-again compares a Large creature to the reference silhouette", () => {
  it("a Large dragon's look-again names the Forest Fang Dragon and its checklist", async () => {
    const { text } = await lookAgainText(dragonIdea, "L");
    expect(text).toContain("Forest Fang Dragon");
    for (const w of [/legs?/i, /slender/i, /wings?/i, /colou?rs?/i, /gaps?/i]) expect(text).toMatch(w);
  });
  it("a small tower's look-again does not", async () => {
    const { text } = await lookAgainText("a red tower", "S");
    expect(text).not.toContain("Forest Fang Dragon");
  });
});

describe("Large builds use Fable; Small and Medium stay on Opus 5.5", () => {
  it("designParams picks the model by size", () => {
    expect(designParams([], "L").model).toBe("claude-fable-5-2");
    expect(designParams([], "M").model).toBe("claude-opus-5-5");
    expect(designParams([], "S").model).toBe("claude-opus-5-5");
  });
  it("background jobs send every batch for a Large build to Fable, and keep effort high", async () => {
    expect((designParams([], "L") as { output_config?: { effort?: string } }).output_config?.effort).toBe("high");
    expect((await lookAgainText(dragonIdea, "L")).models.every((m) => m === "claude-fable-5-2")).toBe(true);
    expect((await lookAgainText("a red tower", "S")).models.every((m) => m === "claude-opus-5-5")).toBe(true);
  });
});
