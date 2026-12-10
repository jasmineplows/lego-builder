import { worldCells, type PartDef } from "../catalog/parts";
import { partDef, type BuildPart, type Step } from "./model";
import type { ValidationResult } from "./validate";

/**
 * Work out a building order from a validated model.
 * Each part is placed only when it can actually be pressed on:
 *  - pressed down onto studs of parts already placed (nothing already placed blocks it from above), or
 *  - pressed up under a part already placed (nothing blocks it from below), or
 *  - set on the table (y = 0) to be joined up later.
 * Then consecutive parts on the same layer are grouped into steps.
 */
export function planSteps(parts: BuildPart[], v: Pick<ValidationResult, "below" | "above" | "links">, perStep: number): Step[] {
  const n = parts.length;
  const defs = parts.map((p) => partDef(p)!) as PartDef[];
  const cells = parts.map((p, i) => new Set(worldCells(defs[i], p).map(([x, z]) => `${x},${z}`)));
  const top = (i: number) => parts[i].y + defs[i].h;
  const overlaps = (a: number, b: number) => {
    for (const c of cells[a]) if (cells[b].has(c)) return true;
    return false;
  };
  // Precompute column relationships (parts sharing a footprint cell).
  const sharesColumn: number[][] = Array.from({ length: n }, () => []);
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) if (overlaps(a, b)) {
    sharesColumn[a].push(b);
    sharesColumn[b].push(a);
  }

  const placed = new Array<boolean>(n).fill(false);
  const order: number[] = [];

  const clearAbove = (i: number) => !sharesColumn[i].some((j) => placed[j] && parts[j].y >= top(i));
  const clearBelow = (i: number) => !sharesColumn[i].some((j) => placed[j] && top(j) <= parts[i].y);

  const centre = (i: number) => {
    const d = defs[i];
    return [parts[i].x + d.w / 2, parts[i].z + d.d / 2];
  };

  while (order.length < n) {
    const last = order.length ? order[order.length - 1] : -1;
    let best = -1;
    let bestScore = Infinity;
    let fallback = -1;
    let fallbackScore = Infinity;

    for (let i = 0; i < n; i++) {
      if (placed[i]) continue;
      const pressDown = v.below[i].some((j) => placed[j]) && clearAbove(i);
      const pressUp = v.above[i].some((j) => placed[j]) && clearBelow(i);
      const onTable = parts[i].y === 0 && clearAbove(i);
      const connected = v.links[i].some((j) => placed[j]);

      let dist = 0;
      if (last >= 0) {
        const [ax, az] = centre(last);
        const [bx, bz] = centre(i);
        dist = Math.abs(ax - bx) + Math.abs(az - bz);
      }
      // Lower layers first; prefer joining what's already built; then stay close to the last part.
      const score = parts[i].y * 1000 + (connected ? 0 : 400) + dist;

      if (pressDown || pressUp || onTable) {
        if (score < bestScore) {
          bestScore = score;
          best = i;
        }
      } else if (connected || order.length === 0) {
        if (score < fallbackScore) {
          fallbackScore = score;
          fallback = i;
        }
      }
    }
    let pick = best >= 0 ? best : fallback;
    if (pick < 0) {
      // Should not happen for a connected model, but never loop forever.
      pick = placed.findIndex((p) => !p);
    }
    placed[pick] = true;
    order.push(pick);
  }

  // Group into steps: same layer (y), at most perStep parts.
  const steps: Step[] = [];
  let cur: number[] = [];
  for (const i of order) {
    if (cur.length && (cur.length >= perStep || parts[cur[0]].y !== parts[i].y)) {
      steps.push({ parts: cur });
      cur = [];
    }
    cur.push(i);
  }
  if (cur.length) steps.push({ parts: cur });
  return steps;
}
