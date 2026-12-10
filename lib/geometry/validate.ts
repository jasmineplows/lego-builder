import { findColor } from "../catalog/colors";
import { worldBottom, worldCells, worldTopStuds, type PartDef } from "../catalog/parts";
import type { InventoryItem } from "../inventory/parse";
import { GRID_LIMIT, HEIGHT_LIMIT, invKey, partDef, type BuildPart, type ShortfallItem } from "./model";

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
};

export type ValidateOptions = {
  inventory: InventoryItem[];
  mode: "mine" | "dream";
  maxParts?: number;
};

const k3 = (x: number, y: number, z: number) => `${x},${y},${z}`;

export function validateBuild(parts: BuildPart[], opts: ValidateOptions): ValidationResult {
  const errors: string[] = [];
  const n = parts.length;
  const links: number[][] = Array.from({ length: n }, () => []);
  const below: number[][] = Array.from({ length: n }, () => []);
  const above: number[][] = Array.from({ length: n }, () => []);

  if (n === 0) return { ok: false, errors: ["The build has no parts."], shortfall: [], links, below, above };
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
  if (errors.length) return { ok: false, errors, shortfall: [], links, below, above };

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
          ? `#${g[0]} (${parts[g[0]].part} at x=${parts[g[0]].x},y=${parts[g[0]].y},z=${parts[g[0]].z}) is floating: no studs connect it to any other part.`
          : `Parts ${list} are not connected to the main model. Every part must click onto studs of another part (smooth tiles and slope faces have no studs).`,
      );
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

  return { ok: errors.length === 0, errors, shortfall, links, below, above };
}
