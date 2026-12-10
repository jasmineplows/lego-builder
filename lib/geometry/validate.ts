import { findColor } from "../catalog/colors";
import { worldBottom, worldCells, worldFeatureCells, worldPorts, worldTopStuds, type PartDef, type WorldPort } from "../catalog/parts";
import type { InventoryItem } from "../inventory/parse";
import { GRID_LIMIT, HEIGHT_LIMIT, PLATE, invKey, partDef, type BuildPart, type Pose, type ShortfallItem } from "./model";
import { applyMat4, invertRigid, solvePoses } from "./pose";

export type ValidationResult = {
  ok: boolean;
  errors: string[];
  shortfall: ShortfallItem[];
  /** adjacency: for each part, the parts it clicks onto (either direction) */
  links: number[][];
  /** for each part, parts whose studs it sits on (it is above them) */
  below: number[][];
  /** for each part, parts sitting on its studs */
  above: number[][];
  /** snapped joint pairs [a, b] with a < b (also present in `links`, not in below/above) */
  mates: [number, number][];
};

export type ValidateOptions = {
  inventory: InventoryItem[];
  mode: "mine" | "dream";
  maxParts?: number;
};

const k3 = (x: number, y: number, z: number) => `${x},${y},${z}`;

const OPPOSITE: Record<string, string> = { back: "front", front: "back", left: "right", right: "left" };

/** Do two world ports snap together? (rules: docs/articulated-parts.md) */
export function snaps(a: WorldPort, b: WorldPort): boolean {
  const [ax, ay, az] = a.world;
  const [bx, by, bz] = b.world;
  const same = Math.abs(ax - bx) <= 0.01 && Math.abs(ay - by) <= 0.01 && Math.abs(az - bz) <= 0.01;
  const pair = (t1: string, t2: string) => (a.type === t1 && b.type === t2) || (a.type === t2 && b.type === t1);
  if (pair("towball", "towsocket")) return same && OPPOSITE[a.facing] === b.facing;
  if (pair("finger1", "finger2")) return same && a.axis === b.axis && OPPOSITE[a.facing] === b.facing;
  if (pair("clip", "bar")) return a.axis === b.axis && Math.abs(ax - bx) <= 0.1 && Math.abs(az - bz) <= 0.1 && Math.abs(ay - by) <= 0.25;
  return false;
}

/** Plain name of the joint at a feature voxel, for messages. */
function jointName(def: PartDef, cx: number): string {
  switch (def.kind) {
    case "ball-plate": case "ball-brick": return "ball";
    case "socket-plate": return def.id === "14419" && cx < 0 ? "ball" : "socket";
    case "clip-plate": return "clip";
    case "handle-plate": return "handle bar";
    case "hinge-plate": return def.id === "30383" ? "finger on top" : def.id === "50340" ? "2-finger hinge" : "1-finger hinge";
    default: return "spike";
  }
}
const SNAPS_ONLY: Record<string, string> = {
  ball: "a ball snaps only into a socket facing it",
  socket: "a socket snaps only onto a ball facing it",
  clip: "a clip snaps only onto a handle bar",
  "handle bar": "a handle bar takes only a clip",
  "1-finger hinge": "a 1-finger hinge needs a 2-finger hinge facing it",
  "2-finger hinge": "a 2-finger hinge needs a 1-finger hinge facing it",
};

