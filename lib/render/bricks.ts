import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { colorHex, isMetallic, isTrans } from "../catalog/colors";
import { findPart, splitPartNo, type PartDef, type Rotation } from "../catalog/parts";
import { PLATE, type BuildPart } from "../geometry/model";
import type { Mat4 } from "../geometry/pose";

export { PLATE };
const GAP = 0.012; // tiny gap so neighbouring bricks read as separate pieces
const STUD_R = 0.3;
const STUD_H = 0.2;
const STUD_SEGMENTS = 20;

const geometryCache = new Map<string, THREE.BufferGeometry>();
const edgeCache = new Map<string, THREE.BufferGeometry>();

function studGeometry(cx: number, cz: number, topY: number, hollow = false): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(STUD_R, STUD_R, STUD_H, STUD_SEGMENTS);
  g.translate(cx + 0.5, topY + STUD_H / 2, cz + 0.5);
  if (hollow) {
    const inner = new THREE.CylinderGeometry(STUD_R * 0.6, STUD_R * 0.6, 0.01, STUD_SEGMENTS);
    inner.translate(cx + 0.5, topY + STUD_H + 0.001, cz + 0.5);
    return mergeGeometries([g.toNonIndexed(), inner.toNonIndexed()])!;
  }
  return g.toNonIndexed();
}

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(x1 - x0 - 2 * GAP, y1 - y0 - GAP, z1 - z0 - 2 * GAP);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2 + GAP / 2, (z0 + z1) / 2);
  return g.toNonIndexed();
}

/** Profile in the y-z plane (u = mirrored z, v = y), extruded along x by w. High side ends up at z = 0. */
function profileAlongX(shape: THREE.Shape, w: number, d: number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth: w - 2 * GAP, bevelEnabled: false, curveSegments: 16 });
  g.rotateY(Math.PI / 2); // shape x → world -z, extrude z → world x
  g.translate(GAP, 0, d);
  return g.toNonIndexed();
}

function studsOn(def: PartDef, topY: number, hollow = false): THREE.BufferGeometry[] {
  const cells: [number, number][] = [];
  if (def.topStuds === "all") {
    const shape = def.cells ?? Array.from({ length: def.w * def.d }, (_, i) => [i % def.w, Math.floor(i / def.w)] as [number, number]);
    cells.push(...shape);
  } else if (Array.isArray(def.topStuds)) cells.push(...def.topStuds);
  return cells.map(([x, z]) => studGeometry(x, z, topY, hollow));
}

// Joint features of the articulated parts: which side they stick out of, where along that edge, and how far (studs; ball and socket: to the joint point).
type Joint = { type: "ball" | "socket" | "clip" | "finger" | "handle"; side: "back" | "left" | "right" | "top"; along: number; len: number };
const JOINTS: Record<string, Joint[]> = {
  "14417": [{ type: "ball", side: "back", along: 1, len: 0.5 }],
  "14418": [{ type: "socket", side: "right", along: 0.5, len: 0.5 }],
  "14704": [{ type: "socket", side: "back", along: 1, len: 0.5 }],
  "22890": [{ type: "ball", side: "right", along: 0.5, len: 0.5 }],
  "14419": [{ type: "ball", side: "left", along: 0.5, len: 0.5 }, { type: "socket", side: "right", along: 0.5, len: 0.5 }],
  "60470b": [{ type: "clip", side: "back", along: 0.5, len: 1.2 }, { type: "clip", side: "back", along: 1.5, len: 1.2 }],
  "11476": [{ type: "clip", side: "back", along: 1, len: 1.2 }],
  "63868": [{ type: "clip", side: "right", along: 0.5, len: 1.2 }],
  "61252": [{ type: "clip", side: "back", along: 0.5, len: 1.2 }],
  "60897": [{ type: "clip", side: "back", along: 0.5, len: 1.2 }],
  "44567b": [{ type: "finger", side: "back", along: 1, len: 1.3 }],
  "50340": [{ type: "finger", side: "back", along: 0.5, len: 1.3 }, { type: "finger", side: "back", along: 1.5, len: 1.3 }],
  "57909b": [{ type: "ball", side: "right", along: 1, len: 1.3 }],
  "48336": [{ type: "handle", side: "back", along: 1, len: 0.8 }],
  "2540": [{ type: "handle", side: "back", along: 1, len: 0.8 }],
  "60478": [{ type: "handle", side: "right", along: 0.5, len: 0.8 }],
  // features rising above the top surface (len = height above the top, in world units)
  "44861": [{ type: "clip", side: "top", along: 1.5, len: 0.5 }],
  "79987": [{ type: "clip", side: "top", along: 0.5, len: 0.5 }, { type: "clip", side: "top", along: 2.5, len: 0.5 }],
  "30383": [{ type: "finger", side: "top", along: 1.5, len: 0.56 }],
};

