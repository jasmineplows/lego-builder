import { describe, expect, it } from "vitest";
import type { BuildPart } from "../lib/geometry/model";
import { PLATE } from "../lib/geometry/model";
import { validateBuild, validatePoses } from "../lib/geometry/validate";
import { applyMat4, solvePoses, type Mat4 } from "../lib/geometry/pose";
import { BUILD_SCHEMA } from "../lib/claude/prompt";
import { checkReply } from "../lib/claude/design";

// JOINT_EXAMPLE layout: #0 plate, #1 ball plate on it, #2 socket plate snapped to the ball, #3 plate under the socket.
const pair: BuildPart[] = [
  { part: "3022", color: "Red", x: 10, y: 0, z: 10, rot: 0 },
  { part: "14417", color: "Blue", x: 10, y: 1, z: 10, rot: 0 },
  { part: "14704", color: "Green", x: 10, y: 1, z: 8, rot: 180 },
  { part: "3022", color: "Red", x: 10, y: 0, z: 7, rot: 0 },
];
const pivot: [number, number, number] = [11, 1.5 * PLATE, 9.5];
const centre = (i: number, parts = pair): [number, number, number] => [parts[i].x + 1, (parts[i].y + 0.5) * PLATE, parts[i].z + 1];
const near = (a: number[], b: number[], eps = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) < eps);
const isIdentity = (m: Mat4) => near(m, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const solve = (parts: BuildPart[], poses: { a: number; b: number; bend: number; turn: number }[]) => {
  const v = validateBuild(parts, { inventory: [], mode: "dream" });
  expect(v.errors).toEqual([]);
  return { v, ...solvePoses(parts, poses, v) };
};

describe("posing a snapped ball joint", () => {
  it("the straight example has one mate", () => {
    expect(validateBuild(pair, { inventory: [], mode: "dream" }).mates).toEqual([[1, 2]]);
  });

  it("no poses: every transform is the identity", () => {
    const { transforms, errors } = solve(pair, []);
    expect(errors).toEqual([]);
    expect(transforms).toHaveLength(4);
    for (const m of transforms) expect(isIdentity(m)).toBe(true);
  });

  it("bend > 0 lifts the far side about the joint; the near side stays; the ports still meet", () => {
    const { transforms, errors } = solve(pair, [{ a: 1, b: 2, bend: 30, turn: 0 }]);
    expect(errors).toEqual([]);
    const still = [0, 1].filter((i) => isIdentity(transforms[i]));
    const moved = [2, 3].filter((i) => !isIdentity(transforms[i]));
    expect(still.length + moved.length).toBe(4);
    expect(applyMat4(transforms[3], centre(3))[1]).toBeGreaterThan(centre(3)[1] + 0.3);
    expect(near(applyMat4(transforms[2], pivot), pivot)).toBe(true);
  });

  it("turn > 0 swings the far side counter-clockwise seen from above", () => {
    const { transforms } = solve(pair, [{ a: 1, b: 2, bend: 0, turn: 30 }]);
    const c = applyMat4(transforms[3], centre(3));
    expect(c[0]).toBeLessThan(centre(3)[0] - 0.3);
    expect(Math.abs(c[1] - centre(3)[1])).toBeLessThan(1e-6);
  });

  it("the larger side stays put even when #0 is on the smaller side", () => {
    const parts = [...pair, { part: "3022", color: "Red", x: 10, y: 1, z: 6, rot: 0 } as BuildPart];
    const { transforms } = solve(parts, [{ a: 1, b: 2, bend: 30, turn: 0 }]);
    expect(isIdentity(transforms[3])).toBe(true);
    expect(isIdentity(transforms[4])).toBe(true);
    expect(isIdentity(transforms[0])).toBe(false);
  });
});

describe("pose checks", () => {
  const v = validateBuild(pair, { inventory: [], mode: "dream" });
  const errs = (poses: { a: number; b: number; bend: number; turn: number }[]) => validatePoses(pair, poses, v);

  it("a sound pose has no errors", () => {
    expect(errs([{ a: 1, b: 2, bend: 40, turn: -20 }])).toEqual([]);
    expect(errs([{ a: 2, b: 1, bend: 40, turn: 0 }])).toEqual([]);
  });

  it("rejects poses on parts that are not snapped together", () => {
    expect(errs([{ a: 0, b: 3, bend: 10, turn: 0 }]).join(" ")).toMatch(/not snapped/i);
    expect(errs([{ a: 1, b: 99, bend: 10, turn: 0 }]).length).toBeGreaterThan(0);
  });

  it("rejects angles beyond a ball joint's range and non-whole angles", () => {
    expect(errs([{ a: 1, b: 2, bend: 75, turn: 0 }]).join(" ")).toMatch(/75/);
    expect(errs([{ a: 1, b: 2, bend: 0, turn: -90 }]).length).toBeGreaterThan(0);
    expect(errs([{ a: 1, b: 2, bend: 12.5, turn: 0 }]).length).toBeGreaterThan(0);
  });

  it("rejects posing the same joint twice", () => {
    expect(errs([{ a: 1, b: 2, bend: 10, turn: 0 }, { a: 2, b: 1, bend: 20, turn: 0 }]).length).toBeGreaterThan(0);
  });
});

describe("poses in the design format", () => {
  it("the schema requires a poses array of whole-number a, b, bend, turn", () => {
    expect(BUILD_SCHEMA.required).toContain("poses");
    const poses = (BUILD_SCHEMA.properties as Record<string, { items?: { required?: string[] } }>).poses;
    expect([...(poses.items?.required ?? [])].sort()).toEqual(["a", "b", "bend", "turn"]);
  });

  it("checkReply carries the poses into the build, and rejects a bad pose through the checker", () => {
    const job = { request: "a test", size: "S" as const, mode: "dream" as const, inventory: [] };
    const tower = Array.from({ length: 6 }, (_, i) => ({ part: "3001", color: "Red", x: 20, y: i * 3, z: 20, rot: 0 }));
    const parts = [...pair, ...tower.map((p) => ({ ...p, x: 10, z: 10, y: p.y + 2 }))] as BuildPart[];
    const msg = (poses: unknown[]) => ({ content: [{ type: "text", text: JSON.stringify({ title: "T", description: "D", parts, poses }) }], stop_reason: "end_turn", usage: {} }) as never;
    const ok = checkReply(msg([{ a: 1, b: 2, bend: 30, turn: 0 }]), job);
    expect(ok.kind).toBe("ok");
    if (ok.kind === "ok") expect(ok.build.poses).toEqual([{ a: 1, b: 2, bend: 30, turn: 0 }]);
    const bad = checkReply(msg([{ a: 1, b: 2, bend: 300, turn: 0 }]), job);
    expect(bad.kind).toBe("fix");
  });
});
