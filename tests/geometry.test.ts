import { describe, expect, it } from "vitest";
import type { InventoryItem } from "../lib/inventory/parse";
import type { BuildPart } from "../lib/geometry/model";
import { validateBuild } from "../lib/geometry/validate";
import { planSteps } from "../lib/geometry/steps";

const inv = (entries: [string, string, number][]): InventoryItem[] =>
  entries.map(([partNo, color, qty]) => ({
    key: `${partNo}|${color}`, partNo, catalogId: partNo, printed: false, name: partNo, color, qty,
    category: "", elementId: "", usable: true,
  }));

const plenty = inv([
  ["3031", "Green", 2], ["3003", "Red", 10], ["3001", "Red", 10], ["3039", "Blue", 4], ["3005", "Yellow", 10],
  ["3069b", "White", 4], ["3020", "Tan", 4], ["3024", "Black", 4], ["3062b", "White", 4],
]);

const P = (part: string, color: string, x: number, y: number, z: number, rot: 0 | 90 | 180 | 270 = 0): BuildPart => ({ part, color, x, y, z, rot });

// A little house: green 4x4 plate, four red 2x2 bricks, a red 2x4 roof beam pair, blue sloped roof.
const house: BuildPart[] = [
  P("3031", "Green", 0, 0, 0),
  P("3003", "Red", 0, 1, 0), P("3003", "Red", 2, 1, 0), P("3003", "Red", 0, 1, 2), P("3003", "Red", 2, 1, 2),
  P("3001", "Red", 0, 4, 0), P("3001", "Red", 0, 4, 2),
  P("3039", "Blue", 0, 7, 0, 0), P("3039", "Blue", 2, 7, 0, 0),
  P("3039", "Blue", 0, 7, 2, 180), P("3039", "Blue", 2, 7, 2, 180),
];

describe("validateBuild", () => {
  it("accepts a correct house", () => {
    const v = validateBuild(house, { inventory: plenty, mode: "mine" });
    expect(v.errors).toEqual([]);
    expect(v.ok).toBe(true);
  });

  it("catches overlapping parts", () => {
    const v = validateBuild([...house, P("3005", "Yellow", 1, 2, 1)], { inventory: plenty, mode: "mine" });
    expect(v.ok).toBe(false);
    expect(v.errors.join("\n")).toMatch(/overlaps/);
  });

  it("catches floating parts", () => {
    const v = validateBuild([...house, P("3005", "Yellow", 10, 5, 10)], { inventory: plenty, mode: "mine" });
    expect(v.errors.join("\n")).toMatch(/floating/);
  });

  it("does not let anything attach to a smooth tile", () => {
    const parts = [P("3001", "Red", 0, 0, 0), P("3069b", "White", 0, 3, 0), P("3005", "Yellow", 0, 4, 0)];
    const v = validateBuild(parts, { inventory: plenty, mode: "mine" });
    expect(v.errors.join("\n")).toMatch(/#2 .*floating/);
  });

  it("only lets parts attach to a slope's back row of studs", () => {
    const base = [P("3003", "Red", 0, 0, 0), P("3039", "Blue", 0, 3, 0, 0)];
    expect(validateBuild([...base, P("3005", "Yellow", 0, 6, 0)], { inventory: plenty, mode: "mine" }).ok).toBe(true);
    expect(validateBuild([...base, P("3005", "Yellow", 0, 6, 1)], { inventory: plenty, mode: "mine" }).ok).toBe(false);
  });

  it("rotates slope studs: at rot 90 the studs are on the right column", () => {
    const base = [P("3003", "Red", 0, 0, 0), P("3039", "Blue", 0, 3, 0, 90)];
    expect(validateBuild([...base, P("3005", "Yellow", 1, 6, 1)], { inventory: plenty, mode: "mine" }).ok).toBe(true);
    expect(validateBuild([...base, P("3005", "Yellow", 0, 6, 0)], { inventory: plenty, mode: "mine" }).ok).toBe(false);
  });

  it("finds separate pieces", () => {
    const v = validateBuild([P("3003", "Red", 0, 0, 0), P("3003", "Red", 5, 0, 5), P("3003", "Red", 5, 3, 5)], { inventory: plenty, mode: "mine" });
    expect(v.errors.join("\n")).toMatch(/not connected/);
  });

  it("enforces the inventory in 'my bricks' mode and lists a shortfall in dream mode", () => {
    const few = inv([["3031", "Green", 1], ["3003", "Red", 2], ["3001", "Red", 2], ["3039", "Blue", 4]]);
    const mine = validateBuild(house, { inventory: few, mode: "mine" });
    expect(mine.ok).toBe(false);
    expect(mine.errors.join("\n")).toMatch(/only has 2/);
    const dream = validateBuild(house, { inventory: few, mode: "dream" });
    expect(dream.ok).toBe(true);
    expect(dream.shortfall).toEqual([{ part: "3003", name: "Brick 2 x 2", color: "Red", need: 4, have: 2 }]);
  });

  it("matches tile aliases (3069 vs 3069b)", () => {
    const parts = [P("3001", "Red", 0, 0, 0), P("3069", "White", 0, 3, 0)];
    expect(validateBuild(parts, { inventory: plenty, mode: "mine" }).ok).toBe(true);
  });

  it("rejects unknown parts, colors and off-grid positions", () => {
    const v = validateBuild([P("99999", "Red", 0, 0, 0), P("3001", "Sparkly", 0.5, 0, 0)], { inventory: plenty, mode: "dream" });
    expect(v.errors.length).toBe(3);
  });
});

describe("planSteps", () => {
  const checkOrder = (parts: BuildPart[], perStep: number) => {
    const v = validateBuild(parts, { inventory: plenty, mode: "dream" });
    expect(v.ok).toBe(true);
    const steps = planSteps(parts, v, perStep);
    const order = steps.flatMap((s) => s.parts);
    expect([...order].sort((a, b) => a - b)).toEqual(parts.map((_, i) => i));
    const placed = new Set<number>();
    for (const s of steps) {
      expect(s.parts.length).toBeLessThanOrEqual(perStep);
      for (const i of s.parts) {
        const ok = parts[i].y === 0 || v.links[i].some((j) => placed.has(j));
        expect(ok, `part #${i} placed before anything it connects to`).toBe(true);
        placed.add(i);
      }
    }
    return { steps, order };
  };

  it("builds the house bottom-up", () => {
    const { order } = checkOrder(house, 3);
    expect(order[0]).toBe(0);
    expect(order.slice(-4).sort((a, b) => a - b)).toEqual([7, 8, 9, 10]);
  });

  it("places a part hanging under an overhang after the part it hangs from", () => {
    const parts = [P("3001", "Red", 0, 0, 0), P("3020", "Tan", 2, 3, 0), P("3024", "Black", 5, 2, 0)];
    const { order } = checkOrder(parts, 1);
    expect(order).toEqual([0, 1, 2]);
  });

  it("handles legs joined by a top later", () => {
    const parts = [
      P("3005", "Yellow", 0, 0, 0), P("3005", "Yellow", 3, 0, 0),
      P("3005", "Yellow", 0, 3, 0), P("3005", "Yellow", 3, 3, 0),
      P("3020", "Tan", 0, 6, 0),
    ];
    const { order } = checkOrder(parts, 2);
    expect(order[order.length - 1]).toBe(4);
  });
});
