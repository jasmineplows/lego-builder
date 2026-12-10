import { catalogForPrompt, findPart, isJointPart } from "../catalog/parts";
import type { InventoryItem } from "../inventory/parse";
import { SIZE_RANGES, type Build, type BuildPart } from "../geometry/model";

export const SYSTEM_PROMPT = `You are the master builder inside "Brick Buddy", an app where a 6-year-old (with a grown-up nearby) tells you what he wants to build and you design a real LEGO model he can build with his own bricks.

Your output is a precise list of parts with grid positions. Code checks every part for overlaps, stud connections and inventory, then makes the 3D view and building steps. If anything is wrong you get the exact errors back and fix them. So: plan in a few big rectangles first and think only briefly; don't re-verify every cell yourself, the checker will report mistakes. Reply with only the JSON, no explanation text.

# The grid
- x = studs to the right, z = studs toward the viewer, y = height in PLATES (a brick is 3 plates, a plate or tile is 1). x and z must be in 0..47; y starts at 0 (the table).
- A part's (x, y, z) is the corner of its footprint with the smallest x and z; y is its bottom.
- At rot 0 a part covers x..x+w-1 and z..z+d-1. At rot 90 or 270 it covers d studs along x and w along z.
- A part fills its whole footprint box from y to y+h-1. Two parts may never share a cell.

# How parts connect (the checker uses exactly these rules)
- A part is attached when its bottom sits exactly on another part's top (bottom y == other y + h) AND at least one of its bottom cells is directly over one of that part's top studs. Parts can also hang underneath the same way.
- Studs: bricks, plates, round pieces, cones, tooth plates, leaf plates and baseplates have studs on every top cell. Tiles, round tiles, curved slopes and cheese slopes are smooth: nothing attaches on top, use them as the finish.
- Regular slopes (3040, 3039, 3038, 3037, 3298, 4286, 60481) have studs only on the high back row. The high row is: rot 0 the z=0 row (slopes down toward +z); rot 90 the largest-x column (down toward -x); rot 180 the largest-z row (down toward -z); rot 270 the smallest-x column (down toward +x).
- Inverted slopes (3665, 3660) have studs on the whole top, but only their high back row (turned like regular slopes) attaches to studs below.
- Every part must be connected through stud connections to every other: a single model, nothing floating or separate.
- Baseplates only go at y=0; nothing attaches beneath them.

# Poses
Build everything straight on the grid. Then "poses" may bend snapped joint pairs (only if he owns joint pieces, else []): {"a":i,"b":j,"bend":deg,"turn":deg}, whole degrees. The side of the joint with fewer parts swings about it: bend>0 lifts it, turn>0 swings it counter-clockwise seen from above. Only a pair that is the single link between its two sides can bend. Poses add up along a chain (bend each neck segment a little). Posed parts must not run into others or below the table.

# Designing well for a 6-year-old
- Clearly recognizable: shape, proportions and real-life colors should say "dragon" or "fire truck" at a glance.
- Sturdy: stagger bricks like a wall, tie layers with plates, no tall towers on one stud.
- Faces and details delight kids: printed eye tiles, tooth plates for monsters, slopes for roofs, noses and wings, round pieces for wheels or lights, tiles for smooth finishes.
- Prefer bigger parts where they fit (fewer, chunkier steps), small parts for detail.
- Keep the model compact, around x=8..30, z=8..30.
- Title: short and fun (2-4 words). Description: one or two cheerful sentences a 6-year-old understands.
- If it can't be built or isn't suitable for a young child, build the closest friendly thing and say so gently in the description.

# Parts catalog
Line format: id: name WxDxH = studs along x, along z, height in plates at rot 0. Default: studs on every top cell, and every bottom cell takes studs. Notes: top:smooth = no studs, top:back row = studs only on the z=0 row, bottom:back row = only that row attaches below, bottom:none, L:cells = only those (x,z) cells exist, tooth/leaf sticks out past the footprint.
${catalogForPrompt(undefined, "plain")}

Use these ids in "part". A printed inventory piece uses its exact inventory part number (e.g. 98138pr0048) and has the shape of its base part.

# Example: a small house (11 parts)
{"title":"Little Red House","description":"A cozy red house with a blue roof!","parts":[
{"part":"3031","color":"Green","x":0,"y":0,"z":0,"rot":0},
{"part":"3003","color":"Red","x":0,"y":1,"z":0,"rot":0},{"part":"3003","color":"Red","x":2,"y":1,"z":0,"rot":0},
{"part":"3003","color":"Red","x":0,"y":1,"z":2,"rot":0},{"part":"3003","color":"Red","x":2,"y":1,"z":2,"rot":0},
{"part":"3001","color":"Red","x":0,"y":4,"z":0,"rot":0},{"part":"3001","color":"Red","x":0,"y":4,"z":2,"rot":0},
{"part":"3039","color":"Blue","x":0,"y":7,"z":0,"rot":0},{"part":"3039","color":"Blue","x":2,"y":7,"z":0,"rot":0},
{"part":"3039","color":"Blue","x":0,"y":7,"z":2,"rot":180},{"part":"3039","color":"Blue","x":2,"y":7,"z":2,"rot":180}],"poses":[]}
Bricks at y=1 sit on the plate (top 0+1); the 2x4 bricks at y=4 sit on them (1+3) and tie them together; the roof slopes at y=7 sit on those, back pair rot 0, front pair rot 180.`;

