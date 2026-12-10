import { describe, expect, it } from "vitest";
import { findPart } from "../lib/catalog/parts";
import type { BuildPart, Step } from "../lib/geometry/model";
import { planSteps } from "../lib/geometry/steps";
import { validateBuild } from "../lib/geometry/validate";
import { jointLabel, snapNotes } from "../lib/geometry/snapnotes";
import { groupParts } from "../components/PartsCallout";

const P = (part: string, x: number, y: number, z: number, rot: 0 | 90 | 180 | 270 = 0, color = "Black"): BuildPart => ({ part, color, x, y, z, rot });
const val = (parts: BuildPart[]) => validateBuild(parts, { inventory: [], mode: "dream" });
const steps = (...s: number[][]): Step[] => s.map((parts) => ({ parts }));

// 0 plate, 1 ball plate (faces back), 2 socket plate (faces front, 1 stud away), 3 plate
const ballSocket = [P("3022", 10, 0, 10), P("14417", 10, 1, 10, 0, "Red"), P("14704", 10, 1, 8, 180, "Blue"), P("3022", 10, 0, 7)];
const clipBar = [P("3022", 10, 0, 10), P("48336", 10, 1, 10, 0, "Red"), P("11476", 10, 1, 8, 180, "Blue"), P("3022", 10, 0, 7)];
const hinge = [P("3022", 10, 0, 10), P("44567b", 10, 1, 10, 0, "Red"), P("50340", 10, 1, 8, 180, "Blue"), P("3022", 10, 0, 7)];

describe("snap notes for the step view", () => {
  it("says nothing for steps without a snap", () => {
    const v = val(ballSocket);
    expect(v.errors).toEqual([]);
    expect(snapNotes(ballSocket, v.mates, steps([0, 1], [3, 2]), 0)).toEqual([]);
  });

  it("puts the snap in the step of the part that arrives last (socket arrives)", () => {
    const v = val(ballSocket);
    const notes = snapNotes(ballSocket, v.mates, steps([0, 1], [3, 2]), 1);
    expect(notes).toHaveLength(1);
    const n = notes[0];
    expect(n.part).toBe(2);
    expect(n.other).toBe(1);
    expect(n.text).toMatch(/^Snap/);
    expect(n.text).toMatch(/socket/);
    expect(n.text).toMatch(/ball/);
    expect(n.text).toMatch(/red/i); // names the piece it snaps onto
    expect(n.dir).toBe("front"); // moves toward +z to meet the ball plate
    expect(n.vec).toEqual([0, 0, 1]);
  });

  it("ball arriving: 'Snap the ball into the socket', moving back (-z)", () => {
    const v = val(ballSocket);
    const notes = snapNotes(ballSocket, v.mates, steps([3, 2], [0, 1]), 1);
    expect(notes).toHaveLength(1);
    expect(notes[0].part).toBe(1);
    expect(notes[0].text).toMatch(/Snap the ball into the socket/);
    expect(notes[0].text).toMatch(/blue/i);
    expect(notes[0].dir).toBe("back");
    expect(notes[0].vec).toEqual([0, 0, -1]);
  });

  it("works for rotated joints (ball plate rot 90 moves along x)", () => {
    const parts = [P("3022", 9, 0, 10), P("14417", 10, 1, 10, 90), P("14704", 12, 1, 10, 270), P("3022", 12, 0, 10)];
    const v = val(parts);
    expect(v.errors).toEqual([]);
    const n = snapNotes(parts, v.mates, steps([0, 3], [2], [1]), 2)[0];
    expect(n.part).toBe(1);
    expect(Math.abs(n.vec[0])).toBe(1);
    expect(n.vec[2]).toBe(0);
    expect(["left", "right"]).toContain(n.dir);
  });

  it("clip + bar wording", () => {
    const v = val(clipBar);
    expect(v.errors).toEqual([]);
    const clipArrives = snapNotes(clipBar, v.mates, steps([0, 1], [3, 2]), 1)[0];
    expect(clipArrives.text).toMatch(/^Clip/);
    expect(clipArrives.text).toMatch(/bar/);
    const barArrives = snapNotes(clipBar, v.mates, steps([3, 2], [0, 1]), 1)[0];
    expect(barArrives.text).toMatch(/clip/i);
    expect(barArrives.text).toMatch(/bar/);
  });

  it("hinge wording", () => {
    const v = val(hinge);
    expect(v.errors).toEqual([]);
    const n = snapNotes(hinge, v.mates, steps([0, 1], [3, 2]), 1)[0];
    expect(n.text).toMatch(/^Click/);
    expect(n.text).toMatch(/hinge/);
  });

  it("a part joined from above or below (top clip under a bar) gets an up/down move", () => {
    const parts = [P("3022", 10, 0, 10), P("48336", 10, 1, 10, 0), P("44861", 10, 0, 8, 90)];
    const v = val(parts);
    expect(v.errors).toEqual([]);
    const notes = snapNotes(parts, v.mates, steps([0], [1], [2]), 2);
    expect(notes).toHaveLength(1);
    expect(notes[0].text).toMatch(/clip/i);
    expect(["front", "back", "left", "right", "up", "down"]).toContain(notes[0].dir);
    expect(notes[0].vec.length).toBe(3);
  });

  it("every mate is described in exactly one step of a real plan", () => {
    const v = val(ballSocket);
    const plan = planSteps(ballSocket, v, 2);
    const all = plan.flatMap((_, k) => snapNotes(ballSocket, v.mates, plan, k));
    expect(all).toHaveLength(v.mates.length);
    expect(v.mates.length).toBe(1);
  });
});

