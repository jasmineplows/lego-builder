"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, OrbitControls } from "@react-three/drei";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { BuildPart } from "@/lib/geometry/model";
import type { Mat4 } from "@/lib/geometry/pose";
import { buildModelGroup, pulseNewOutline, modelRadius, type PartStyle } from "@/lib/render/bricks";

type Props = {
  parts: BuildPart[];
  /** One transform per part to show the posed model (from solvePoses). Omit for the straight model. */
  transforms?: Mat4[];
  /** How to show each part. Defaults to every part normal. */
  styleOf?: (i: number) => PartStyle | "hidden";
  /** Changes whenever styleOf's answers change (e.g. the step number). */
  styleKey?: string | number;
  /** Indexes of parts that should drop in with a little animation. */
  dropIn?: number[];
  /** Parts that snap onto a partner: they slide in along -vec instead of dropping, with a sideways arrow. */
  snaps?: { part: number; vec: [number, number, number] }[];
  autoRotate?: boolean;
  className?: string;
  onCanvas?: (canvas: HTMLCanvasElement) => void;
};

const RESUME_AFTER_MS = 3500;

const MAX_SIDE_ARROWS = 3;
const SLIDE_DISTANCE = 1.6;

function ArrowMeshes() {
  return (
    <>
      <mesh position={[0, 0.35, 0]} rotation={[Math.PI, 0, 0]}>
        <coneGeometry args={[0.45, 0.7, 24]} />
        <meshStandardMaterial color="#ff7a00" emissive="#ff7a00" emissiveIntensity={0.35} roughness={0.4} />
      </mesh>
      <mesh position={[0, 1.1, 0]}>
        <cylinderGeometry args={[0.17, 0.17, 0.8, 16]} />
        <meshStandardMaterial color="#ff7a00" emissive="#ff7a00" emissiveIntensity={0.35} roughness={0.4} />
      </mesh>
    </>
  );
}

type Moving = { obj: THREE.Object3D; base: THREE.Vector3; off: THREE.Vector3 };

function Model({ parts, transforms, styleOf, styleKey, dropIn, snaps }: Pick<Props, "parts" | "transforms" | "styleOf" | "styleKey" | "dropIn" | "snaps">) {
  const group = useMemo(
    () => buildModelGroup(parts, styleOf, transforms),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [parts, transforms, styleKey],
  );
  // Parts in the current step drop in from above. Animated through a ref so React state is untouched.
  const drop = useRef<{ start: number; objs: Moving[] }>({ start: 0, objs: [] });
  const arrow = useRef<THREE.Group>(null);
  const arrowBase = useRef<THREE.Vector3 | null>(null);
  const sideRefs = useRef<(THREE.Group | null)[]>([]);
  const sideArrows = useRef<{ tip: THREE.Vector3; vec: THREE.Vector3 }[]>([]);
  useEffect(() => {
    const set = new Set(dropIn ?? []);
    const snapOf = new Map((snaps ?? []).map((x) => [x.part, x.vec]));
    const objs: Moving[] = [];
    const box = new THREE.Box3(); // parts that drop from above (they get the down arrow)
    const side: { tip: THREE.Vector3; vec: THREE.Vector3 }[] = [];
    group.updateMatrixWorld(true);
    group.children[0]?.children.forEach((o) => {
      const v = snapOf.get(o.userData.partIndex);
      if (!set.has(o.userData.partIndex)) return;
      const base = o.position.clone();
      if (v) {
        const vec = new THREE.Vector3(...v);
        objs.push({ obj: o, base, off: vec.clone().multiplyScalar(-SLIDE_DISTANCE) });
        if (side.length < MAX_SIDE_ARROWS) {
          const b = new THREE.Box3().setFromObject(o);
          const half = b.getSize(new THREE.Vector3()).multiplyScalar(0.5);
          const reach = Math.abs(vec.x) * half.x + Math.abs(vec.y) * half.y + Math.abs(vec.z) * half.z;
          side.push({ tip: b.getCenter(new THREE.Vector3()).addScaledVector(vec, -(reach + 0.25)), vec });
        }
      } else {
        objs.push({ obj: o, base, off: new THREE.Vector3(0, 2.2, 0) });
        box.expandByObject(o);
      }
    });
    drop.current = { start: performance.now(), objs };
    arrowBase.current = box.isEmpty() ? null : new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y + 0.6, (box.min.z + box.max.z) / 2);
    sideArrows.current = side;
  }, [group, dropIn, snaps]);

  useFrame(({ clock }) => {
    // Pulse the outline of the new pieces so they're easy to spot.
    pulseNewOutline(clock.elapsedTime);
    const base = arrowBase.current;
    const a = arrow.current;
    if (a) {
      a.visible = !!base;
      if (base) a.position.set(base.x, base.y + 0.35 + 0.35 * Math.abs(Math.sin(clock.elapsedTime * 3)), base.z);
    }
    const down = new THREE.Vector3(0, -1, 0);
    sideRefs.current.forEach((g, k) => {
      const s = sideArrows.current[k];
      if (!g) return;
      g.visible = !!s;
      if (!s) return;
      g.quaternion.setFromUnitVectors(down, s.vec);
      g.position.copy(s.tip).addScaledVector(s.vec, -0.35 * Math.abs(Math.sin(clock.elapsedTime * 3)));
    });
    const { start, objs } = drop.current;
    if (!objs.length) return;
    const t = Math.min(1, (performance.now() - start) / 650);
    const ease = 1 - Math.pow(1 - t, 3);
    for (const { obj, base, off } of objs) obj.position.copy(base).addScaledVector(off, 1 - ease);
    if (t >= 1) drop.current = { start, objs: [] };
  });

  return (
    <>
      <primitive object={group} />
      {/* A chunky orange arrow pointing down at where the new pieces go. */}
      <group ref={arrow} visible={false}>
        <ArrowMeshes />
      </group>
      {/* Sideways arrows behind snapped pieces, pointing at the joint. */}
      {Array.from({ length: MAX_SIDE_ARROWS }, (_, k) => (
        <group key={k} ref={(g) => { sideRefs.current[k] = g; }} visible={false}>
          <ArrowMeshes />
        </group>
      ))}
    </>
  );
}

