import { worldPorts, type Facing, type WorldPort } from "../catalog/parts";
import { PLATE, partDef, type BuildPart, type Pose } from "./model";
import { snaps, type ValidationResult } from "./validate";

/** 4x4 rigid transform in 3D world units (x studs, y = plates × PLATE, z studs), column-major like THREE.Matrix4.fromArray. */
export type Mat4 = number[];
type Vec3 = [number, number, number];

type JointKind = "ball" | "hinge" | "clip";
/** Largest |bend| and |turn| in degrees. Hinges and clips only bend about their axis. */
const POSE_LIMITS: Record<JointKind, { bend: number; turn: number }> = {
  ball: { bend: 60, turn: 60 },
  hinge: { bend: 90, turn: 0 },
  clip: { bend: 90, turn: 0 },
};
const KIND_NAME: Record<JointKind, string> = { ball: "a ball joint", hinge: "a hinge", clip: "a clip on a bar" };

const IDENTITY: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const FACING: Record<Facing, Vec3> = { back: [0, 0, -1], front: [0, 0, 1], left: [-1, 0, 0], right: [1, 0, 0], up: [0, 1, 0] };

function mul(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    out[c * 4 + r] = s;
  }
  return out;
}

export function applyMat4(m: Mat4, [x, y, z]: Vec3): Vec3 {
  return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
}

/** Inverse of a rigid transform (rotation + translation). */
export function invertRigid(m: Mat4): Mat4 {
  const t: Vec3 = [m[12], m[13], m[14]];
  const out = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1];
  const [x, y, z] = applyMat4(out, t);
  out[12] = -x;
  out[13] = -y;
  out[14] = -z;
  return out;
}

/** Right-handed rotation by `deg` about the unit axis `u` through point `p`. */
function rotateAbout(p: Vec3, [x, y, z]: Vec3, deg: number): Mat4 {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const t = 1 - c;
  const r: Mat4 = [
    t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0,
    t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0,
    t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0,
    0, 0, 0, 1,
  ];
  const [qx, qy, qz] = applyMat4(r, p);
  r[12] = p[0] - qx;
  r[13] = p[1] - qy;
  r[14] = p[2] - qz;
  return r;
}

const metric = (w: WorldPort): Vec3 => [w.world[0], w.world[1] * PLATE, w.world[2]];
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function jointKind(p: WorldPort): JointKind {
  return p.type === "towball" || p.type === "towsocket" ? "ball" : p.type === "finger1" || p.type === "finger2" ? "hinge" : "clip";
}

/** The two parts' ports that snap together, or null. */
export function matedPorts(parts: BuildPart[], a: number, b: number): [WorldPort, WorldPort] | null {
  const da = partDef(parts[a]);
  const db = partDef(parts[b]);
  if (!da || !db) return null;
  const pb = worldPorts(db, parts[b]);
  for (const x of worldPorts(da, parts[a])) for (const y of pb) if (snaps(x, y)) return [x, y];
  return null;
}

function reach(links: number[][], from: number, cut: [number, number]): Set<number> {
  const seen = new Set([from]);
  const stack = [from];
  while (stack.length) {
    const u = stack.pop()!;
    for (const w of links[u]) {
      if ((u === cut[0] && w === cut[1]) || (u === cut[1] && w === cut[0]) || seen.has(w)) continue;
      seen.add(w);
      stack.push(w);
    }
  }
  return seen;
}

/**
 * Turns poses into one rigid transform per part. The side of each posed joint with more parts stays still
 * (on a tie, the side with #0); the other side swings about the joint: bend > 0 lifts it, turn > 0 swings it
 * counter-clockwise seen from above. Poses add up along a chain. With any error, every transform is the identity.
 */
