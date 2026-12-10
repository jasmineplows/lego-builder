import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PLATE, type BuildPart, type Pose } from "../lib/geometry/model";
import { validateBuild, validatePoses } from "../lib/geometry/validate";
import { applyMat4, matedPorts, solvePoses, type Mat4 } from "../lib/geometry/pose";
import { poseNotes } from "../lib/geometry/snapnotes";
import { parseInventoryText } from "../lib/inventory/parse";
import { SYSTEM_PROMPT, jointSection, requestMessage } from "../lib/claude/prompt";
import { renderViews } from "../lib/render/raster";

const plate = (x: number, y: number, z: number, part = "3022"): BuildPart => ({ part, color: "Red", x, y, z, rot: 0 });
// Same layout as the ball example: near half at z=10 on a plate, far half at z=8 (rot 180) on a plate at z=7.
const pairOf = (near: string, far: string): BuildPart[] => [
  plate(10, 0, 10),
  { part: near, color: "Blue", x: 10, y: 1, z: 10, rot: 0 },
  { part: far, color: "Green", x: 10, y: 1, z: 8, rot: 180 },
  plate(10, 0, 7),
];
const hinge = pairOf("44567b", "50340");
const clip = pairOf("11476", "48336");

const check = (parts: BuildPart[]) => {
  const v = validateBuild(parts, { inventory: [], mode: "dream" });
  expect(v.errors).toEqual([]);
  return v;
};
const solve = (parts: BuildPart[], poses: Pose[]) => solvePoses(parts, poses, check(parts));
const centre = (p: BuildPart): [number, number, number] => [p.x + 1, (p.y + 0.5) * PLATE, p.z + 1];
const metric = (w: [number, number, number]): [number, number, number] => [w[0], w[1] * PLATE, w[2]];
const near = (a: number[], b: number[], eps = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) < eps);
function mul(a: Mat4, b: Mat4): Mat4 {
  const out: number[] = [];
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = [0, 1, 2, 3].reduce((s, k) => s + a[k * 4 + r] * b[c * 4 + k], 0);
  return out;
}
const portGap = (parts: BuildPart[], t: Mat4[], a: number, b: number) => {
  const [pa, pb] = matedPorts(parts, a, b)!;
  const x = applyMat4(t[a], metric(pa.world));
  const y = applyMat4(t[b], metric(pb.world));
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};