/** A clip or finger standing on the top surface, centred over a cell (d = 1). */
function topFeature(f: Joint, H: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const x0 = f.along - 0.5;
  if (f.type === "clip") {
    // short post plus an open ring whose axis runs along z
    parts.push(box(x0 + 0.38, H, 0.3, x0 + 0.62, H + f.len - 0.2, 0.7));
    const ring = new THREE.TorusGeometry(0.2, 0.07, 8, 24);
    ring.translate(f.along, H + f.len - 0.2, 0.5);
    parts.push(ring.toNonIndexed());
  } else {
    parts.push(box(x0 + 0.25, H, 0.2, x0 + 0.75, H + f.len, 0.8));
  }
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
}

/** One joint feature. Built pointing along +x from the origin (symmetric in z), then turned onto its side. */
function jointFeature(f: Joint, w: number, H: number): THREE.BufferGeometry {
  if (f.side === "top") return topFeature(f, H);
  const parts: THREE.BufferGeometry[] = [];
  const yc = H / 2;
  const slab = (x0: number, x1: number, half: number, y0 = 0, y1 = H) => parts.push(box(x0, y0, -half, x1, y1, half));
  const flatRing = (cx: number, r: number, tube: number) => {
    const t = new THREE.TorusGeometry(r, tube, 8, 24);
    t.rotateX(Math.PI / 2);
    t.translate(cx, yc, 0);
    parts.push(t.toNonIndexed());
  };
  switch (f.type) {
    case "ball": {
      // centred on the joint point (len out), so posing turns it in place
      const r = 0.3;
      const neckR = H > 0.5 ? 0.1 : 0.18;
      const neck = new THREE.CylinderGeometry(neckR, neckR, f.len, 12);
      neck.rotateZ(Math.PI / 2);
      neck.translate(f.len / 2, yc, 0);
      const ball = new THREE.SphereGeometry(r, 16, 12);
      ball.translate(f.len, yc, 0);
      parts.push(neck.toNonIndexed(), ball.toNonIndexed());
      break;
    }
    case "socket": {
      // a chunky cup around the ball, centred on the joint point (len out), open away from the plate
      slab(0, f.len, 0.2);
      const cup = new THREE.SphereGeometry(0.36, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.7);
      cup.rotateZ(Math.PI / 2);
      cup.translate(f.len, yc, 0);
      parts.push(cup.toNonIndexed());
      break;
    }
    case "clip":
      slab(0, 0.5, 0.12);
      flatRing(f.len - 0.29, 0.22, 0.07);
      break;
    case "finger":
      slab(0, f.len, 0.25);
      break;
    case "handle":
      // two side bars and a cross bar make a loop
      parts.push(box(0, 0, -0.38, f.len, H, -0.22), box(0, 0, 0.22, f.len, H, 0.38), box(f.len - 0.16, 0, -0.38, f.len, H, 0.38));
      break;
  }
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
  if (f.side === "back") {
    g.rotateY(Math.PI / 2); // +x → -z
    g.translate(f.along, 0, 0);
  } else if (f.side === "left") {
    g.rotateY(Math.PI);
    g.translate(0, 0, f.along);
  } else {
    g.translate(w, 0, f.along);
  }
  return g;
}

/** A thin pointed leaf in the x-y plane, base at the origin, tip at (0, len). */
function leaf(len: number, wid: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(wid, len * 0.45, 0, len);
  s.quadraticCurveTo(-wid, len * 0.45, 0, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.06, bevelEnabled: false, curveSegments: 12 });
  g.translate(0, 0, -0.03);
  return g;
}

