import { existsSync, readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { findPart } from "../lib/catalog/parts";
import { parseInventoryRows, parseInventoryText, usableItems } from "../lib/inventory/parse";
import { PLATE, partGeometry } from "../lib/render/bricks";
import { jointSection } from "../lib/claude/prompt";
import { catalogForPrompt } from "../lib/catalog/parts";

// Footprints and features verified against the official LDraw part files
// (library.ldraw.org, 20 LDU = 1 stud, 8 LDU = 1 plate). See docs/articulated-parts.md.
// `out` = how far (in studs) the joint feature sticks out past the footprint at rotation 0.
// Directions: back = toward -z (the z=0 side), left = -x, right = +x.
type Spec = {
  id: string; w: number; d: number; h: number;
  studs: number; // number of top studs
  bottom: "all" | "none";
  out: Partial<Record<"back" | "left" | "right", number>>;
};
const SPECS: Spec[] = [
  // ball / socket plates
  { id: "14417", w: 2, d: 1, h: 1, studs: 2, bottom: "all", out: { back: 0.7 } },
  { id: "14418", w: 2, d: 1, h: 1, studs: 0, bottom: "all", out: { right: 0.7 } },
  { id: "14704", w: 2, d: 1, h: 1, studs: 2, bottom: "all", out: { back: 0.7 } },
  { id: "22890", w: 2, d: 1, h: 1, studs: 2, bottom: "all", out: { right: 0.7 } },
  { id: "14419", w: 2, d: 1, h: 1, studs: 0, bottom: "all", out: { left: 0.7, right: 0.7 } },
  // clip plates
  { id: "60470b", w: 2, d: 1, h: 1, studs: 2, bottom: "all", out: { back: 1.1 } },
  { id: "11476", w: 2, d: 1, h: 1, studs: 2, bottom: "all", out: { back: 1.1 } },
  { id: "63868", w: 2, d: 1, h: 1, studs: 2, bottom: "all", out: { right: 1.1 } },
  { id: "61252", w: 1, d: 1, h: 1, studs: 1, bottom: "all", out: { back: 1.1 } },
  { id: "60897", w: 1, d: 1, h: 1, studs: 1, bottom: "all", out: { back: 1.1 } },
  // hinge plates (finger on the side)
  { id: "44567b", w: 2, d: 1, h: 1, studs: 2, bottom: "all", out: { back: 1.2 } },
  { id: "50340", w: 2, d: 1, h: 1, studs: 2, bottom: "all", out: { back: 1.2 } },
  // 2x2 brick with ball joint on the right side
  { id: "57909b", w: 2, d: 2, h: 3, studs: 4, bottom: "all", out: { right: 1.5 } },
  // handles and bar
  { id: "48336", w: 2, d: 1, h: 1, studs: 2, bottom: "all", out: { back: 0.7 } },
  { id: "2540", w: 2, d: 1, h: 1, studs: 2, bottom: "all", out: { back: 0.7 } },
  { id: "60478", w: 2, d: 1, h: 1, studs: 2, bottom: "all", out: { right: 0.7 } },
  // bar hangs down below a 1x1 round plate: about 3 plates tall, one stud on top, nothing attaches below
  { id: "65578", w: 1, d: 1, h: 3, studs: 1, bottom: "none", out: {} },
];

// Parts that were deliberately NOT added in this PR (geometry cannot be modelled honestly yet).
const DROPPED = ["44301b", "67696", "48169", "48171", "98313"]; // 44861, 79987, 30383 came back in PR 2 (see snapping.test.ts)

const studCount = (s: unknown, w: number, d: number) => (s === "all" ? w * d : s === "none" ? 0 : (s as unknown[]).length);

describe("articulated catalog entries", () => {
  for (const s of SPECS) {
    it(`${s.id} is in the catalog with its real footprint`, () => {
      const p = findPart(s.id);
      expect(p, `findPart(${s.id})`).toBeDefined();
      expect(p!.id).toBe(s.id);
      expect([p!.w, p!.d, p!.h]).toEqual([s.w, s.d, s.h]);
      expect(studCount(p!.topStuds, p!.w, p!.d)).toBe(s.studs);
      if (s.bottom === "none") expect(p!.bottom).toBe("none");
      else expect(p!.bottom).toBe("all");
    });

    it(`${s.id} draws visible geometry with its joint feature`, () => {
      const p = findPart(s.id)!;
      const g = partGeometry(p);
      const pos = g.getAttribute("position");
      expect(pos.count).toBeGreaterThan(0);
      for (let i = 0; i < pos.count * 3; i++) expect(Number.isFinite(pos.array[i])).toBe(true);
      g.computeBoundingBox();
      const bb = g.boundingBox as THREE.Box3;
      const eps = 0.02;
      expect(bb.min.x).toBeLessThan(0 - (s.out.left ?? 0) + eps);
      expect(bb.max.x).toBeGreaterThan(p.w + (s.out.right ?? 0) - eps);
      expect(bb.min.z).toBeLessThan(0 - (s.out.back ?? 0) + eps);
      if (!s.out.left) expect(bb.min.x).toBeGreaterThan(-0.5);
      if (!s.out.right) expect(bb.max.x).toBeLessThan(p.w + 0.5);
      if (!s.out.back) expect(bb.min.z).toBeGreaterThan(-0.5);
      expect(bb.max.z).toBeLessThan(p.d + 0.5);
      // the body fills the part's height (the 65578 bar reaches down to the bottom)
      expect(bb.min.y).toBeLessThan(0.1);
      expect(bb.max.y).toBeGreaterThan(s.h * PLATE - 0.05);
      expect(bb.max.y).toBeLessThan(s.h * PLATE + 0.6);
    });
  }

  it("does not add the parts that could not be modelled honestly", () => {
    for (const id of DROPPED) expect(findPart(id), id).toBeUndefined();
  });

  it("57909b also answers to 57909", () => {
    expect(findPart("57909")?.id).toBe("57909b");
  });

  it("joint pieces show up in the Claude catalog text with their direction", () => {
    const text = catalogForPrompt();
    for (const s of SPECS) expect(text).toContain(`${s.id}:`);
    const line = text.split("\n").find((l) => l.startsWith("14417:"))!;
    expect(line).toMatch(/ball/i);
    expect(line).toMatch(/z\s?=?\s?-1|back|z=0/i);
  });
});

describe("joint text in the request (moved out of the system prompt in PR 4)", () => {
  it("has a short paragraph about joint pieces for an inventory that owns them", () => {
    const owned = parseInventoryText(readFileSync(new URL("./fixtures/articulated.tsv", import.meta.url), "utf8")).items;
    const section = jointSection(owned);
    expect(section).toMatch(/neck/i);
    expect(section).toMatch(/tail/i);
    expect(section).toMatch(/ball/i);
    expect(section).toMatch(/clip/i);
    expect(section).toMatch(/snap/i);
  });
});

describe("inventory with articulated pieces", () => {
  const { items } = parseInventoryText(readFileSync(new URL("./fixtures/articulated.tsv", import.meta.url), "utf8"));
  const byNo = (n: string) => items.find((i) => i.partNo === n);

  it("marks the added pieces usable with the right catalog id", () => {
    for (const s of SPECS) {
      const it = items.find((i) => i.catalogId === s.id);
      expect(it, s.id).toBeDefined();
      expect(it!.usable, s.id).toBe(true);
    }
    expect(byNo("57909b")?.catalogId).toBe("57909b");
  });

  it("keeps the dropped pieces as special pieces", () => {
    for (const id of DROPPED) {
      expect(byNo(id)?.usable, id).toBe(false);
      expect(byNo(id)?.reason).toMatch(/special/);
    }
  });
});

// Optional: run against Jasmine's real file. INVENTORY_XLSX=/path/to/brick-inventory.xlsx npm test
const REAL = process.env.INVENTORY_XLSX;
describe.skipIf(!REAL || !existsSync(REAL))("her real inventory", () => {
  it("has more usable pieces than before (537)", async () => {
    const { xlsxToRows } = await import("../lib/inventory/xlsx");
    const buf = readFileSync(REAL!);
    const rows = await xlsxToRows(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
    const { items } = parseInventoryRows(rows);
    const usable = usableItems({ items } as never);
    const qty = usable.reduce((n, i) => n + i.qty, 0);
    console.log(`USABLE_PIECES=${qty} USABLE_KINDS=${new Set(usable.map((i) => i.catalogId)).size}`);
    expect(qty).toBeGreaterThan(537);
  });
});
