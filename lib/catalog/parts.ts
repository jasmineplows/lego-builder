// Catalog of parts the builder knows the exact shape of.
//
// Grid conventions (used everywhere: validator, steps, renderer, Claude prompt):
//   x = studs to the right, z = studs toward the viewer, y = plate heights up (1 brick = 3 plates).
//   A part's position is the minimum corner of its footprint; its bottom sits at y.
//   At rotation 0 a part is `w` studs along x and `d` studs along z.
//   Slopes at rotation 0 have their high side at the back (z = 0 row) and slope down toward +z.

export type PartKind =
  | "brick"
  | "plate"
  | "tile"
  | "slope"
  | "inverted-slope"
  | "curved-slope"
  | "round-brick"
  | "round-plate"
  | "round-tile"
  | "cone"
  | "baseplate"
  | "tooth-plate"
  | "leaf-plate"
  | "ball-plate"
  | "socket-plate"
  | "clip-plate"
  | "hinge-plate"
  | "handle-plate"
  | "ball-brick"
  | "bar-plate";

export type Cell = [number, number]; // [x, z] within the footprint at rotation 0

export type PortType = "towball" | "towsocket" | "bigball" | "clip" | "bar" | "finger1" | "finger2";
export type Facing = "back" | "front" | "left" | "right" | "up";
export type Axis = "x" | "y" | "z";
/** A snap point. `at` = [x, y, z] at rotation 0: x/z in studs from the min corner (may be outside), y in plates from the bottom. */
export type Port = { type: PortType; at: [number, number, number]; facing: Facing; axis?: Axis };

export type PartDef = {
  id: string; // canonical BrickLink design id
  name: string;
  kind: PartKind;
  w: number;
  d: number;
  h: number; // height in plates
  cells?: Cell[]; // occupied footprint cells; default = full w×d rectangle
  topStuds: "all" | "none" | Cell[];
  bottom: "all" | "none" | Cell[]; // cells that accept a stud from below
  aliases?: string[];
  note?: string; // extra text for the Claude prompt (which side a joint feature sticks out)
  ports?: Port[]; // snap points (joints)
  features?: [number, number, number][]; // joint space voxels: rot-0 cell x, cell z, dy (plates from the part's y)
};

const rect = (w: number, d: number): Cell[] => {
  const out: Cell[] = [];
  for (let x = 0; x < w; x++) for (let z = 0; z < d; z++) out.push([x, z]);
  return out;
};
const row = (w: number, z: number): Cell[] => Array.from({ length: w }, (_, x) => [x, z] as Cell);

const brick = (id: string, w: number, d: number, aliases: string[] = []): PartDef => ({
  id, name: `Brick ${Math.min(w, d)} x ${Math.max(w, d)}`, kind: "brick", w, d, h: 3, topStuds: "all", bottom: "all", aliases,
});
const plate = (id: string, w: number, d: number, aliases: string[] = []): PartDef => ({
  id, name: `Plate ${Math.min(w, d)} x ${Math.max(w, d)}`, kind: "plate", w, d, h: 1, topStuds: "all", bottom: "all", aliases,
});
const tile = (id: string, w: number, d: number, aliases: string[] = []): PartDef => ({
  id, name: `Tile ${Math.min(w, d)} x ${Math.max(w, d)}`, kind: "tile", w, d, h: 1, topStuds: "none", bottom: "all", aliases,
});
// Regular slope: w wide (x), d deep (z); studs on the back row only.
const slope = (id: string, name: string, w: number, d: number, aliases: string[] = []): PartDef => ({
  id, name, kind: "slope", w, d, h: 3, topStuds: row(w, 0), bottom: "all", aliases,
});

const KEEP = "keep that side free of other parts; rot turns it with the part";
const BACK = "back (z=0 side, toward -z)";
const jp = (
  id: string, name: string, kind: PartKind, w: number, d: number, h: number,
  topStuds: PartDef["topStuds"], note: string, aliases: string[] = [],
): PartDef => ({ id, name, kind, w, d, h, topStuds, bottom: "all", aliases, note: `${note} at rot 0; ${KEEP}` });

const L_CELLS: Cell[] = [[0, 0], [1, 0], [0, 1]];