/** Geometry for a part at rotation 0, occupying x∈[0,w], z∈[0,d], y∈[0,h*PLATE]. */
export function partGeometry(def: PartDef): THREE.BufferGeometry {
  const cached = geometryCache.get(def.id);
  if (cached) return cached;
  const H = def.h * PLATE;
  const { w, d } = def;
  const pieces: THREE.BufferGeometry[] = [];

  switch (def.kind) {
    case "brick":
    case "plate":
    case "tile": {
      if (def.cells) for (const [x, z] of def.cells) pieces.push(box(x, 0, z, x + 1, H, z + 1));
      else pieces.push(box(0, 0, 0, w, H, d));
      if (def.kind !== "tile") pieces.push(...studsOn(def, H));
      break;
    }
    case "baseplate": {
      pieces.push(box(0, H * 0.6, 0, w, H, d));
      pieces.push(...studsOn(def, H));
      break;
    }
    case "slope": {
      const lip = Math.min(0.25, H * 0.25);
      const s = new THREE.Shape();
      s.moveTo(0, GAP);
      s.lineTo(d - GAP, GAP);
      s.lineTo(d - GAP, H);
      s.lineTo(d - 1, H);
      s.lineTo(GAP, lip);
      s.closePath();
      pieces.push(profileAlongX(s, w, d));
      pieces.push(...studsOn(def, H));
      break;
    }
    case "inverted-slope": {
      const s = new THREE.Shape();
      s.moveTo(d - 1, GAP);
      s.lineTo(d - GAP, GAP);
      s.lineTo(d - GAP, H);
      s.lineTo(GAP, H);
      s.lineTo(GAP, H - 0.25);
      s.closePath();
      pieces.push(profileAlongX(s, w, d));
      pieces.push(...studsOn(def, H));
      break;
    }
    case "curved-slope": {
      if (def.id === "93273") {
        // Double curved slope: arches along x, high in the middle.
        const s = new THREE.Shape();
        s.moveTo(GAP, GAP);
        s.lineTo(w - GAP, GAP);
        s.lineTo(w - GAP, 0.12);
        s.quadraticCurveTo(w * 0.62, H, w / 2, H);
        s.quadraticCurveTo(w * 0.38, H, GAP, 0.12);
        s.closePath();
        const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * GAP, bevelEnabled: false, curveSegments: 16 });
        g.translate(0, 0, GAP);
        pieces.push(g.toNonIndexed());
      } else if (def.id === "54200") {
        const s = new THREE.Shape();
        s.moveTo(GAP, GAP);
        s.lineTo(d - GAP, GAP);
        s.lineTo(d - GAP, H);
        s.lineTo(d - 0.25, H);
        s.lineTo(GAP, 0.1);
        s.closePath();
        pieces.push(profileAlongX(s, w, d));
      } else {
        const s = new THREE.Shape();
        s.moveTo(GAP, GAP);
        s.lineTo(d - GAP, GAP);
        s.lineTo(d - GAP, H);
        s.quadraticCurveTo(d * 0.25, H, GAP, 0.12);
        s.closePath();
        pieces.push(profileAlongX(s, w, d));
      }
      break;
    }
    case "round-brick":
    case "round-plate":
    case "round-tile": {
      const r = w / 2 - 0.02 - GAP;
      const g = new THREE.CylinderGeometry(r, r, H - GAP, 32);
      g.translate(w / 2, H / 2 + GAP / 2, d / 2);
      pieces.push(g.toNonIndexed());
      if (def.kind !== "round-tile") pieces.push(...studsOn(def, H, w === 1 && def.kind === "round-brick"));
      break;
    }
    case "cone": {
      const g = new THREE.CylinderGeometry(0.3, 0.48, H - GAP, 28);
      g.translate(0.5, H / 2 + GAP / 2, 0.5);
      pieces.push(g.toNonIndexed(), studGeometry(0, 0, H, true));
      break;
    }
    case "tooth-plate": {
      pieces.push(box(0, 0, 0, 1, H, 1), ...studsOn(def, H));
      const tooth = new THREE.ConeGeometry(0.22, 0.7, 16);
      if (def.id === "49668") {
        tooth.rotateX(Math.PI / 2); // points toward +z (front)
        tooth.translate(0.5, H / 2, 1.3);
      } else {
        tooth.rotateX(Math.PI / 4);
        tooth.translate(0.5, H + 0.15, 1.1);
      }
      pieces.push(tooth.toNonIndexed());
      break;
    }
    case "leaf-plate": {
      pieces.push(box(0, 0, 0, w, H, d), ...studsOn(def, H));
      if (def.id === "32607") {
        // three leaves fanning out flat, tipped up a little
        for (let k = 0; k < 3; k++) {
          const l = leaf(0.9, 0.55);
          l.rotateX(Math.PI / 2 - 0.3);
          l.rotateY((k * 2 * Math.PI) / 3);
          l.translate(0.5, H * 0.6, 0.5);
          pieces.push(l);
        }
      } else {
        // 5151: tall leaf curving up and out to the front; 3565: broad leaf lying flat out the front
        const upright = def.id === "5151";
        const l = upright ? leaf(1.8, 0.9) : leaf(1.6, 1.3);
        l.rotateX(upright ? Math.PI / 5 : Math.PI / 2);
        l.translate(w / 2, upright ? H : H / 2, 0.5);
        pieces.push(l);
      }
      break;
    }
    case "ball-plate":
    case "socket-plate":
    case "clip-plate":
    case "hinge-plate":
    case "handle-plate":
    case "ball-brick": {
      pieces.push(box(0, 0, 0, w, H, d), ...studsOn(def, H));
      for (const f of JOINTS[def.id] ?? []) pieces.push(jointFeature(f, w, H));
      break;
    }
    case "bar-plate": {
      // round plate on top with one stud, thin angled bar hanging down to the bottom
      const top = new THREE.CylinderGeometry(0.49, 0.49, PLATE - GAP, 24);
      top.translate(0.5, H - PLATE / 2 + GAP / 2, 0.5);
      pieces.push(top.toNonIndexed(), ...studsOn(def, H));
      const tilt = 0.25;
      const len = (H - PLATE) / Math.cos(tilt);
      const bar = new THREE.CylinderGeometry(0.07, 0.07, len, 10);
      bar.rotateZ(tilt);
      bar.translate(0.5 + (Math.sin(tilt) * len) / 2, GAP + ((H - PLATE) / 2), 0.5);
      pieces.push(bar.toNonIndexed());
      break;
    }
  }

  const merged = mergeGeometries(pieces.map((p) => (p.index ? p.toNonIndexed() : p)))!;
  merged.computeVertexNormals();
  geometryCache.set(def.id, merged);
  return merged;
}

