import { findPart, splitPartNo, type PartDef, type Rotation } from "../catalog/parts";

export type BuildPart = {
  part: string; // part number as it appears in the inventory ("3001", "98138pr0048")
  color: string; // BrickLink color name
  x: number;
  y: number;
  z: number;
  rot: Rotation;
};

export type Step = { parts: number[] }; // indexes into Build.parts

/** Bend a snapped joint pair (part indexes a, b) after building it straight. Whole degrees. */
export type Pose = { a: number; b: number; bend: number; turn: number };

export type ShortfallItem = { part: string; name: string; color: string; need: number; have: number };

export type Build = {
  id: string;
  title: string;
  description: string;
  request: string;
  size: "S" | "M" | "L";
  mode: "mine" | "dream";
  parts: BuildPart[];
  steps: Step[];
  shortfall: ShortfallItem[];
  poses?: Pose[]; // absent = built straight (older builds)
  createdAt: string;
  thumbnail?: string; // small JPEG data URL
};

export type BuildDraft = { title: string; description: string; parts: BuildPart[]; poses: Pose[] };

/** Key used to match a build part to an inventory line. Plain parts match by shape, printed by exact number. */
export function invKey(partNo: string, color: string): string {
  const { clean, printed } = splitPartNo(partNo);
  if (printed) return `${clean}|${color}`;
  const def = findPart(clean);
  return `${def?.id ?? clean}|${color}`;
}

export function partDef(bp: BuildPart): PartDef | undefined {
  return findPart(bp.part);
}

export const SIZE_RANGES: Record<Build["size"], { min: number; max: number; perStep: number }> = {
  S: { min: 12, max: 35, perStep: 2 },
  M: { min: 30, max: 90, perStep: 3 },
  L: { min: 80, max: 220, perStep: 4 },
};

export const GRID_LIMIT = 48; // x and z must be within 0..47
export const HEIGHT_LIMIT = 150; // plates
/** 3D world units: 1 stud pitch = 1, 1 plate = 0.4 (real LEGO: 8 mm and 3.2 mm). */
export const PLATE = 0.4;