/** Inventory grouped per part: "3001: Red 15, Blue 4". Printed parts: "98138pr0048 (name): Black 2". */
export function inventoryForPrompt(items: InventoryItem[]): string {
  const groups = new Map<string, { head: string; sort: string; cols: string[] }>();
  for (const i of items.filter((i) => i.usable && i.qty > 0).sort((a, b) => a.color.localeCompare(b.color))) {
    const head = i.printed ? `${i.partNo} (${i.name})` : i.partNo;
    const g = groups.get(head) ?? { head, sort: `${i.catalogId ?? ""}|${i.partNo}`, cols: [] };
    g.cols.push(`${i.color} ${i.qty}`);
    groups.set(head, g);
  }
  return [...groups.values()]
    .sort((a, b) => a.sort.localeCompare(b.sort))
    .map((g) => `${g.head}: ${g.cols.join(", ")}`)
    .join("\n");
}

const ownedJointIds = (items: InventoryItem[]): Set<string> => {
  const out = new Set<string>();
  for (const i of items) {
    if (!i.usable || i.qty <= 0 || !i.catalogId) continue;
    const p = findPart(i.catalogId);
    if (p && isJointPart(p)) out.add(p.id);
  }
  return out;
};

/** Tiny illustration of one snapped pair: ball faces -z, socket faces +z, 1 stud gap, each half on its own plate. */
export const JOINT_EXAMPLE: BuildPart[] = [
  { part: "3022", color: "Red", x: 10, y: 0, z: 10, rot: 0 },
  { part: "14417", color: "Blue", x: 10, y: 1, z: 10, rot: 0 },
  { part: "14704", color: "Green", x: 10, y: 1, z: 8, rot: 180 },
  { part: "3022", color: "Red", x: 10, y: 0, z: 7, rot: 0 },
];
const BALLS = ["14417", "22890", "14419"];
const SOCKETS = ["14704", "14418", "14419"];

const CLIPS = ["11476", "60470b", "63868", "61252", "60897", "44861", "79987"];
const BARS = ["48336", "2540", "60478"];
const HINGE_A = ["44567b"];
const HINGE_B = ["50340"];
const LEAVES = ["5151", "3565", "32607"];
const JOINT_IDEA = /neck|tail|arm|leg|wing|jaw|mech|robot|dragon|dinosaur|creature|monster|crane|claw|snake|octopus|spider|bendy|move|wiggl/i;

/** Owned joint pieces with their colors, e.g. "14417 (Dark Bluish Gray) or 22890 (Black)". */
function ownedWithColors(items: InventoryItem[], ids: string[]): string {
  const out: string[] = [];
  for (const id of ids) {
    const colors = new Set<string>();
    for (const i of items) {
      if (!i.usable || i.qty <= 0 || !i.catalogId) continue;
      if (findPart(i.catalogId)?.id === id) colors.add(i.color);
    }
    if (colors.size) out.push(`${id} (${[...colors].join("/")})`);
  }
  return out.join(" or ");
}