function edgesFor(def: PartDef): THREE.BufferGeometry {
  const cached = edgeCache.get(def.id);
  if (cached) return cached;
  const e = new THREE.EdgesGeometry(partGeometry(def), 35);
  edgeCache.set(def.id, e);
  return e;
}

// ---------- materials ----------

export type PartStyle = "normal" | "faded" | "new";

const materialCache = new Map<string, THREE.Material>();

export function partMaterial(color: string, style: PartStyle = "normal"): THREE.Material {
  const key = `${color}|${style}`;
  const cached = materialCache.get(key);
  if (cached) return cached;
  const base = new THREE.Color(colorHex(color));
  if (style === "faded") base.lerp(new THREE.Color("#ffffff"), 0.5);
  const trans = isTrans(color);
  const metal = isMetallic(color);
  const m = new THREE.MeshStandardMaterial({
    color: base,
    roughness: metal ? 0.35 : 0.42,
    metalness: metal ? 0.55 : 0.0,
    transparent: trans,
    opacity: trans ? 0.6 : 1,
    emissive: style === "new" ? base.clone().multiplyScalar(0.12) : new THREE.Color(0),
  });
  materialCache.set(key, m);
  return m;
}

const edgeMaterials = {
  normal: new THREE.LineBasicMaterial({ color: "#000000", transparent: true, opacity: 0.22 }),
  faded: new THREE.LineBasicMaterial({ color: "#000000", transparent: true, opacity: 0.12 }),
  // New pieces in a step get a bright orange outline (the viewer makes it pulse).
  new: new THREE.LineBasicMaterial({ color: "#ff7a00", transparent: true, opacity: 1 }),
};

/** Makes the outline of the current step's new pieces pulse. Call every frame. */
export function pulseNewOutline(seconds: number) {
  edgeMaterials.new.opacity = 0.55 + 0.45 * Math.sin(seconds * 5);
}

// ---------- placement ----------

const ROT: Record<Rotation, { angle: number; t: (w: number, d: number) => [number, number] }> = {
  0: { angle: 0, t: () => [0, 0] },
  90: { angle: -Math.PI / 2, t: (_w, d) => [d, 0] },
  180: { angle: Math.PI, t: (w, d) => [w, d] },
  270: { angle: Math.PI / 2, t: (w) => [0, w] },
};

