import * as THREE from "three";
import { crc32, deflateSync } from "node:zlib";
import type { Build, BuildPart } from "../geometry/model";
import { solvePoses, type Mat4 } from "../geometry/pose";
import { validateBuild } from "../geometry/validate";
import { buildModelGroup } from "./bricks";

// Small software renderer for server-side pictures (no GPU on the server): z-buffer, flat shading, dark part outlines.

export type View = "front" | "back" | "side";
const VIEW_DIR: Record<View, [number, number, number]> = { front: [0.72, 0.62, 0.9], back: [-0.72, 0.5, -0.9], side: [1, 0.15, 0] };
const LIGHT = new THREE.Vector3(0.5, 1, 0.7).normalize();
const BACKGROUND = [238, 246, 255];

/** One picture of the model (posed when `transforms` is given) as a PNG, framed to fill the image. */
export function renderPng(parts: BuildPart[], transforms: Mat4[] | undefined, view: View, size = { width: 640, height: 480 }): Buffer {
  const { width: W, height: H } = size;
  const eye = new THREE.Vector3(...VIEW_DIR[view]).normalize();
  const fwd = eye.clone().negate();
  const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd);

  // Triangles in camera space: screen x, screen y, depth (bigger = farther), plus a colour and the part index.
  const group = buildModelGroup(parts, undefined, transforms);
  group.updateMatrixWorld(true);
  const xyz: number[] = [];
  const rgb: number[] = [];
  const ids: number[] = [];
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const n = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  for (const obj of group.children[0].children) {
    const part = obj.userData.partIndex as number;
    obj.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const pos = o.geometry.getAttribute("position");
      const color = (o.material as THREE.MeshBasicMaterial).color.getHex();
      for (let t = 0; t + 2 < pos.count; t += 3) {
        for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(pos, t + k).applyMatrix4(o.matrixWorld);
        n.subVectors(v[1], v[0]).cross(e1.subVectors(v[2], v[0]));
        if (n.lengthSq() === 0) continue;
        n.normalize();
        if (n.dot(eye) < 0) n.negate();
        const shade = 0.42 + 0.58 * Math.max(0, n.dot(LIGHT));
        rgb.push(((color >> 16) & 255) * shade, ((color >> 8) & 255) * shade, (color & 255) * shade);
        ids.push(part);
        for (const p of v) xyz.push(p.dot(right), p.dot(up), p.dot(fwd));
      }
    });
  }

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < xyz.length; i += 3) {
    minX = Math.min(minX, xyz[i]);
    maxX = Math.max(maxX, xyz[i]);
    minY = Math.min(minY, xyz[i + 1]);
    maxY = Math.max(maxY, xyz[i + 1]);
  }
  const scale = 0.9 * Math.min(W / Math.max(maxX - minX, 1e-6), H / Math.max(maxY - minY, 1e-6));
  const ox = (W - (maxX - minX) * scale) / 2;
  const oy = (H - (maxY - minY) * scale) / 2;

  const depth = new Float32Array(W * H).fill(Infinity);
  const owner = new Int32Array(W * H).fill(-1);
  const pixels = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H; i++) pixels.set(BACKGROUND, i * 3);
  const sx = [0, 0, 0], sy = [0, 0, 0], sz = [0, 0, 0];
  for (let t = 0; t < ids.length; t++) {
    for (let k = 0; k < 3; k++) {
      const b = (t * 3 + k) * 3;
      sx[k] = (xyz[b] - minX) * scale + ox;
      sy[k] = (maxY - xyz[b + 1]) * scale + oy;
      sz[k] = xyz[b + 2];
    }
    const area = (sx[1] - sx[0]) * (sy[2] - sy[0]) - (sx[2] - sx[0]) * (sy[1] - sy[0]);
    if (Math.abs(area) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(sx[0], sx[1], sx[2])));
    const x1 = Math.min(W - 1, Math.ceil(Math.max(sx[0], sx[1], sx[2])));
    const y0 = Math.max(0, Math.floor(Math.min(sy[0], sy[1], sy[2])));
    const y1 = Math.min(H - 1, Math.ceil(Math.max(sy[0], sy[1], sy[2])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ((sx[1] - px) * (sy[2] - py) - (sx[2] - px) * (sy[1] - py)) / area;
      const w1 = ((sx[2] - px) * (sy[0] - py) - (sx[0] - px) * (sy[2] - py)) / area;
      const w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      const z = w0 * sz[0] + w1 * sz[1] + w2 * sz[2];
      const i = y * W + x;
      if (z >= depth[i]) continue;
      depth[i] = z;
      owner[i] = ids[t];
      pixels[i * 3] = rgb[t * 3];
      pixels[i * 3 + 1] = rgb[t * 3 + 1];
      pixels[i * 3 + 2] = rgb[t * 3 + 2];
    }
  }

  // Dark outlines where one part meets another part or the background.
  const edge = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if ((x + 1 < W && owner[i] !== owner[i + 1]) || (y + 1 < H && owner[i] !== owner[i + W])) edge[i] = 1;
  }
  for (let i = 0; i < W * H; i++) if (edge[i]) for (let c = 0; c < 3; c++) pixels[i * 3 + c] *= 0.45;

  return encodePng(pixels, W, H);
}

/** Front, back and side pictures of a build as posed. */
export function renderViews(build: Pick<Build, "parts" | "poses">): Buffer[] {
  const poses = build.poses ?? [];
  const transforms = poses.length ? solvePoses(build.parts, poses, validateBuild(build.parts, { inventory: [], mode: "dream" })).transforms : undefined;
  return (["front", "back", "side"] as const).map((view) => renderPng(build.parts, transforms, view));
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** 8-bit RGB PNG, every row with the "Up" filter. */
function encodePng(pixels: Uint8Array, W: number, H: number): Buffer {
  const stride = W * 3;
  const raw = Buffer.alloc(H * (stride + 1));
  for (let y = 0; y < H; y++) {
    raw[y * (stride + 1)] = 2;
    for (let x = 0; x < stride; x++) {
      const above = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      raw[y * (stride + 1) + 1 + x] = (pixels[y * stride + x] - above) & 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