export const PARTS: PartDef[] = [
  // Bricks
  brick("3005", 1, 1), brick("3004", 2, 1), brick("3622", 3, 1), brick("3010", 4, 1),
  brick("3009", 6, 1), brick("3008", 8, 1), brick("3003", 2, 2), brick("3002", 3, 2),
  brick("3001", 4, 2), brick("2456", 6, 2, ["44237"]), brick("3007", 8, 2), brick("3006", 10, 2),
  brick("2465", 16, 1), brick("6112", 12, 1),
  { id: "2357", name: "Brick 2 x 2 Corner", kind: "brick", w: 2, d: 2, h: 3, cells: L_CELLS, topStuds: L_CELLS, bottom: L_CELLS },
  { id: "3245", name: "Brick 1 x 2 x 2", kind: "brick", w: 2, d: 1, h: 6, topStuds: "all", bottom: "all" },
  { id: "98283", name: "Brick 1 x 2 with Masonry Profile", kind: "brick", w: 2, d: 1, h: 3, topStuds: "all", bottom: "all" },
  { id: "2454", name: "Brick 1 x 2 x 5", kind: "brick", w: 2, d: 1, h: 15, topStuds: "all", bottom: "all" },
  { id: "37352", name: "Brick, Modified 1 x 2 with Curved Top", kind: "curved-slope", w: 2, d: 1, h: 3, topStuds: "none", bottom: "all" },

  // Plates
  plate("3024", 1, 1), plate("3023", 2, 1), plate("3623", 3, 1), plate("3710", 4, 1),
  plate("3666", 6, 1), plate("3460", 8, 1), plate("4477", 10, 1), plate("60479", 12, 1),
  plate("3022", 2, 2), plate("3021", 3, 2), plate("3020", 4, 2), plate("3795", 6, 2),
  plate("3034", 8, 2), plate("3832", 10, 2), plate("2445", 12, 2), plate("3031", 4, 4),
  plate("3032", 6, 4), plate("3035", 8, 4), plate("3030", 10, 4), plate("3029", 12, 4),
  plate("3958", 6, 6), plate("3036", 8, 6), plate("3033", 10, 6), plate("41539", 8, 8),
  { id: "2420", name: "Plate 2 x 2 Corner", kind: "plate", w: 2, d: 2, h: 1, cells: L_CELLS, topStuds: L_CELLS, bottom: L_CELLS },
  { id: "35480", name: "Plate, Modified 1 x 2 Rounded with 2 Open Studs", kind: "plate", w: 2, d: 1, h: 1, topStuds: "all", bottom: "all" },
  { id: "77850", name: "Plate, Modified 1 x 3 Rounded with 3 Open Studs", kind: "plate", w: 3, d: 1, h: 1, topStuds: "all", bottom: "all" },
  { id: "33909", name: "Plate, Modified 2 x 2 with 2 Studs on One Edge", kind: "plate", w: 2, d: 2, h: 1, topStuds: row(2, 1), bottom: "all" },

  // Baseplates (drawn thin, but take one plate of grid height)
  { id: "3811", name: "Baseplate 32 x 32", kind: "baseplate", w: 32, d: 32, h: 1, topStuds: "all", bottom: "none" },
  { id: "3867", name: "Baseplate 16 x 16", kind: "baseplate", w: 16, d: 16, h: 1, topStuds: "all", bottom: "none" },
  { id: "3857", name: "Baseplate 16 x 32", kind: "baseplate", w: 32, d: 16, h: 1, topStuds: "all", bottom: "none" },

  // Tiles
  tile("3070b", 1, 1, ["3070"]), tile("3069b", 2, 1, ["3069"]), tile("63864", 3, 1),
  tile("2431", 4, 1), tile("6636", 6, 1), tile("4162", 8, 1),
  tile("3068b", 2, 2, ["3068"]), tile("26603", 3, 2), tile("87079", 4, 2),
  tile("1751", 3, 3), tile("6881", 4, 4),
  { ...tile("99563", 2, 1), name: "Tile, Modified 1 x 2 Ingot" },
  { ...tile("1126", 2, 1), name: "Tile, Round 1 x 2 with Rounded Ends" },
  { ...tile("25269", 1, 1), name: "Tile, Round 1 x 1 Quarter" },
  { id: "14719", name: "Tile 2 x 2 Corner", kind: "tile", w: 2, d: 2, h: 1, cells: L_CELLS, topStuds: "none", bottom: L_CELLS },
  { id: "22385", name: "Tile, Modified 2 x 3 Pentagonal", kind: "tile", w: 2, d: 3, h: 1, topStuds: "none", bottom: [[0, 1], [1, 1], [0, 2], [1, 2]] },

  // Slopes
  slope("3040", "Slope 45 2 x 1", 1, 2, ["3040b"]),
  slope("3039", "Slope 45 2 x 2", 2, 2),
  slope("3038", "Slope 45 2 x 3", 3, 2),
  slope("3037", "Slope 45 2 x 4", 4, 2),
  slope("3298", "Slope 33 3 x 2", 2, 3),
  slope("4286", "Slope 33 3 x 1", 1, 3),
  slope("60477", "Slope 18 4 x 1", 1, 4),
  { id: "85984", name: "Slope 30 1 x 2 x 2/3", kind: "curved-slope", w: 2, d: 1, h: 2, topStuds: "none", bottom: "all" },
  { id: "22388", name: "Slope 50 1 x 1 x 2/3 Quadruple", kind: "curved-slope", w: 1, d: 1, h: 2, topStuds: "none", bottom: "all" },
  { id: "50950", name: "Slope, Curved 3 x 1", kind: "curved-slope", w: 1, d: 3, h: 3, topStuds: "none", bottom: "all" },
  { id: "24309", name: "Slope, Curved 3 x 2", kind: "curved-slope", w: 2, d: 3, h: 3, topStuds: "none", bottom: "all" },
  { id: "11153", name: "Slope, Curved 4 x 1", kind: "curved-slope", w: 1, d: 4, h: 3, topStuds: "none", bottom: "all" },
  { ...slope("60481", "Slope 65 2 x 1 x 2", 1, 2), h: 6 },
  { id: "3665", name: "Slope, Inverted 45 2 x 1", kind: "inverted-slope", w: 1, d: 2, h: 3, topStuds: "all", bottom: row(1, 0) },
  { id: "3660", name: "Slope, Inverted 45 2 x 2", kind: "inverted-slope", w: 2, d: 2, h: 3, topStuds: "all", bottom: row(2, 0) },
  { id: "54200", name: "Slope 30 1 x 1 x 2/3 (Cheese)", kind: "curved-slope", w: 1, d: 1, h: 2, topStuds: "none", bottom: "all", aliases: ["50746"] },
  { id: "11477", name: "Slope, Curved 2 x 1 x 2/3", kind: "curved-slope", w: 1, d: 2, h: 2, topStuds: "none", bottom: "all" },
  { id: "15068", name: "Slope, Curved 2 x 2 x 2/3", kind: "curved-slope", w: 2, d: 2, h: 2, topStuds: "none", bottom: "all" },
  { id: "93273", name: "Slope, Curved 4 x 1 x 2/3 Double", kind: "curved-slope", w: 4, d: 1, h: 2, topStuds: "none", bottom: "all" },

  // Round
  { id: "3062b", name: "Brick, Round 1 x 1", kind: "round-brick", w: 1, d: 1, h: 3, topStuds: "all", bottom: "all", aliases: ["3062", "3062a"] },
  { id: "3941", name: "Brick, Round 2 x 2", kind: "round-brick", w: 2, d: 2, h: 3, topStuds: "all", bottom: "all", aliases: ["6116", "92947"] },
  { id: "4073", name: "Plate, Round 1 x 1", kind: "round-plate", w: 1, d: 1, h: 1, topStuds: "all", bottom: "all", aliases: ["6141"] },
  { id: "4032", name: "Plate, Round 2 x 2", kind: "round-plate", w: 2, d: 2, h: 1, topStuds: "all", bottom: "all", aliases: ["4032a", "4032b"] },
  { id: "24866", name: "Plate, Round 1 x 1 with Flower Edge (5 Petals)", kind: "round-plate", w: 1, d: 1, h: 1, topStuds: "all", bottom: "all" },
  { id: "85861", name: "Plate, Round 1 x 1 with Open Stud", kind: "round-plate", w: 1, d: 1, h: 1, topStuds: "all", bottom: "all" },
  { id: "98138", name: "Tile, Round 1 x 1", kind: "round-tile", w: 1, d: 1, h: 1, topStuds: "none", bottom: "all" },
  { id: "14769", name: "Tile, Round 2 x 2", kind: "round-tile", w: 2, d: 2, h: 1, topStuds: "none", bottom: "all" },
  { id: "4589", name: "Cone 1 x 1", kind: "cone", w: 1, d: 1, h: 3, topStuds: "all", bottom: "all", aliases: ["4589b", "59900"] },

  // Plates with teeth: good for dragons and monsters. The tooth sticks out past the footprint.
  { id: "15070", name: "Plate, Modified 1 x 1 with Tooth Vertical", kind: "tooth-plate", w: 1, d: 1, h: 1, topStuds: "all", bottom: "all" },
  { id: "49668", name: "Plate, Modified 1 x 1 with Tooth Horizontal", kind: "tooth-plate", w: 1, d: 1, h: 1, topStuds: "all", bottom: "all" },
  // Plant plates: the leaf sticks out past the footprint, like a tooth.
  { id: "5151", name: "Plant Plate, Round 1 x 2 with Curved, Upright Leaf", kind: "leaf-plate", w: 2, d: 1, h: 1, topStuds: "all", bottom: "all" },
  { id: "3565", name: "Plant Plate, Round 1 x 2 with Rounded Leaf", kind: "leaf-plate", w: 2, d: 1, h: 1, topStuds: "all", bottom: "all" },
  { id: "32607", name: "Plant, Plate 1 x 1 Round with 3 Leaves", kind: "leaf-plate", w: 1, d: 1, h: 1, topStuds: "all", bottom: "all" },

  // Articulated joint pieces. The joint feature sticks out past the footprint (see docs/articulated-parts.md).
  jp("14417", "Plate, Modified 1 x 2 with Ball on Back Side", "ball-plate", 2, 1, 1, "all", `ball sticks out of the ${BACK}, about 1 stud, centered`),
  jp("14418", "Plate, Modified 1 x 2 with Socket on Right End", "socket-plate", 2, 1, 1, "none", "ball socket sticks out of the right end (right, +x), about 0.75 stud"),
  jp("14704", "Plate, Modified 1 x 2 with Socket on Back Side", "socket-plate", 2, 1, 1, "all", `ball socket sticks out of the ${BACK}, about 0.75 stud`),
  jp("22890", "Plate, Modified 1 x 2 with Ball on Right End", "ball-plate", 2, 1, 1, "all", "ball sticks out of the right end (right, +x), about 1 stud"),
  jp("14419", "Plate, Modified 1 x 2 with Socket (Right) and Ball (Left)", "socket-plate", 2, 1, 1, "none", "ball sticks out of the left end (left, -x) and a socket out of the right end (right, +x), about 1 stud each"),
  jp("60470b", "Plate, Modified 1 x 2 with 2 Clips", "clip-plate", 2, 1, 1, "all", `two clips, one at each end, stick out of the ${BACK}, about 1.2 studs`),
  jp("11476", "Plate, Modified 1 x 2 with Clip on Side", "clip-plate", 2, 1, 1, "all", `clip sticks out of the ${BACK}, about 1.2 studs`),
  jp("63868", "Plate, Modified 1 x 2 with Clip on End", "clip-plate", 2, 1, 1, "all", "clip sticks out of the right end (right, +x), about 1.2 studs"),
  jp("61252", "Plate, Modified 1 x 1 with Horizontal Clip", "clip-plate", 1, 1, 1, "all", `clip sticks out of the ${BACK}, about 1.2 studs`),
  jp("60897", "Plate, Modified 1 x 1 with Vertical Clip", "clip-plate", 1, 1, 1, "all", `clip sticks out of the ${BACK}, about 1.2 studs`),
  jp("44567b", "Hinge Plate 1 x 2 with 1 Finger on Side", "hinge-plate", 2, 1, 1, "all", `hinge finger sticks out of the ${BACK}, about 1.3 studs`),
  jp("50340", "Hinge Plate 1 x 2 with 2 Fingers on Side", "hinge-plate", 2, 1, 1, "all", `two hinge fingers stick out of the ${BACK}, about 1.3 studs`),
  jp("57909b", "Brick, Modified 2 x 2 with Ball Joint", "ball-brick", 2, 2, 3, "all", "ball on a neck sticks out of the right side (right, +x), about 1.6 studs, at mid height", ["57909", "57909a"]),
  jp("48336", "Plate, Modified 1 x 2 with Side Handle (Closed Ends)", "handle-plate", 2, 1, 1, "all", `handle sticks out of the ${BACK}, about 0.8 stud`),
  jp("2540", "Plate, Modified 1 x 2 with Side Handle (Free Ends)", "handle-plate", 2, 1, 1, "all", `handle sticks out of the ${BACK}, about 0.8 stud`),
  jp("60478", "Plate, Modified 1 x 2 with Handle on End", "handle-plate", 2, 1, 1, "all", "handle sticks out of the right end (right, +x), about 0.8 stud"),
  { id: "65578", name: "Bar, Angled, with 1 x 1 Round Plate on End", kind: "bar-plate", w: 1, d: 1, h: 3, topStuds: "all", bottom: "none", note: "thin bar hangs down inside its column" },
  // Joint pieces with the feature on top: the clip/finger rises about 2 plates above the top surface.
  jp("44861", "Plate, Modified 1 x 2 with Clip on Top", "clip-plate", 2, 1, 1, [[0, 0]], "clip rises above cell (1,0), no stud there"),
  jp("79987", "Plate, Modified 1 x 3 with 2 Clips on Top", "clip-plate", 3, 1, 1, [[1, 0]], "clips rise above cells (0,0) and (2,0), no studs there"),
  jp("30383", "Hinge Plate 1 x 2 with Finger on Top", "hinge-plate", 2, 1, 1, [[0, 0]], "finger rises above cell (1,0), no stud there"),
];