function printDecal(bp: BuildPart, def: PartDef, H: number): THREE.Object3D | null {
  const { printed } = splitPartNo(bp.part);
  if (!printed) return null;
  if (def.kind === "round-tile" || def.kind === "tile") {
    // Eyes (the most common print): black pupil with a white sparkle.
    const g = new THREE.Group();
    const pupil = new THREE.Mesh(new THREE.CircleGeometry(def.w * 0.24, 24), new THREE.MeshBasicMaterial({ color: "#111111" }));
    pupil.rotation.x = -Math.PI / 2;
    pupil.position.set(def.w / 2, H + 0.003, def.d / 2);
    const shine = new THREE.Mesh(new THREE.CircleGeometry(def.w * 0.07, 16), new THREE.MeshBasicMaterial({ color: "#ffffff" }));
    shine.rotation.x = -Math.PI / 2;
    shine.position.set(def.w / 2 + 0.08, H + 0.005, def.d / 2 - 0.08);
    g.add(pupil, shine);
    return g;
  }
  return null;
}

/** A positioned mesh (with edge lines) for one part. */
export function partObject(bp: BuildPart, style: PartStyle = "normal"): THREE.Object3D | null {
  const def = findPart(bp.part);
  if (!def) return null;
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(partGeometry(def), partMaterial(bp.color, style));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  group.add(new THREE.LineSegments(edgesFor(def), edgeMaterials[style]));
  const decal = printDecal(bp, def, def.h * PLATE);
  if (decal) group.add(decal);
  const r = ROT[bp.rot] ?? ROT[0];
  const [tx, tz] = r.t(def.w, def.d);
  group.rotation.y = r.angle;
  group.position.set(bp.x + tx, bp.y * PLATE, bp.z + tz);
  return group;
}

export function modelBounds(parts: BuildPart[]): THREE.Box3 {
  const b = new THREE.Box3();
  for (const p of parts) {
    const def = findPart(p.part);
    if (!def) continue;
    const sx = p.rot === 90 || p.rot === 270 ? def.d : def.w;
    const sz = p.rot === 90 || p.rot === 270 ? def.w : def.d;
    b.expandByPoint(new THREE.Vector3(p.x, p.y * PLATE, p.z));
    b.expandByPoint(new THREE.Vector3(p.x + sx, (p.y + def.h) * PLATE + STUD_H, p.z + sz));
  }
  return b;
}

function posedBounds(parts: BuildPart[], transforms: Mat4[]): THREE.Box3 {
  const b = new THREE.Box3();
  const m = new THREE.Matrix4();
  parts.forEach((p, i) => {
    const one = modelBounds([p]);
    if (one.isEmpty()) return;
    m.fromArray(transforms[i]);
    for (const x of [one.min.x, one.max.x]) for (const y of [one.min.y, one.max.y]) for (const z of [one.min.z, one.max.z]) {
      b.expandByPoint(new THREE.Vector3(x, y, z).applyMatrix4(m));
    }
  });
  return b;
}

/**
 * Builds a group holding the model, centered on the origin with its bottom at y = 0.
 * `styles` decides how each part is shown; parts mapped to "hidden" are skipped.
 * `transforms` (one per part, from solvePoses) shows the posed model; framing then follows the posed shape.
 */
export function buildModelGroup(parts: BuildPart[], styleOf: (i: number) => PartStyle | "hidden" = () => "normal", transforms?: Mat4[]): THREE.Group {
  const inner = new THREE.Group();
  parts.forEach((p, i) => {
    const style = styleOf(i);
    if (style === "hidden") return;
    const obj = partObject(p, style);
    if (obj) {
      if (transforms) obj.applyMatrix4(new THREE.Matrix4().fromArray(transforms[i]));
      obj.userData.partIndex = i;
      inner.add(obj);
    }
  });
  const b = transforms ? posedBounds(parts, transforms) : modelBounds(parts);
  const c = b.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -b.min.y, -c.z);
  const outer = new THREE.Group();
  outer.add(inner);
  return outer;
}

export function modelRadius(parts: BuildPart[], transforms?: Mat4[]): number {
  const b = transforms ? posedBounds(parts, transforms) : modelBounds(parts);
  return Math.max(2, b.getSize(new THREE.Vector3()).length() / 2);
}