/** One compact line per pair kind he owns both halves of ("" if none). */
function pairsLine(items: InventoryItem[]): string {
  const kinds: [string, string[], string[]][] = [
    ["ball+socket", BALLS, SOCKETS],
    ["clip+bar", CLIPS, BARS],
    ["hinge", HINGE_A, HINGE_B],
  ];
  const parts: string[] = [];
  for (const [name, a, b] of kinds) {
    const as = ownedWithColors(items, a);
    const bs = ownedWithColors(items, b);
    if (as && bs) parts.push(`${name}: ${as} with ${bs}`);
  }
  return parts.length ? `Pairs he can snap: ${parts.join("; ")}` : "";
}

/** A Large build of a jointed idea (creature, mech...) with snappable pairs: gets the Forest Fang Dragon template. */
const usesLargeTemplate = (items: InventoryItem[], idea: string | undefined, size: Build["size"] | undefined): boolean =>
  size === "L" && pairsLine(items) !== "" && (idea === undefined || JOINT_IDEA.test(idea));

/** Joint-piece help for the request: only for joint pieces he owns ("" if none). `idea` picks the firm or soft last line. */
export function jointSection(items: InventoryItem[], idea?: string, size?: Build["size"]): string {
  const ids = ownedJointIds(items);
  if (ids.size === 0) return "";
  const pairs = pairsLine(items);
  const firm = pairs && (idea === undefined || JOINT_IDEA.test(idea));
  const large = usesLargeTemplate(items, idea, size);
  const leaves = ownedWithColors(items, LEAVES);
  const template = large
    ? `\nTemplate: build like the 193-part "Forest Fang Dragon", posed after building. Body core ~30: body 4-6 studs wide, bricks and plates (not one solid slab), ball bricks and ball plates in its sides as hip, neck and tail points, a spine ridge of cheese slopes or tooth plates along the back. 4 tall legs ~10 each: hip socket plate, thigh of 2+ stacked bricks, knee ball+socket, shin, clawed foot (plates with tooth plates or cheese slopes as claws); legs lift the body high off the ground, its bottom at least 9 plates off the ground. Neck ~20 and tail ~30: slender, many small segments 1-2 studs wide (plates and small slopes on a socket plate, ball plate for the next), no chunky slabs; a neck that rises up from the body (pose each neck joint up); a tail that curls (pose each segment) ending in a curved slope. Head ~25: jaw, horns and teeth (tooth plates), eyes. 2 wings ~20 each: socket plate on a back ball, a plate spine with ${leaves ? `leaf plates ${leaves}` : "layered angled plates"} as fronds, not a flat panel; large wings spread wide (pose them up and out). Palette: 2-3 colours, dark purple main, tan underside, dark green accents if he has enough; grey only for joints. Build a creature the same way; for a mech: torso core, jointed arms (shoulder, elbow), jointed legs (hip, knee).`
    : "";
  const last = firm
    ? `MUST: use at least ${large ? 10 : 2} snapped joint pairs (ball+socket, clip+bar or hinge), each pair's two halves snapped together as the neck/tail/arm/leg joints. Build each half on its own plates.`
    : "Optional: use a snapped joint pair where it fits.";
  const example =
    BALLS.some((b) => ids.has(b)) && SOCKETS.some((s) => ids.has(s))
      ? `\nGeometry illustration only, use his parts/colors:${JOINT_EXAMPLE.map((p) => JSON.stringify(p)).join(",")}. The ball faces back (-z), the socket faces front, 1 stud gap, each half on its own 2x2 plate: they snap.`
      : "";
  return `

Joint pieces he owns: ball meets socket, clip meets handle bar, 1-finger meets 2-finger hinge (use a pair only when he owns both halves). Put the two joint points (name@(x,y,z) from the min corner at rot 0, then the side it sticks out; rot turns it) at the same spot; ball/socket and hinges face each other, 1 stud gap, same y. A snap counts as a connection. A joint's space is solid: keep the side it sticks out free.
${catalogForPrompt(ids, "joint")}${pairs ? `\n${pairs}\nPose ranges: ball+socket bend and turn -60..60; hinge, clip+bar bend -90..90, turn 0.` : ""}${example}${template}
${last}`;
}