export function validateBuild(parts: BuildPart[], opts: ValidateOptions): ValidationResult {
  const errors: string[] = [];
  const n = parts.length;
  const links: number[][] = Array.from({ length: n }, () => []);
  const below: number[][] = Array.from({ length: n }, () => []);
  const above: number[][] = Array.from({ length: n }, () => []);

  const mates: [number, number][] = [];

  if (n === 0) return { ok: false, errors: ["The build has no parts."], shortfall: [], links, below, above, mates };
  if (opts.maxParts && n > opts.maxParts) errors.push(`The build has ${n} parts; the limit for this size is ${opts.maxParts}.`);

  // 1. Each part: known shape, known color, valid placement.
  const defs: (PartDef | undefined)[] = parts.map((p, i) => {
    const def = partDef(p);
    if (!def) errors.push(`#${i}: part "${p.part}" is not in the parts catalog.`);
    if (!findColor(p.color)) errors.push(`#${i}: color "${p.color}" is not a known color.`);
    for (const [axis, v] of [["x", p.x], ["y", p.y], ["z", p.z]] as const) {
      if (!Number.isInteger(v)) errors.push(`#${i}: ${axis}=${v} must be a whole number.`);
    }
    if (![0, 90, 180, 270].includes(p.rot)) errors.push(`#${i}: rot=${p.rot} must be 0, 90, 180 or 270.`);
    if (def && def.kind === "baseplate" && p.y !== 0) errors.push(`#${i}: a baseplate must be at y=0.`);
    return def;
  });
  if (errors.length) return { ok: false, errors, shortfall: [], links, below, above, mates };

  // 2. Bounds and overlaps (voxels of 1 stud × 1 stud × 1 plate).
  const occupied = new Map<string, number>();
  const overlapPairs = new Set<string>();
  parts.forEach((p, i) => {
    const def = defs[i]!;
    const cells = worldCells(def, p);
    for (const [cx, cz] of cells) {
      if (cx < 0 || cz < 0 || cx >= GRID_LIMIT || cz >= GRID_LIMIT) {
        errors.push(`#${i}: goes outside the ${GRID_LIMIT}x${GRID_LIMIT} building area at (${cx}, ${cz}).`);
        return;
      }
    }
    if (p.y < 0 || p.y + def.h > HEIGHT_LIMIT) {
      errors.push(`#${i}: y=${p.y} is out of range (0 to ${HEIGHT_LIMIT - def.h}).`);
      return;
    }
    for (const [cx, cz] of cells) {
      for (let dy = 0; dy < def.h; dy++) {
        const key = k3(cx, p.y + dy, cz);
        const other = occupied.get(key);
        if (other !== undefined) {
          const pair = `${other}-${i}`;
          if (!overlapPairs.has(pair)) {
            overlapPairs.add(pair);
            errors.push(`#${i} (${parts[i].part} at x=${p.x},y=${p.y},z=${p.z}) overlaps #${other} (${parts[other].part} at x=${parts[other].x},y=${parts[other].y},z=${parts[other].z}) at cell x=${cx},y=${p.y + dy},z=${cz}.`);
          }
        } else occupied.set(key, i);
      }
    }
  });

  // 2b. Joint mates: ports of different parts that line up snap together (a link, not a press-down link).
  const where = (i: number) => `${parts[i].part} at x=${parts[i].x},y=${parts[i].y},z=${parts[i].z}`;
  const ports: { i: number; ports: WorldPort[] }[] = [];
  parts.forEach((p, i) => {
    if (defs[i]!.ports) ports.push({ i, ports: worldPorts(defs[i]!, p) });
  });
  const mated = new Set<string>();
  for (let a = 0; a < ports.length; a++) {
    for (let b = a + 1; b < ports.length; b++) {
      if (ports[a].ports.some((pa) => ports[b].ports.some((pb) => snaps(pa, pb)))) {
        const [i, j] = [ports[a].i, ports[b].i]; // ports are in part order, so i < j
        mated.add(`${i}-${j}`);
        mates.push([i, j]);
        links[i].push(j);
        links[j].push(i);
      }
    }
  }

  // 2c. Joint space: the voxels a joint needs must stay free (except for the part it snaps to).
  const featureAt = new Map<string, { i: number; name: string }[]>();
  const jointPairs = new Set<string>();
  parts.forEach((p, i) => {
    const def = defs[i]!;
    if (!def.features) return;
    const feats = worldFeatureCells(def, p);
    def.features.forEach(([fx], idx) => {
      const [x, y, z] = feats[idx];
      if (x < 0 || z < 0 || x >= GRID_LIMIT || z >= GRID_LIMIT || y < 0) return;
      const name = jointName(def, fx);
      const body = occupied.get(k3(x, y, z));
      if (body !== undefined && body !== i) {
        const key = `b${body}-${i}`;
        if (!jointPairs.has(key)) {
          jointPairs.add(key);
          errors.push(`#${body} (${where(body)}) is inside the ${name} of #${i} (${where(i)}). Keep the joint's side free.`);
        }
      }
      const k = k3(x, y, z);
      const list = featureAt.get(k) ?? [];
      for (const o of list) {
        if (o.i === i) continue;
        const [lo, hi] = o.i < i ? [o.i, i] : [i, o.i];
        const key = `f${lo}-${hi}`;
        if (jointPairs.has(key) || mated.has(`${lo}-${hi}`)) continue;
        jointPairs.add(key);
        const hiName = hi === i ? name : o.name;
        const loName = hi === i ? o.name : name;
        errors.push(`#${hi}'s ${hiName} bumps into #${lo}'s ${loName} but they don't snap: ${SNAPS_ONLY[hiName] ?? "joints must line up exactly to snap"}.`);
      }
      list.push({ i, name });
      featureAt.set(k, list);
    });
  });

  // 3. Stud connections: a part's bottom sockets at height y meet studs on top of another part ending at y.
  const studsAt = new Map<string, number>();
  parts.forEach((p, i) => {
    const def = defs[i]!;
    for (const [cx, cz] of worldTopStuds(def, p)) studsAt.set(k3(cx, p.y + def.h, cz), i);
  });
  parts.forEach((p, i) => {
    const def = defs[i]!;
    for (const [cx, cz] of worldBottom(def, p)) {
      const j = studsAt.get(k3(cx, p.y, cz));
      if (j !== undefined && j !== i && !below[i].includes(j)) {
        below[i].push(j);
        above[j].push(i);
        links[i].push(j);
        links[j].push(i);
      }
    }
  });

  // 4. Everything must be one connected piece.
  const comp = new Array(n).fill(-1);
  let compCount = 0;
  for (let s = 0; s < n; s++) {
    if (comp[s] !== -1) continue;
    const stack = [s];
    comp[s] = compCount;
    while (stack.length) {
      const a = stack.pop()!;
      for (const b of links[a]) if (comp[b] === -1) {
        comp[b] = compCount;
        stack.push(b);
      }
    }
    compCount++;
  }
  if (compCount > 1) {
    const groups: number[][] = Array.from({ length: compCount }, () => []);
    comp.forEach((c, i) => groups[c].push(i));
    groups.sort((a, b) => b.length - a.length);
    for (const g of groups.slice(1)) {
      const lonely = g.length === 1 && parts[g[0]].y > 0;
      const list = g.slice(0, 12).map((i) => `#${i}`).join(", ") + (g.length > 12 ? ` and ${g.length - 12} more` : "");
      errors.push(
        lonely
          ? `#${g[0]} (${parts[g[0]].part} at x=${parts[g[0]].x},y=${parts[g[0]].y},z=${parts[g[0]].z}) is floating: no studs or joints connect it to any other part.`
          : `Parts ${list} are not connected to the main model. Every part must click onto studs of another part or snap into a matching joint (smooth tiles and slope faces have no studs).`,
      );
    }
    // One hint at most: a joint of a loose part that nearly meets a compatible joint of another group.
    const MATE_WITH: Record<string, string> = { towball: "towsocket", towsocket: "towball", clip: "bar", bar: "clip", finger1: "finger2", finger2: "finger1" };
    const HOW: Record<string, string> = {
      towball: "A ball and socket must face each other with a 1 stud gap at the same height",
      towsocket: "A ball and socket must face each other with a 1 stud gap at the same height",
      finger1: "A 1-finger and 2-finger hinge must face each other with a 1 stud gap at the same height",
      finger2: "A 1-finger and 2-finger hinge must face each other with a 1 stud gap at the same height",
      clip: "A clip must sit on the handle bar at the same height, parallel to it",
      bar: "A clip must sit on the handle bar at the same height, parallel to it",
    };
    const PLAIN: Record<string, string> = { towball: "ball", towsocket: "socket", clip: "clip", bar: "handle bar", finger1: "1-finger hinge", finger2: "2-finger hinge" };
    hint: for (const a of ports) for (const b of ports) {
      if (comp[a.i] === comp[b.i]) continue;
      for (const pa of a.ports) for (const pb of b.ports) {
        if (MATE_WITH[pa.type] !== pb.type) continue;
        if (Math.hypot(pa.world[0] - pb.world[0], pa.world[2] - pb.world[2]) > 1.5) continue;
        errors.push(`Hint: #${a.i}'s ${PLAIN[pa.type]} and #${b.i}'s ${PLAIN[pb.type]} are close but don't line up. ${HOW[pa.type]}.`);
        break hint;
      }
    }
  }

  // 5. Inventory.
  const shortfall: ShortfallItem[] = [];
  const have = new Map<string, InventoryItem>();
  for (const item of opts.inventory) if (item.usable) have.set(invKey(item.partNo, item.color), item);
  const need = new Map<string, { part: string; color: string; count: number; name: string }>();
  parts.forEach((p, i) => {
    const key = invKey(p.part, p.color);
    const cur = need.get(key) ?? { part: p.part, color: p.color, count: 0, name: defs[i]!.name };
    cur.count++;
    need.set(key, cur);
  });
  for (const [key, req] of need) {
    const owned = have.get(key)?.qty ?? 0;
    if (req.count > owned) {
      shortfall.push({ part: req.part, name: req.name, color: req.color, need: req.count, have: owned });
      if (opts.mode === "mine") {
        errors.push(
          owned === 0
            ? `Uses ${req.count} × ${req.part} in ${req.color}, but the inventory has none of that part in that color.`
            : `Uses ${req.count} × ${req.part} in ${req.color}, but the inventory only has ${owned}.`,
        );
      }
    }
  }

  return { ok: errors.length === 0, errors, shortfall, links, below, above, mates };
}