// Snap points and joint space (docs/articulated-parts.md, "Snapping (PR 2)").
const BACKX = (type: PortType, x: number, y: number, axis: Axis = "x"): Port => ({ type, at: [x, y, -0.5], facing: "back", axis });
const PORTS: Record<string, Port[]> = {
  "14417": [{ type: "towball", at: [1, 0.5, -0.5], facing: "back" }],
  "22890": [{ type: "towball", at: [2.5, 0.5, 0.5], facing: "right" }],
  "14419": [{ type: "towball", at: [-0.5, 0.5, 0.5], facing: "left" }, { type: "towsocket", at: [2.5, 0.5, 0.5], facing: "right" }],
  "14418": [{ type: "towsocket", at: [2.5, 0.5, 0.5], facing: "right" }],
  "14704": [{ type: "towsocket", at: [1, 0.5, -0.5], facing: "back" }],
  "57909b": [{ type: "bigball", at: [3, 1.75, 1], facing: "right" }],
  "60470b": [BACKX("clip", 0.5, 1), BACKX("clip", 1.5, 1)],
  "11476": [BACKX("clip", 1, 1)],
  "63868": [{ type: "clip", at: [2.5, 1, 0.5], facing: "right", axis: "z" }],
  "61252": [BACKX("clip", 0.5, 1)],
  "60897": [BACKX("clip", 0.5, 0.5, "y")],
  "44861": [{ type: "clip", at: [1.5, 1.75, 0.5], facing: "up", axis: "z" }],
  "79987": [{ type: "clip", at: [0.5, 1.75, 0.5], facing: "up", axis: "z" }, { type: "clip", at: [2.5, 1.75, 0.5], facing: "up", axis: "z" }],
  "48336": [BACKX("bar", 0.5, 0.75), BACKX("bar", 1, 0.75), BACKX("bar", 1.5, 0.75)],
  "2540": [BACKX("bar", 1, 0.75)],
  "60478": [{ type: "bar", at: [2.5, 0.75, 0.5], facing: "right", axis: "z" }],
  "44567b": [BACKX("finger1", 1, 0.75)],
  "50340": [BACKX("finger2", 1, 0.75)],
};
const feat = (cells: Cell[], dys: number[]): [number, number, number][] => cells.flatMap(([x, z]) => dys.map((dy) => [x, z, dy] as [number, number, number]));
const SIDE2: Cell[] = [[0, -1], [1, -1]];
const FEATURES: Record<string, [number, number, number][]> = {
  "14417": feat(SIDE2, [-1, 0, 1]), "14704": feat(SIDE2, [-1, 0, 1]),
  "22890": feat([[2, 0]], [-1, 0, 1]), "14418": feat([[2, 0]], [-1, 0, 1]),
  "14419": feat([[-1, 0], [2, 0]], [-1, 0, 1]),
  "60470b": feat(SIDE2, [-1, 0, 1]), "11476": feat(SIDE2, [-1, 0, 1]),
  "61252": feat([[0, -1]], [-1, 0, 1]),
  "60897": feat([[0, -1]], [0]),
  "63868": feat([[2, 0]], [-1, 0, 1]),
  "44861": feat([[1, 0]], [1, 2]),
  "79987": feat([[0, 0], [2, 0]], [1, 2]),
  "30383": feat([[1, 0]], [1, 2]),
  "48336": feat(SIDE2, [0, 1]), "2540": feat(SIDE2, [0, 1]), "44567b": feat(SIDE2, [0, 1]), "50340": feat(SIDE2, [0, 1]),
  "60478": feat([[2, 0]], [0, 1]),
  "57909b": feat([[2, 0], [2, 1], [3, 0], [3, 1]], [0, 1, 2, 3]),
  "65578": feat([[-1, 0]], [0]),
};
for (const p of PARTS) {
  if (PORTS[p.id]) p.ports = PORTS[p.id];
  if (FEATURES[p.id]) p.features = FEATURES[p.id];
}