describe("finger hinges", () => {
  it("snap, bend about the hinge axis up to 90 and lift the far side", () => {
    expect(check(hinge).mates).toEqual([[1, 2]]);
    const { errors, transforms } = solve(hinge, [{ a: 1, b: 2, bend: 90, turn: 0 }]);
    expect(errors).toEqual([]);
    expect(portGap(hinge, transforms, 1, 2)).toBeLessThan(1e-6);
    const c = applyMat4(transforms[3], centre(hinge[3]));
    expect(c[1]).toBeGreaterThan(centre(hinge[3])[1] + 1);
    expect(c[0]).toBeCloseTo(centre(hinge[3])[0]); // the hinge axis runs along x
    expect(validatePoses(hinge, [{ a: 1, b: 2, bend: 90, turn: 0 }], check(hinge))).toEqual([]);
  });

  it("only bend: turn must be 0, and bend stays within -90..90", () => {
    const v = check(hinge);
    expect(validatePoses(hinge, [{ a: 1, b: 2, bend: 10, turn: 5 }], v).join(" ")).toMatch(/hinge only bends one way; turn must be 0/);
    expect(validatePoses(hinge, [{ a: 1, b: 2, bend: -120, turn: 0 }], v).join(" ")).toMatch(/-120 is outside -90\.\.90/);
  });

  it("a hinge bent down through the table is an error", () => {
    expect(validatePoses(hinge, [{ a: 1, b: 2, bend: -90, turn: 0 }], check(hinge)).join(" ")).toMatch(/below the table/);
  });

  it("a posed segment that swings into another part is an error", () => {
    // A brick sits over the joint on the near side; bending the far side straight up drives it into that brick.
    const parts = [...hinge, plate(10, 2, 10, "3023"), { part: "3003", color: "Red", x: 10, y: 3, z: 9, rot: 0 } as BuildPart];
    const v = check(parts);
    expect(validatePoses(parts, [{ a: 1, b: 2, bend: 90, turn: 0 }], v)).toEqual([expect.stringMatching(/After posing, #5 runs into #2/)]);
    expect(validatePoses(parts, [{ a: 1, b: 2, bend: 20, turn: 0 }], v)).toEqual([]);
  });
});

describe("clip on a bar", () => {
  it("bends about the bar; the clip stays as far from the bar as when straight", () => {
    expect(check(clip).mates).toEqual([[1, 2]]);
    const { errors, transforms } = solve(clip, [{ a: 1, b: 2, bend: -45, turn: 0 }]);
    expect(errors).toEqual([]);
    const straight = portGap(clip, solve(clip, []).transforms, 1, 2);
    expect(Math.abs(portGap(clip, transforms, 1, 2) - straight)).toBeLessThan(1e-6);
    expect(applyMat4(transforms[3], centre(clip[3]))[1]).toBeLessThan(centre(clip[3])[1]);
    expect(validatePoses(clip, [{ a: 1, b: 2, bend: 30, turn: 10 }], check(clip)).join(" ")).toMatch(/clip on a bar only bends one way/);
  });
});

describe("bridge rule", () => {
  it("can't bend a joint when its two sides are also joined elsewhere", () => {
    const ring: BuildPart[] = [
      ...pairOf("14417", "14704"),
      plate(12, 0, 10),
      { part: "14417", color: "Blue", x: 12, y: 1, z: 10, rot: 0 },
      { part: "14704", color: "Green", x: 12, y: 1, z: 8, rot: 180 },
      plate(12, 0, 7),
      plate(10, 1, 11, "3710"),
      plate(10, 1, 7, "3710"),
    ];
    expect(check(ring).mates).toHaveLength(2);
    expect(validatePoses(ring, [{ a: 1, b: 2, bend: 20, turn: 0 }], check(ring)).join(" ")).toMatch(/can't bend #1-#2: both sides are also joined elsewhere/);
  });
});

describe("chains", () => {
  // Body (#0, #1, #7-#9) - ball #1 / socket #2 - segment (#2-#4) - ball #4 / socket #5 - tip (#5, #6)
  const chain: BuildPart[] = [
    ...pairOf("14417", "14704"),
    { part: "14417", color: "Blue", x: 10, y: 1, z: 7, rot: 0 },
    { part: "14704", color: "Green", x: 10, y: 1, z: 5, rot: 180 },
    plate(10, 0, 4),
    { part: "3001", color: "Red", x: 10, y: 1, z: 11, rot: 0 },
    { part: "3001", color: "Red", x: 10, y: 4, z: 11, rot: 0 },
    { part: "3001", color: "Red", x: 10, y: 7, z: 11, rot: 0 },
  ];
  const p1 = { a: 1, b: 2, bend: 20, turn: 10 };
  const p2 = { a: 4, b: 5, bend: 30, turn: 0 };

  it("poses add up along the chain, in any order, and every joint stays together", () => {
    expect(check(chain).mates).toEqual([[1, 2], [4, 5]]);
    const both = solve(chain, [p1, p2]);
    expect(both.errors).toEqual([]);
    expect(both.moving).toEqual([[2, 3, 4, 5, 6], [5, 6]]);
    const r1 = solve(chain, [p1]).transforms[3];
    const r2 = solve(chain, [p2]).transforms[6];
    for (const i of [0, 1, 7, 8, 9]) expect(near(both.transforms[i], solve(chain, []).transforms[i])).toBe(true);
    for (const i of [2, 3, 4]) expect(near(both.transforms[i], r1)).toBe(true);
    for (const i of [5, 6]) expect(near(both.transforms[i], mul(r1, r2))).toBe(true);
    expect(near(solve(chain, [p2, p1]).transforms[6], both.transforms[6])).toBe(true);
    expect(portGap(chain, both.transforms, 1, 2)).toBeLessThan(1e-6);
    expect(portGap(chain, both.transforms, 4, 5)).toBeLessThan(1e-6);
    expect(validatePoses(chain, [p1, p2], check(chain))).toEqual([]);
  });

  it("pose lines name the part that swings", () => {
    const { moving } = solve(chain, [p1, p2]);
    expect(poseNotes(chain, [p1, p2], moving)).toEqual([
      "Bend the joint at the green socket plate: tip it up 20°, then swing it left 10°.",
      "Bend the joint at the green socket plate: tip it up 30°.",
    ]);
  });

  it("the server pictures show the posed chain", () => {
    const pngs = renderViews({ parts: chain, poses: [p1, p2] });
    expect(pngs).toHaveLength(3);
    expect(pngs[2].equals(renderViews({ parts: chain })[2])).toBe(false);
  });
});

describe("posing in the prompt", () => {
  const hers = parseInventoryText(readFileSync(new URL("./fixtures/her-usable.tsv", import.meta.url), "utf8")).items;
  const dragon = requestMessage({ request: "a dragon with a long bendy neck and tail", size: "L", mode: "mine", items: hers });

  it("explains poses without naming joint pieces in the system prompt, and the example has an empty poses list", () => {
    expect(SYSTEM_PROMPT).toMatch(/"bend":deg,"turn":deg/);
    expect(SYSTEM_PROMPT).toMatch(/fewer parts swings/);
    expect(SYSTEM_PROMPT).toContain('"poses":[]}');
  });

  it("the joint section gives the ranges, and the Large template poses neck, tail and wings", () => {
    expect(jointSection(hers)).toMatch(/ball\+socket bend and turn -60\.\.60; hinge, clip\+bar bend -90\.\.90, turn 0/);
    expect(dragon).toMatch(/pose each neck joint up/);
    expect(dragon).toMatch(/tail that curls \(pose/);
    expect(dragon).toMatch(/wings spread wide \(pose/);
  });

  it("stays within the existing size caps", () => {
    expect(SYSTEM_PROMPT.length + dragon.length).toBeLessThanOrEqual(15500);
    expect(jointSection(hers).length).toBeLessThanOrEqual(3300);
  });
});
