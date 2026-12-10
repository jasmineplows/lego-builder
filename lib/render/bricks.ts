import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { colorHex, isMetallic, isTrans } from "../catalog/colors";
import { findPart, splitPartNo, type PartDef, type Rotation } from "../catalog/parts";
import type { BuildPart } from "../geometry/model";

// World units: 1 stud pitch = 1. 1 plate = 0.4 (real LEGO: 8 mm and 3.2 mm).
export const PLATE = 0.4;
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

/**
 * Builds a group holding the model, centered on the origin with its bottom at y = 0.
 * `styles` decides how each part is shown; parts mapped to "hidden" are skipped.
 */
export function buildModelGroup(parts: BuildPart[], styleOf: (i: number) => PartStyle | "hidden" = () => "normal"): THREE.Group {
  const inner = new THREE.Group();
  parts.forEach((p, i) => {
    const style = styleOf(i);
    if (style === "hidden") return;
    const obj = partObject(p, style);
    if (obj) {
      obj.userData.partIndex = i;
      inner.add(obj);
    }
  });
  const b = modelBounds(parts);
  const c = b.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -b.min.y, -c.z);
  const outer = new THREE.Group();
  outer.add(inner);
  return outer;
}

export function modelRadius(parts: BuildPart[]): number {
  const b = modelBounds(parts);
  return Math.max(2, b.getSize(new THREE.Vector3()).length() / 2);
}
