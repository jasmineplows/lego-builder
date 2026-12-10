import { describe, expect, it } from "vitest";
import { findPart } from "../lib/catalog/parts";
import type { BuildPart } from "../lib/geometry/model";
import { planSteps } from "../lib/geometry/steps";
import { validateBuild } from "../lib/geometry/validate";
import { PLATE, partGeometry } from "../lib/render/bricks";
import { jointSection } from "../lib/claude/prompt";

// Port positions and joint space come from docs/articulated-parts.md (verified against LDraw).
const P = (part: string, x: number, y: number, z: number, rot: 0 | 90 | 180 | 270 = 0, color = "Black"): BuildPart => ({ part, color, x, y, z, rot });
const check = (parts: BuildPart[]) => validateBuild(parts, { inventory: [], mode: "dream" });
const all = (v: ReturnType<typeof check>) => v.errors.join("\n");

// Ball plate faces back (-z) on its own 2x2 plate; socket plate faces front (+z) on another 2x2 plate, 1 stud gap.
// Only the joint connects the two halves.
const ballSocket: BuildPart[] = [
  P("3022", 10, 0, 10),
  P("14417", 10, 1, 10, 0),
  P("14704", 10, 1, 8, 180),
  P("3022", 10, 0, 7),
];

describe("towball + socket", () => {
  it("snaps when the ball centre meets the socket centre, facing each other", () => {
    const v = check(ballSocket);
    expect(v.errors).toEqual([]);
    expect(v.ok).toBe(true);
    expect(v.links[1]).toContain(2);
    expect(v.links[2]).toContain(1);
  });

  it("works when the whole thing is turned (rot 90 ball, rot 270 socket)", () => {
    const parts = [P("3022", 9, 0, 10), P("14417", 10, 1, 10, 90), P("14704", 12, 1, 10, 270), P("3022", 12, 0, 10)];
    const v = check(parts);
    expect(v.errors).toEqual([]);
    expect(v.links[1]).toContain(2);
  });

  it("does not snap when the socket is one stud too far away", () => {
    const parts = [P("3022", 10, 0, 10), P("14417", 10, 1, 10, 0), P("14704", 10, 1, 7, 180), P("3022", 10, 0, 6)];
    const v = check(parts);
    expect(v.ok).toBe(false);
    expect(v.links[1]).not.toContain(2);
    expect(all(v)).toMatch(/not connected|floating/);
  });

  it("does not snap a ball into a ball, and says they bump", () => {
    const parts = [P("3022", 10, 0, 10), P("14417", 10, 1, 10, 0), P("14417", 10, 1, 8, 180), P("3022", 10, 0, 7)];
    const v = check(parts);
    expect(v.ok).toBe(false);
    expect(v.links[1]).not.toContain(2);
    expect(all(v)).toMatch(/ball/i);
  });

  it("the ball's space is solid: a brick placed into it is an error naming both parts", () => {
    const parts = [P("3022", 10, 0, 10), P("14417", 10, 1, 10, 0), P("3005", 11, 0, 9)];
    const v = check(parts);
    expect(v.ok).toBe(false);
    const msg = v.errors.find((e) => /ball/i.test(e) && e.includes("#2") && e.includes("#1"));
    expect(msg, all(v)).toBeDefined();
  });
});

describe("clip + bar", () => {
  // Handle plate on its 2x2 plate faces back; side clip plate turned to face front, 1 stud gap.
  const clipBar: BuildPart[] = [P("3022", 10, 0, 10), P("48336", 10, 1, 10, 0), P("11476", 10, 1, 8, 180), P("3022", 10, 0, 7)];

  it("snaps a side clip onto a handle bar", () => {
    const v = check(clipBar);
    expect(v.errors).toEqual([]);
    expect(v.links[1]).toContain(2);
  });

  it("snaps a top clip (44861) under a handle bar one plate lower", () => {
    const parts = [P("3022", 10, 0, 10), P("48336", 10, 1, 10, 0), P("44861", 10, 0, 8, 90)];
    const v = check(parts);
    expect(v.errors).toEqual([]);
    expect(v.links[1]).toContain(2);
  });

  it("does not snap when the clip axis is crossways to the bar", () => {
    const parts = [P("3022", 10, 0, 10), P("48336", 10, 1, 10, 0), P("63868", 8, 1, 9, 0), P("3022", 8, 0, 8)];
    const v = check(parts);
    expect(v.ok).toBe(false);
    expect(v.links[1]).not.toContain(2);
  });

  it("does not snap when the clip is a whole plate too high", () => {
    const parts = [P("3022", 10, 0, 10), P("48336", 10, 1, 10, 0), P("11476", 10, 2, 8, 180), P("3003", 10, 0, 7)];
    const v = check(parts);
    expect(v.links[1]).not.toContain(2);
    expect(v.ok).toBe(false);
  });
});