function CameraFit({ radius }: { radius: number }) {
  const get = useThree((s) => s.get);
  useEffect(() => {
    const camera = get().camera;
    const dist = radius * 2.6 + 2;
    camera.position.set(dist * 0.75, dist * 0.6, dist * 0.85);
    camera.near = 0.1;
    camera.far = dist * 20;
    camera.updateProjectionMatrix();
  }, [get, radius]);
  return null;
}

function Controls({ autoRotate, height }: { autoRotate: boolean; height: number }) {
  const ref = useRef<OrbitControlsImpl>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.autoRotate = autoRotate;
    const start = () => {
      c.autoRotate = false;
      if (timer.current) clearTimeout(timer.current);
    };
    const end = () => {
      if (!autoRotate) return;
      timer.current = setTimeout(() => (c.autoRotate = true), RESUME_AFTER_MS);
    };
    c.addEventListener("start", start);
    c.addEventListener("end", end);
    return () => {
      c.removeEventListener("start", start);
      c.removeEventListener("end", end);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [autoRotate]);
  return (
    <OrbitControls
      ref={ref}
      makeDefault
      target={[0, height / 2, 0]}
      autoRotateSpeed={2.2}
      enableDamping
      enablePan={false}
      minDistance={2}
      maxDistance={120}
    />
  );
}

export default function BrickViewer({ parts, transforms, styleOf, styleKey, dropIn, snaps, autoRotate = true, className, onCanvas }: Props) {
  const radius = useMemo(() => modelRadius(parts, transforms), [parts, transforms]);
  const height = useMemo(() => {
    const g = buildModelGroup(parts, undefined, transforms);
    return new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3()).y;
  }, [parts, transforms]);

  return (
    <div className={className} data-testid="brick-viewer">
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ fov: 35 }}
        gl={{ preserveDrawingBuffer: true, antialias: true }}
        onCreated={({ gl }) => onCanvas?.(gl.domElement)}
        style={{ touchAction: "none" }}
      >
        <color attach="background" args={["#eef6ff"]} />
        <hemisphereLight args={["#ffffff", "#b9c7d6", 1.1]} />
        <directionalLight position={[12, 20, 10]} intensity={1.6} castShadow shadow-mapSize={[2048, 2048]} />
        <directionalLight position={[-10, 8, -6]} intensity={0.5} />
        <Model parts={parts} transforms={transforms} styleOf={styleOf} styleKey={styleKey} dropIn={dropIn} snaps={snaps} />
        <ContactShadows position={[0, -0.01, 0]} scale={radius * 4} blur={2.2} opacity={0.35} far={radius * 2} />
        <CameraFit radius={radius} />
        <Controls autoRotate={autoRotate} height={height} />
      </Canvas>
    </div>
  );
}
