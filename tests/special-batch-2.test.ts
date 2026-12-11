import { existsSync, readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { catalogForPrompt, findPart, type Cell, type PartKind } from "../lib/catalog/parts";
import type { BuildPart } from "../lib/geometry/model";
import { validateBuild } from "../lib/geometry/validate";
import { parseInventoryRows, parseInventoryText, usableItems, type InventoryItem } from "../lib/inventory/parse";
import { PLATE, partGeometry } from "../lib/render/bricks";

// Footprints, heights and stud positions checked against the official LDraw part files
// (library.ldraw.org, 20 LDU = 1 stud, 8 LDU = 1 plate). At rotation 0 a slope's high side is the z = 0 row.
type Spec = {
  id: string; kind: PartKind; w: number; d: number; h: number;
  studs: number | Cell[]; // number = a stud on every cell, or the cells that carry one
  cells?: Cell[]; // occupied cells when the footprint is not a full rectangle
  bottom?: Cell[]; // cells that take a stud from below when not every cell does
};
const L: Cell[] = [[0, 0], [1, 0], [0, 1]];
const SPECS: Spec[] = [
  // tiles
  { id: "99563", kind: "tile", w: 2, d: 1, h: 1, studs: 0 },
  { id: "1126", kind: "tile", w: 2, d: 1, h: 1, studs: 0 },
  { id: "25269", kind: "tile", w: 1, d: 1, h: 1, studs: 0 },
  { id: "14719", kind: "tile", w: 2, d: 2, h: 1, studs: 0, cells: L, bottom: L },
  { id: "22385", kind: "tile", w: 2, d: 3, h: 1, studs: 0, bottom: [[0, 1], [1, 1], [0, 2], [1, 2]] },
  // plates with open or one-sided studs
  { id: "24866", kind: "round-plate", w: 1, d: 1, h: 1, studs: 1 },
  { id: "85861", kind: "round-plate", w: 1, d: 1, h: 1, studs: 1 },
  { id: "35480", kind: "plate", w: 2, d: 1, h: 1, studs: 2 },
  { id: "77850", kind: "plate", w: 3, d: 1, h: 1, studs: 3 },
  { id: "33909", kind: "plate", w: 2, d: 2, h: 1, studs: [[0, 1], [1, 1]] },
  // taller bricks
  { id: "3245", kind: "brick", w: 2, d: 1, h: 6, studs: 2 },
  { id: "98283", kind: "brick", w: 2, d: 1, h: 3, studs: 2 },
  { id: "2454", kind: "brick", w: 2, d: 1, h: 15, studs: 2 },
  // smooth curved and cheese slopes
  { id: "37352", kind: "curved-slope", w: 2, d: 1, h: 3, studs: 0 },
  { id: "85984", kind: "curved-slope", w: 2, d: 1, h: 2, studs: 0 },
  { id: "22388", kind: "curved-slope", w: 1, d: 1, h: 2, studs: 0 },
  { id: "50950", kind: "curved-slope", w: 1, d: 3, h: 3, studs: 0 },
  { id: "24309", kind: "curved-slope", w: 2, d: 3, h: 3, studs: 0 },
  { id: "11153", kind: "curved-slope", w: 1, d: 4, h: 3, studs: 0 },
  // 18 degree slope with one stud at the high end
  { id: "60477", kind: "slope", w: 1, d: 4, h: 3, studs: [[0, 0]] },
];

// Looked at and left out: side studs or brackets, off-grid studs, cut corners, odd outlines, unclear height or studs.
const SKIPPED = ["99781", "99780", "99207", "28802", "44728", "93274", "73825", "26601", "64225", "15672", "28192", "23893", "15573", "6143", "4871", "47759"];

const studCells = (s: Spec): number => (typeof s.studs === "number" ? s.studs : s.studs.length);
const P = (part: string, color: string, x: number, y: number, z: number): BuildPart => ({ part, color, x, y, z, rot: 0 });
const inv = (ids: string[]): InventoryItem[] =>
  [...ids, "3036", "3005"].map((partNo) => ({
    key: `${partNo}|Red`, partNo, catalogId: partNo, printed: false, name: partNo, color: "Red", qty: 4, category: "", elementId: "", usable: true,
  }));

describe("special batch 2 catalog entries", () => {
  for (const s of SPECS) {
    it(`${s.id} is in the catalog with its real shape`, () => {
      const p = findPart(s.id);
      expect(p, `findPart(${s.id})`).toBeDefined();
      expect(p!.id).toBe(s.id);
      expect([p!.kind, p!.w, p!.d, p!.h]).toEqual([s.kind, s.w, s.d, s.h]);
      expect(p!.cells).toEqual(s.cells);
      if (typeof s.studs === "number") expect(p!.topStuds).toBe(s.studs === 0 ? "none" : "all");
      else expect(p!.topStuds).toEqual(s.studs);
      expect(p!.bottom).toEqual(s.bottom ?? "all");
      expect(p!.ports).toBeUndefined();
      expect(p!.features).toBeUndefined();
    });

    it(`${s.id} draws inside its footprint and height`, () => {
      const g = partGeometry(findPart(s.id)!);
      const pos = g.getAttribute("position");
      expect(pos.count).toBeGreaterThan(0);
      for (let i = 0; i < pos.count * 3; i++) expect(Number.isFinite(pos.array[i])).toBe(true);
      g.computeBoundingBox();
      const bb = g.boundingBox as THREE.Box3;
      expect(bb.min.x).toBeGreaterThanOrEqual(-0.01);
      expect(bb.min.z).toBeGreaterThanOrEqual(-0.01);
      expect(bb.max.x).toBeLessThanOrEqual(s.w + 0.01);
      expect(bb.max.z).toBeLessThanOrEqual(s.d + 0.01);
      expect(bb.max.y).toBeGreaterThan(s.h * PLATE - 0.05);
      expect(bb.max.y).toBeLessThan(s.h * PLATE + 0.3);
    });

    it(`${s.id} clicks onto a plate, and only takes parts on its studs`, () => {
      const base = P("3036", "Red", 0, 0, 0);
      const alone = validateBuild([base, P(s.id, "Red", 1, 1, 1)], { inventory: inv([s.id]), mode: "mine" });
      expect(alone.errors).toEqual([]);
      const stacked = (cell: Cell) => validateBuild([base, P(s.id, "Red", 1, 1, 1), P("3005", "Red", 1 + cell[0], 1 + (findPart(s.id)!.h), 1 + cell[1])], { inventory: inv([s.id]), mode: "mine" });
      if (studCells(s) === 0) {
        expect(stacked([0, 0]).errors.join("\n")).toMatch(/floating/);
      } else {
        const cell: Cell = typeof s.studs === "number" ? [0, 0] : s.studs[0];
        expect(stacked(cell).errors).toEqual([]);
      }
    });
  }

  it("a part with a smooth cell on top takes nothing there (33909 and 60477)", () => {
    const base = P("3036", "Red", 0, 0, 0);
    const smooth = (id: string, x: number, z: number) =>
      validateBuild([base, P(id, "Red", 1, 1, 1), P("3005", "Red", x, 1 + findPart(id)!.h, z)], { inventory: inv([id]), mode: "mine" });
    expect(smooth("33909", 1, 1).errors.join("\n")).toMatch(/floating/);
    expect(smooth("60477", 1, 3).errors.join("\n")).toMatch(/floating/);
  });

  it("does not add the parts that could not be modelled honestly", () => {
    for (const id of SKIPPED) expect(findPart(id), id).toBeUndefined();
  });

  it("shows up in the Claude catalog text", () => {
    const text = catalogForPrompt();
    for (const s of SPECS) expect(text).toContain(`\n${s.id}:`);
  });
});

describe("inventory with the batch 2 pieces", () => {
  const fixture = readFileSync(new URL("./fixtures/special-batch-2.tsv", import.meta.url), "utf8");
  const { items } = parseInventoryText(fixture);

  it("every row is usable with the right catalog id", () => {
    expect(new Set(items.map((i) => i.partNo))).toEqual(new Set(SPECS.map((s) => s.id)));
    for (const i of items) {
      expect(i.usable, `${i.partNo} ${i.color}`).toBe(true);
      expect(i.catalogId).toBe(i.partNo);
    }
  });

  it("raises the usable count from 0 to 274 pieces", () => {
    expect(usableItems({ items, updatedAt: "" }).reduce((n, i) => n + i.qty, 0)).toBe(274);
  });
});

// Optional: run against Jasmine's real file. INVENTORY_XLSX=/path/to/inventory.xlsx npm test
const REAL = process.env.INVENTORY_XLSX;
describe.skipIf(!REAL || !existsSync(REAL))("her real inventory", () => {
  it("has 735 + 274 = 1009 usable pieces", async () => {
    const { xlsxToRows } = await import("../lib/inventory/xlsx");
    const buf = readFileSync(REAL!);
    const rows = await xlsxToRows(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
    const { items } = parseInventoryRows(rows);
    expect(usableItems({ items, updatedAt: "" }).reduce((n, i) => n + i.qty, 0)).toBe(1009);
  });
});