const BY_ID = new Map<string, PartDef>();
for (const p of PARTS) {
  BY_ID.set(p.id.toLowerCase(), p);
  for (const a of p.aliases ?? []) BY_ID.set(a.toLowerCase(), p);
}

/** Split a raw part number like "'3069bpr0123" into its base design and print/pattern suffix. */
export function splitPartNo(raw: string): { clean: string; base: string; printed: boolean } {
  const clean = raw.trim().replace(/^['‘’"]+/, "").replace(/["]+$/, "").toLowerCase();
  const m = clean.match(/^(\d+[a-z]?)((?:pr|pat|ps|px|pb|p)\d.*)?$/);
  if (!m) return { clean, base: clean, printed: false };
  return { clean, base: m[1], printed: !!m[2] };
}

export function findPart(partNo: string): PartDef | undefined {
  const { clean, base } = splitPartNo(partNo);
  return BY_ID.get(clean) ?? BY_ID.get(base) ?? BY_ID.get(base.replace(/[a-z]$/, ""));
}

// ---------- Geometry helpers in world space ----------

export type Rotation = 0 | 90 | 180 | 270;

function rotateCell([cx, cz]: Cell, w: number, d: number, rot: Rotation): Cell {
  switch (rot) {
    case 0:
      return [cx, cz];
    case 90: // quarter turn clockwise seen from above: back row becomes the right column
      return [d - 1 - cz, cx];
    case 180:
      return [w - 1 - cx, d - 1 - cz];
    case 270:
      return [cz, w - 1 - cx];
  }
}

export function footprintSize(p: PartDef, rot: Rotation): { sx: number; sz: number } {
  return rot === 90 || rot === 270 ? { sx: p.d, sz: p.w } : { sx: p.w, sz: p.d };
}

function cellsOf(p: PartDef, which: "all" | "none" | Cell[] | undefined, full: Cell[]): Cell[] {
  if (which === "none") return [];
  if (which === "all" || which === undefined) return full;
  return which;
}

export type Placement = { x: number; y: number; z: number; rot: Rotation };

export function worldCells(p: PartDef, pl: Placement): Cell[] {
  const full = p.cells ?? rect(p.w, p.d);
  return full.map((c) => {
    const [rx, rz] = rotateCell(c, p.w, p.d, pl.rot);
    return [pl.x + rx, pl.z + rz] as Cell;
  });
}

export function worldTopStuds(p: PartDef, pl: Placement): Cell[] {
  const full = p.cells ?? rect(p.w, p.d);
  return cellsOf(p, p.topStuds, full).map((c) => {
    const [rx, rz] = rotateCell(c, p.w, p.d, pl.rot);
    return [pl.x + rx, pl.z + rz] as Cell;
  });
}

export function worldBottom(p: PartDef, pl: Placement): Cell[] {
  const full = p.cells ?? rect(p.w, p.d);
  return cellsOf(p, p.bottom, full).map((c) => {
    const [rx, rz] = rotateCell(c, p.w, p.d, pl.rot);
    return [pl.x + rx, pl.z + rz] as Cell;
  });
}

const FACE_ROT: Record<Facing, Facing[]> = {
  // facing after rot 0, 90, 180, 270 (back = -z turns into right = +x at rot 90)
  back: ["back", "right", "front", "left"],
  right: ["right", "front", "left", "back"],
  front: ["front", "left", "back", "right"],
  left: ["left", "back", "right", "front"],
  up: ["up", "up", "up", "up"],
};

export type WorldPort = Port & { world: [number, number, number] };

/** Ports in world space: centre (x, y, z) in studs/plates, rotated facing and axis. */
export function worldPorts(p: PartDef, pl: Placement): WorldPort[] {
  const ri = pl.rot / 90;
  return (p.ports ?? []).map((port) => {
    const [px, py, pz] = port.at;
    const [rx, rz] =
      pl.rot === 0 ? [px, pz] : pl.rot === 90 ? [p.d - pz, px] : pl.rot === 180 ? [p.w - px, p.d - pz] : [pz, p.w - px];
    const axis = port.axis === "x" && ri % 2 === 1 ? "z" : port.axis === "z" && ri % 2 === 1 ? "x" : port.axis;
    return { ...port, facing: FACE_ROT[port.facing][ri], axis, at: port.at, world: [pl.x + rx, pl.y + py, pl.z + rz] };
  });
}

/** Joint space voxels in world space: [x, y, z] of each 1 stud x 1 plate x 1 stud voxel. */
export function worldFeatureCells(p: PartDef, pl: Placement): [number, number, number][] {
  return (p.features ?? []).map(([cx, cz, dy]) => {
    const [rx, rz] = rotateCell([cx, cz], p.w, p.d, pl.rot);
    return [pl.x + rx, pl.y + dy, pl.z + rz] as [number, number, number];
  });
}

const PORT_NAME: Record<PortType, string> = {
  towball: "ball", towsocket: "socket", bigball: "big ball", clip: "clip", bar: "handle bar", finger1: "1-finger hinge", finger2: "2-finger hinge",
};
const fmt = (n: number) => String(Math.round(n * 100) / 100);

/** A joint part has snap points or joint space. Tooth plates are not joints. */
export const isJointPart = (p: PartDef): boolean => !!(p.ports || p.features);

const shortName = (n: string, joint: boolean) =>
  (joint ? n.replace(/^(Plate|Brick), Modified [\d x]+ with /, "$1 w/ ") : n)
    .replace(/ x /g, "x").replace(", Modified", " mod").replace(/ with /g, " w/ ");
const cellList = (cs: Cell[]) => cs.map(([x, z]) => `(${x},${z})`).join(",");

/**
 * Compact one-line description of each part for the Claude prompt:
 * `id: name WxDxH` (studs along x, along z, height in plates at rot 0), then notes only when not the default
 * (default = studs on every top cell, every bottom cell accepts studs).
 * `scope`: "all" (default), "plain" (non-joint parts only) or "joint" (joint parts only).
 */
export function catalogForPrompt(ids?: Set<string>, scope: "all" | "plain" | "joint" = "all"): string {
  return PARTS.filter((p) => (!ids || ids.has(p.id)) && (scope === "all" || isJointPart(p) === (scope === "joint")))
    .map((p) => {
      const joint = isJointPart(p);
      const top =
        p.topStuds === "all" ? "" : p.topStuds === "none" ? " top:smooth"
        : joint ? ` studs only ${cellList(p.topStuds)}` : " top:back row";
      const bottom = p.bottom === "all" ? "" : p.bottom === "none" ? " bottom:none" : " bottom:back row";
      const shape = p.cells ? ` L:${cellList(p.cells)}` : "";
      const tooth = p.kind === "tooth-plate" ? " tooth sticks out" : p.kind === "leaf-plate" ? " leaf sticks out" : "";
      const ports = p.ports?.length
        ? ` ${p.ports.map((q) => `${PORT_NAME[q.type]}@(${q.at.map(fmt).join(",")})${q.facing}`).join("; ")}`
        : p.note ? ` ${p.note.replace(/ at rot 0; keep that side free.*$/, "")}` : "";
      return `${p.id}: ${shortName(p.name, joint)} ${p.w}x${p.d}x${p.h}${top}${bottom}${shape}${tooth}${ports}`;
    })
    .join("\n");
}