export function solvePoses(
  parts: BuildPart[],
  poses: Pose[],
  v: Pick<ValidationResult, "links" | "mates">,
): { errors: string[]; transforms: Mat4[]; moving: number[][] } {
  const n = parts.length;
  const errors: string[] = [];
  const mated = new Set(v.mates.map(([a, b]) => `${a}-${b}`));
  const seen = new Map<string, number>();
  const joints: { a: number; b: number; far: Set<number>; rot: Mat4; ports: [WorldPort, WorldPort] }[] = [];

  poses.forEach((pose, k) => {
    const { a, b, bend, turn } = pose;
    const tag = `Pose ${k} (#${a}-#${b})`;
    if (![a, b, bend, turn].every(Number.isInteger)) return errors.push(`${tag}: a, b, bend and turn must be whole numbers.`);
    const key = `${Math.min(a, b)}-${Math.max(a, b)}`;
    if (a < 0 || b < 0 || a >= n || b >= n || !mated.has(key)) return errors.push(`Pose ${k}: #${a} and #${b} are not snapped together, so they can't bend.`);
    if (seen.has(key)) return errors.push(`${tag}: this joint is already posed in pose ${seen.get(key)}.`);
    seen.set(key, k);
    const ports = matedPorts(parts, a, b)!;
    const kind = jointKind(ports[0]);
    const lim = POSE_LIMITS[kind];
    if (Math.abs(bend) > lim.bend) errors.push(`${tag}: bend ${bend} is outside -${lim.bend}..${lim.bend} for ${KIND_NAME[kind]}.`);
    if (lim.turn === 0 && turn !== 0) errors.push(`${tag}: ${KIND_NAME[kind]} only bends one way; turn must be 0.`);
    else if (Math.abs(turn) > lim.turn) errors.push(`${tag}: turn ${turn} is outside -${lim.turn}..${lim.turn} for ${KIND_NAME[kind]}.`);
    const sideA = reach(v.links, a, [a, b]);
    if (sideA.has(b) || v.links[a].filter((j) => j === b).length > 1) {
      return errors.push(`${tag}: can't bend #${a}-#${b}: both sides are also joined elsewhere.`);
    }
    const sideB = reach(v.links, b, [a, b]);
    const aStays = sideA.size !== sideB.size ? sideA.size > sideB.size : !sideB.has(0);
    const [nearPort, farPort] = aStays ? ports : [ports[1], ports[0]];
    const f = FACING[nearPort.facing];
    const d: Vec3 = f[1] === 0 ? f : FACING[farPort.facing].map((x) => -x) as Vec3;
    const axis: Vec3 = [-d[2], 0, d[0]];
    if (kind !== "ball") {
      const pa = nearPort.axis ?? farPort.axis;
      if (Math.abs(axis[pa === "x" ? 0 : pa === "y" ? 1 : 2]) !== 1) throw new Error(`pose ${k}: bend axis is not the joint axis`);
    }
    const bar = ports.find((p) => p.type === "bar") ?? nearPort;
    const pivot = metric(bar);
    const bendRot = rotateAbout(pivot, axis, bend);
    const rot = kind === "ball" ? mul(rotateAbout(pivot, [0, 1, 0], turn), bendRot) : bendRot;
    joints.push({ a, b, far: aStays ? sideB : sideA, rot, ports });
  });

  const identity = () => Array.from({ length: n }, () => [...IDENTITY]);
  if (errors.length) return { errors, transforms: identity(), moving: [] };

  const root = Array.from({ length: n }, (_, i) => i).find((i) => joints.every((j) => !j.far.has(i))) ?? 0;
  const transforms: (Mat4 | null)[] = new Array(n).fill(null);
  transforms[root] = IDENTITY;
  const stack = [root];
  while (stack.length) {
    const u = stack.pop()!;
    for (const w of v.links[u]) {
      if (transforms[w]) continue;
      const joint = joints.find((j) => (j.a === u && j.b === w) || (j.a === w && j.b === u));
      transforms[w] = joint && joint.far.has(w) ? mul(transforms[u]!, joint.rot) : transforms[u];
      stack.push(w);
    }
  }
  const out = transforms.map((m) => [...(m ?? IDENTITY)]);
  for (const j of joints) {
    const [pa, pb] = j.ports;
    const before = dist(metric(pa), metric(pb));
    const after = dist(applyMat4(out[j.a], metric(pa)), applyMat4(out[j.b], metric(pb)));
    if (Math.abs(before - after) > 1e-6) throw new Error(`posed joint #${j.a}-#${j.b} came apart`);
  }
  return { errors, transforms: out, moving: joints.map((j) => [...j.far].sort((x, y) => x - y)) };
}
