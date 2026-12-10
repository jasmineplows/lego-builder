"use client";

import * as THREE from "three";
import type { BuildPart } from "../geometry/model";
import type { Mat4 } from "../geometry/pose";
import { buildModelGroup, type PartStyle } from "./bricks";

// One shared offscreen renderer for still pictures: part icons, step pictures for printing, thumbnails.
let renderer: THREE.WebGLRenderer | null = null;

function getRenderer(): THREE.WebGLRenderer {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });
    renderer.setPixelRatio(1);
  }
  return renderer;
}

export function snapshot(
  parts: BuildPart[],
  opts: { width: number; height: number; styleOf?: (i: number) => PartStyle | "hidden"; frameParts?: BuildPart[]; transforms?: Mat4[]; background?: string | null; type?: "image/png" | "image/jpeg" },
): string {
  const r = getRenderer();
  r.setSize(opts.width, opts.height, false);
  const scene = new THREE.Scene();
  if (opts.background) scene.background = new THREE.Color(opts.background);
  scene.add(new THREE.HemisphereLight("#ffffff", "#b9c7d6", 1.15));
  const sun = new THREE.DirectionalLight("#ffffff", 1.5);
  sun.position.set(12, 20, 10);
  scene.add(sun);
  const fill = new THREE.DirectionalLight("#ffffff", 0.5);
  fill.position.set(-10, 8, -6);
  scene.add(fill);

  // Frame on the whole model (frameParts) so every step picture uses the same camera.
  const frame = opts.frameParts ?? parts;
  const group = buildModelGroup(frame, opts.styleOf, opts.transforms);
  scene.add(group);
  const box = new THREE.Box3().setFromObject(buildModelGroup(frame, undefined, opts.transforms));
  const size = box.getSize(new THREE.Vector3());
  // Fit the camera to the real size of the model so small things still fill the picture.
  const radius = Math.max(size.length() / 2, 0.6);
  const camera = new THREE.PerspectiveCamera(30, opts.width / opts.height, 0.05, radius * 60);
  const dist = radius * 2.25 + 0.4;
  camera.position.set(dist * 0.72, dist * 0.62, dist * 0.9);
  camera.lookAt(0, size.y / 2, 0);
  r.render(scene, camera);
  return r.domElement.toDataURL(opts.type ?? "image/png", 0.85);
}

const iconCache = new Map<string, string>();

/** A small picture of one part, used in the "you need" list for each step. */
export function partIcon(part: BuildPart, size = 160): string {
  const key = `${part.part}|${part.color}|${size}`;
  const cached = iconCache.get(key);
  if (cached) return cached;
  const single: BuildPart = { ...part, x: 0, y: 0, z: 0, rot: 0 };
  const url = snapshot([single], { width: size, height: size, background: null });
  iconCache.set(key, url);
  return url;
}

export function thumbnail(parts: BuildPart[], transforms?: Mat4[]): string {
  return snapshot(parts, { width: 360, height: 270, transforms, background: "#eef6ff", type: "image/jpeg" });
}
