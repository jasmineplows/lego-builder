import { worldCells, worldPorts, type PartDef, type WorldPort } from "../catalog/parts";
import { partDef, type BuildPart, type Pose, type Step } from "./model";
import { snaps } from "./validate";

export type SnapDir = "left" | "right" | "front" | "back" | "up" | "down";
export type SnapNote = {
  text: string;
  /** The part that arrives (placed later). */
  part: number;
  /** The part it snaps to. */
  other: number;
  dir: SnapDir;
  /** Unit axis direction the arriving part moves to meet its partner. */
  vec: [number, number, number];
};

/** Short kid-friendly label for joint pieces; null for every other part. */
export function jointLabel(def: PartDef): string | null {
  switch (def.kind) {
    case "ball-plate": return "ball plate";
    case "socket-plate": return "socket plate";
    case "clip-plate": return "clip plate";
    case "hinge-plate": return "hinge";
    case "handle-plate": return "handle plate";
    case "ball-brick": return "ball brick";
    case "bar-plate": return "bar";
    default: return null;
  }
}

function centre(def: PartDef, p: BuildPart): [number, number, number] {
  const cells = worldCells(def, p);
  const n = cells.length || 1;
  const cx = cells.reduce((s, c) => s + c[0] + 0.5, 0) / n;
  const cz = cells.reduce((s, c) => s + c[1] + 0.5, 0) / n;
  return [cx, p.y + def.h / 2, cz];
}

function direction(from: [number, number, number], to: [number, number, number]): { dir: SnapDir; vec: [number, number, number] } {
  const dx = to[0] - from[0];
  const dz = to[2] - from[2];
  const dy = to[1] - from[1];
  if (Math.hypot(dx, dz) >= 0.5) {
    if (Math.abs(dx) >= Math.abs(dz)) return dx > 0 ? { dir: "right", vec: [1, 0, 0] } : { dir: "left", vec: [-1, 0, 0] };
    return dz > 0 ? { dir: "front", vec: [0, 0, 1] } : { dir: "back", vec: [0, 0, -1] };
  }
  if (dy > 0) return { dir: "up", vec: [0, 1, 0] };
  return { dir: "down", vec: [0, -1, 0] };
}

function wording(a: WorldPort, name: string): string {
  switch (a.type) {
    case "towball": return `Snap the ball into the socket on the ${name}.`;
    case "towsocket": return `Snap the socket onto the ball on the ${name}.`;
    case "clip": return `Clip it onto the bar of the ${name}.`;
    case "bar": return `Hang the clip of the ${name} on this bar.`;
    default: return `Click the hinge together with the ${name}.`;
  }
}

/** One kid-friendly line per pose, naming the part that swings (`moving` from solvePoses). */
export function poseNotes(parts: BuildPart[], poses: Pose[], moving: number[][]): string[] {
  return poses.map(({ a, b, bend, turn }, k) => {
    const part = moving[k]?.includes(a) ? a : b;
    const def = partDef(parts[part]);
    const name = `${parts[part].color.toLowerCase()} ${(def && jointLabel(def)) ?? "piece"}`;
    const moves = [
      bend ? `tip it ${bend > 0 ? "up" : "down"} ${Math.abs(bend)}°` : "",
      turn ? `swing it ${turn > 0 ? "left" : "right"} ${Math.abs(turn)}°` : "",
    ].filter(Boolean);
    return `Bend the joint at the ${name}: ${moves.join(", then ") || "keep it straight"}.`;
  });
}

/** Snap instructions for one step. A mate belongs to the step of the part placed later. */
export function snapNotes(parts: BuildPart[], mates: [number, number][], steps: Step[], stepIndex: number): SnapNote[] {
  const stepOf = new Map<number, number>();
  steps.forEach((s, k) => s.parts.forEach((i) => stepOf.set(i, k)));
  const notes: SnapNote[] = [];
  for (const [a, b] of mates) {
    const sa = stepOf.get(a);
    const sb = stepOf.get(b);
    if (sa === undefined || sb === undefined) continue;
    const [part, other] = sa > sb || (sa === sb && a > b) ? [a, b] : [b, a];
    if (Math.max(sa, sb) !== stepIndex) continue;
    const da = partDef(parts[part]);
    const db = partDef(parts[other]);
    if (!da || !db) continue;
    const pa = worldPorts(da, parts[part]);
    const pb = worldPorts(db, parts[other]);
    const port = pa.find((x) => pb.some((y) => snaps(x, y))) ?? pa[0];
    if (!port) continue;
    const name = `${parts[other].color.toLowerCase()} ${jointLabel(db) ?? "piece"}`;
    const { dir, vec } = direction(centre(da, parts[part]), centre(db, parts[other]));
    notes.push({ text: wording(port, name), part, other, dir, vec });
  }
  return notes.sort((x, y) => x.part - y.part || x.other - y.other);
}