describe("hinge fingers", () => {
  it("snaps a 1-finger hinge between 2 fingers", () => {
    const parts = [P("3022", 10, 0, 10), P("44567b", 10, 1, 10, 0), P("50340", 10, 1, 8, 180), P("3022", 10, 0, 7)];
    const v = check(parts);
    expect(v.errors).toEqual([]);
    expect(v.links[1]).toContain(2);
  });

  it("does not snap two 1-finger hinges", () => {
    const parts = [P("3022", 10, 0, 10), P("44567b", 10, 1, 10, 0), P("44567b", 10, 1, 8, 180), P("3022", 10, 0, 7)];
    const v = check(parts);
    expect(v.ok).toBe(false);
    expect(v.links[1]).not.toContain(2);
  });
});

describe("joint space on top", () => {
  it("a plate over the top finger of 30383 hits the finger", () => {
    const v = check([P("30383", 10, 0, 10), P("3023", 10, 1, 10)]);
    expect(v.ok).toBe(false);
    expect(all(v)).toMatch(/#1/);
    expect(all(v)).toMatch(/finger|joint/i);
  });

  it("a plate on just the stud of 30383 is fine", () => {
    const v = check([P("30383", 10, 0, 10), P("3024", 10, 1, 10)]);
    expect(v.errors).toEqual([]);
  });
});

describe("parts added back", () => {
  const specs: [string, number, number, number[][]][] = [
    ["44861", 2, 1, [[0, 0]]],
    ["79987", 3, 1, [[1, 0]]],
    ["30383", 2, 1, [[0, 0]]],
  ];
  for (const [id, w, d, studs] of specs) {
    it(`${id} is in the catalog with only its real studs, and draws its top feature`, () => {
      const p = findPart(id);
      expect(p?.id).toBe(id);
      expect([p!.w, p!.d, p!.h]).toEqual([w, d, 1]);
      expect(p!.topStuds).toEqual(studs);
      expect(p!.bottom).toBe("all");
      const g = partGeometry(p!);
      g.computeBoundingBox();
      expect(g.getAttribute("position").count).toBeGreaterThan(0);
      expect(g.boundingBox!.max.y).toBeGreaterThan(PLATE + 0.3);
    });
  }
  it("98313 is still not in the catalog", () => {
    expect(findPart("98313")).toBeUndefined();
  });
});

describe("ordinary builds and messages", () => {
  it("steps still place every part of a snapped model exactly once", () => {
    const v = check(ballSocket);
    const steps = planSteps(ballSocket, v, 3);
    const order = steps.flatMap((s) => s.parts).sort();
    expect(order).toEqual([0, 1, 2, 3]);
  });

  it("error messages stay short for the fix loop", () => {
    const cases = [
      [P("3022", 10, 0, 10), P("14417", 10, 1, 10, 0), P("3005", 11, 0, 9)],
      [P("3022", 10, 0, 10), P("14417", 10, 1, 10, 0), P("14417", 10, 1, 8, 180), P("3022", 10, 0, 7)],
      [P("30383", 10, 0, 10), P("3023", 10, 1, 10)],
    ];
    for (const c of cases) for (const e of check(c).errors) expect(e.length, e).toBeLessThanOrEqual(260);
  });

  it("the prompt explains snapping briefly", () => {
    const owned = [{ key: "14417|Red", partNo: "14417", catalogId: "14417", printed: false, name: "", color: "Red", qty: 1, category: "", elementId: "", usable: true }];
    const section = jointSection(owned);
    expect(section).toMatch(/snap/i);
    expect(section).not.toMatch(/not supported yet/);
  });
});