/**
 * Pose checks for a model that already passed validateBuild: each pose names a snapped bridge joint within its range,
 * and after posing no part's voxel centre lands inside a part of a differently posed segment (the two parts of each
 * posed joint are skipped) or below the table. Conservative: overlaps shallower than about half a voxel are not seen.
 */
export function validatePoses(parts: BuildPart[], poses: Pose[], v: Pick<ValidationResult, "links" | "mates">): string[] {
  const { errors, transforms, moving } = solvePoses(parts, poses, v);
  if (errors.length || poses.length === 0) return errors;

  const segment = parts.map((_, i) => moving.map((m, k) => (m.includes(i) ? k : "")).join(","));
  const voxels = new Map<string, Map<string, number>>();
  const centres = parts.map((p, i) => {
    const def = partDef(p)!;
    const grid = voxels.get(segment[i]) ?? new Map<string, number>();
    voxels.set(segment[i], grid);
    const out: [number, number, number][] = [];
    for (const [cx, cz] of worldCells(def, p)) for (let dy = 0; dy < def.h; dy++) {
      grid.set(k3(cx, p.y + dy, cz), i);
      out.push([cx + 0.5, (p.y + dy + 0.5) * PLATE, cz + 0.5]);
    }
    return out;
  });
  const posedPair = new Set(poses.map(({ a, b }) => `${Math.min(a, b)}-${Math.max(a, b)}`));
  const inverse = new Map(parts.map((_, i) => [segment[i], invertRigid(transforms[i])]));
  const reported = new Set<string>();
  const out: string[] = [];
  const inside = (g: number) => g - Math.floor(g) > 0.05 && g - Math.floor(g) < 0.95;
  parts.forEach((_, i) => {
    for (const c of centres[i]) {
      const posed = applyMat4(transforms[i], c);
      if (posed[1] < 0 && !reported.has(`t${i}`)) {
        reported.add(`t${i}`);
        out.push(`After posing, #${i} goes below the table.`);
      }
      for (const [seg, inv] of inverse) {
        if (seg === segment[i]) continue;
        const [gx, gy, gz] = applyMat4(inv, posed);
        const y = gy / PLATE;
        if (!inside(gx) || !inside(y) || !inside(gz)) continue;
        const j = voxels.get(seg)!.get(k3(Math.floor(gx), Math.floor(y), Math.floor(gz)));
        if (j === undefined) continue;
        const key = `${Math.min(i, j)}-${Math.max(i, j)}`;
        if (posedPair.has(key) || reported.has(key)) continue;
        reported.add(key);
        out.push(`After posing, #${Math.max(i, j)} runs into #${Math.min(i, j)}. Bend less or move the parts apart.`);
      }
    }
  });
  return out;
}