describe("parts list shows joint pieces properly", () => {
  it("labels joint pieces and keeps plain bricks unlabelled", () => {
    expect(jointLabel(findPart("14417")!)).toMatch(/ball/i);
    expect(jointLabel(findPart("14704")!)).toMatch(/socket/i);
    expect(jointLabel(findPart("11476")!)).toMatch(/clip/i);
    expect(jointLabel(findPart("48336")!)).toMatch(/handle/i);
    expect(jointLabel(findPart("44567b")!)).toMatch(/hinge/i);
    expect(jointLabel(findPart("3001")!)).toBeNull();
    expect(jointLabel(findPart("15070")!)).toBeNull(); // tooth plate is not a joint
  });

  it("groups carry the part name and joint label", () => {
    const groups = groupParts([P("14417", 0, 0, 0, 0, "Red"), P("14417", 2, 0, 0, 0, "Red"), P("3001", 0, 0, 0, 0, "Red")]);
    const joint = groups.find((g) => g.part.part === "14417")!;
    expect(joint.count).toBe(2);
    expect(joint.name).toMatch(/Ball/);
    expect(joint.joint).toMatch(/ball/i);
    expect(groups.find((g) => g.part.part === "3001")!.joint).toBeNull();
  });
});

describe("clearer bump messages", () => {
  const bump = (a: string, b: string) => {
    const parts = [P("3022", 10, 0, 10), P(a, 10, 1, 10, 0), P(b, 10, 1, 8, 180), P("3022", 10, 0, 7)];
    return val(parts).errors.join("\n");
  };
  it("two 1-finger hinges: says which hinge is needed", () => {
    const m = bump("44567b", "44567b");
    expect(m).toMatch(/1-finger hinge bumps into #1's 1-finger hinge/);
    expect(m).toMatch(/needs a 2-finger hinge/);
    expect(m).not.toMatch(/hinge finger/);
  });
  it("two 2-finger hinges", () => {
    const m = bump("50340", "50340");
    expect(m).toMatch(/2-finger hinge bumps into #1's 2-finger hinge/);
    expect(m).toMatch(/needs a 1-finger hinge/);
  });
  it("ball into ball still reads well", () => {
    const m = bump("14417", "14417");
    expect(m).toMatch(/ball bumps into #1's ball/);
    expect(m).toMatch(/socket/);
  });
  it("messages stay short", () => {
    for (const [a, b] of [["44567b", "44567b"], ["50340", "50340"], ["14417", "14417"]]) {
      for (const e of bump(a, b).split("\n")) expect(e.length).toBeLessThanOrEqual(260);
    }
  });
});