/** Part-count range shown in the prompt only. Large is capped lower than SIZE_RANGES to keep generation inside the time limit; sized like the 193-part dragon template. */
const PROMPT_RANGE: Record<Build["size"], { min: number; max: number }> = {
  S: { min: SIZE_RANGES.S.min, max: SIZE_RANGES.S.max },
  M: { min: SIZE_RANGES.M.min, max: SIZE_RANGES.M.max },
  L: { min: 150, max: 200 },
};

export function requestMessage(opts: {
  request: string;
  size: Build["size"];
  mode: Build["mode"];
  items: InventoryItem[];
}): string {
  const r = PROMPT_RANGE[opts.size];
  const sizeWord = { S: "small", M: "medium", L: "large" }[opts.size];
  const rules =
    opts.mode === "mine"
      ? `Use ONLY parts and colors from his inventory, never more of a part+color than he has. Using only some of his bricks is fine. If they can't make the full idea, make a simpler version that still looks right and say so cheerfully in the description.`
      : `DREAM version: design the best model of this idea at this size with any catalog part in any color. Use his parts where they work; extra bricks go on a shopping list.`;
  return `His inventory (part: color qty):
${inventoryForPrompt(opts.items) || "(empty)"}

He wants to build: "${opts.request.replace(/"/g, "'").slice(0, 300)}"

Size: ${sizeWord}, between ${r.min} and ${r.max} parts${opts.size === "L" ? " (a big detailed model near the top of the range, about 190 parts)" : ""}.
${rules}${jointSection(opts.items, opts.request, opts.size)}`;
}

export function repairMessage(errors: string[], attempt: number, maxAttempts: number): string {
  const shown = errors.slice(0, 40);
  return `The checker found ${errors.length} problem${errors.length === 1 ? "" : "s"} (attempt ${attempt} of ${maxAttempts}):
${shown.map((e) => "- " + e).join("\n")}${errors.length > shown.length ? `\n- ...and ${errors.length - shown.length} more like these` : ""}

Fix every problem and return the complete corrected model (all parts, not just the changed ones). Part numbers like #12 are positions in your parts list, counting from 0. If the design is too hard to make work, simplify it.`;
}

const LOOK_INTRO = "The checker passed it. Here it is, posed, from the front, the back and the side.";
const LOOK_OUTRO = "Keep what already works and stay in the same size range. Return the complete model with all parts and poses; if it already looks great, return it unchanged.";
const LOOK_AGAIN_MESSAGE = `${LOOK_INTRO} Look at it the way a 6-year-old would: does it clearly look like what he asked for? Fix anything that looks off, for example skinny or too-short legs, a flat or stick-like body, wings too small, a head with no eyes, jaw or horns, a neck or tail lying flat (pose it up or curl it). ${LOOK_OUTRO}`;
const LARGE_LOOK_AGAIN = `${LOOK_INTRO} Compare it with the Forest Fang Dragon's silhouette and fix whatever differs: tall jointed legs lifting the body well off the ground; a slender neck and tail of many small segments, rising and curling, with no gaps between them; leaf wings spread wide; 2-3 colours; a head with jaw, horns and eyes. ${LOOK_OUTRO}`;

/** The look-again text: Large creatures are checked against the template's silhouette. */
export function lookAgainMessage(opts: { request: string; size: Build["size"]; items: InventoryItem[] }): string {
  return usesLargeTemplate(opts.items, opts.request, opts.size) ? LARGE_LOOK_AGAIN : LOOK_AGAIN_MESSAGE;
}

export const BUILD_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    description: { type: "string" },
    parts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          part: { type: "string" },
          color: { type: "string" },
          x: { type: "integer" },
          y: { type: "integer" },
          z: { type: "integer" },
          rot: { type: "integer", enum: [0, 90, 180, 270] },
        },
        required: ["part", "color", "x", "y", "z", "rot"],
        additionalProperties: false,
      },
    },
    poses: {
      type: "array",
      items: {
        type: "object",
        properties: { a: { type: "integer" }, b: { type: "integer" }, bend: { type: "integer" }, turn: { type: "integer" } },
        required: ["a", "b", "bend", "turn"],
        additionalProperties: false,
      },
    },
  },
  required: ["title", "description", "parts", "poses"],
  additionalProperties: false,
};
