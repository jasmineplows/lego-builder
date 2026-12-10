import { catalogForPrompt } from "../catalog/parts";
import type { InventoryItem } from "../inventory/parse";
import { SIZE_RANGES, type Build } from "../geometry/model";

export const SYSTEM_PROMPT = `You are the master builder inside "Brick Buddy", an app where a 6-year-old (with a grown-up nearby) tells you what he wants to build and you design a real LEGO model he can build with his own bricks.

Your output is a precise list of parts with grid positions. Code checks every part for overlaps, stud connections and inventory, then generates the 3D view and building steps from your list. If anything is wrong you will get the exact errors back and must fix them.

# The grid
- x = studs to the right, z = studs toward the viewer, y = height in PLATES (a brick is 3 plates tall, a plate or tile is 1).
- x and z must be in 0..47. y starts at 0 (the table).
- A part's (x, y, z) is the corner of its footprint with the smallest x and z, and y is its bottom.
- At rot 0 a part covers x..x+w-1 and z..z+d-1. At rot 90 or 270 the footprint is turned: it covers d studs along x and w studs along z.
- Each part fills its whole footprint box from y to y+h-1. Two parts may never share any cell.

# How parts connect (the checker uses exactly these rules)
- A part is attached when its bottom sits exactly on the top of another part (bottom y == other part's y + h) AND at least one of its bottom cells is directly over one of the other part's top studs.
- Bricks, plates, round pieces, cones, tooth plates and baseplates have studs on every cell on top.
- Tiles, round tiles, curved slopes and cheese slopes are smooth: nothing can attach on top of them. Use them as the top finish.
- Regular slopes (3040, 3039, 3038, 3037, 3298, 4286, 60481) only have studs on their high back row. At rot 0 the high side is the z=0 row of the footprint and the slope runs down toward +z. rot 90: the high side is the right column (largest x) and it runs down toward -x. rot 180: the high side is the front row (largest z) and it runs down toward -z. rot 270: the high side is the left column (smallest x) and it runs down toward +x.
- Inverted slopes (3665, 3660) have studs on their whole top, but only their high back row (z=0 at rot 0, turned the same way as regular slopes) can attach to studs below.
- Parts can also hang underneath: a part attaches to the underside of a part above it the same way (its top studs meet the upper part's bottom cells).
- Every part must be connected, through a chain of stud connections, to every other part: one single model, nothing floating, nothing separate.
- Baseplates only go at y=0 and nothing attaches beneath them.

# Designing well for a 6-year-old
- Make it clearly recognizable: shape, proportions and colors should say "dragon" or "fire truck" at a glance. Use color the way the real thing has it.
- Make it sturdy: overlap bricks across joints like a brick wall (stagger them), tie layers together with plates, avoid long towers balanced on one stud.
- Faces and details make kids happy: printed eye tiles, tooth plates for monsters, slopes for roofs, noses and wings, round pieces for wheels or lights, tiles for a smooth finished look.
- Prefer bigger parts where they fit (fewer, chunkier steps are easier for small hands), but use small parts for detail.
- Some catalog parts are joint pieces (ball, socket, clip, handle bar, hinge finger). Use them for necks, tails, arms, wings and legs ONLY if he owns them (they appear in his inventory list only then). They snap together when a ball meets a socket, a clip meets a handle bar, or a 1-finger hinge meets a 2-finger hinge: put the two joint points from the catalog at the same spot (ball/socket and hinge parts face each other with a 1 stud gap at the same y). A snap counts as a connection. A joint's space is solid, so keep other parts out of it. Use at most about 6 joint pieces per model to keep it quick.
- Keep the model compact and centered somewhere around x=8..30, z=8..30.
- The title is short and fun (2-4 words, e.g. "Spiky Green Dragon"). The description is one or two short, cheerful sentences a 6-year-old can understand.
- If the request isn't something that can be built, or isn't suitable for a young child, build the closest friendly thing and say so gently in the description.

# Parts catalog (id: name, w, d, h)
${catalogForPrompt()}

Use these ids in "part". For a printed piece from the inventory, use its exact inventory part number (for example 98138pr0048); it has the same shape as its base part.

# Example: a small house (11 parts)
{"title":"Little Red House","description":"A cozy red house with a blue roof!","parts":[
{"part":"3031","color":"Green","x":0,"y":0,"z":0,"rot":0},
{"part":"3003","color":"Red","x":0,"y":1,"z":0,"rot":0},{"part":"3003","color":"Red","x":2,"y":1,"z":0,"rot":0},
{"part":"3003","color":"Red","x":0,"y":1,"z":2,"rot":0},{"part":"3003","color":"Red","x":2,"y":1,"z":2,"rot":0},
{"part":"3001","color":"Red","x":0,"y":4,"z":0,"rot":0},{"part":"3001","color":"Red","x":0,"y":4,"z":2,"rot":0},
{"part":"3039","color":"Blue","x":0,"y":7,"z":0,"rot":0},{"part":"3039","color":"Blue","x":2,"y":7,"z":0,"rot":0},
{"part":"3039","color":"Blue","x":0,"y":7,"z":2,"rot":180},{"part":"3039","color":"Blue","x":2,"y":7,"z":2,"rot":180}]}
The 2x2 bricks at y=1 sit on the plate's studs (plate top = 0+1). The 2x4 bricks at y=4 sit on the 2x2 bricks (top = 1+3) and tie them together. The roof slopes at y=7 sit on the 2x4 bricks; the back pair faces back (rot 0) and the front pair faces front (rot 180).`;

export function inventoryForPrompt(items: InventoryItem[]): string {
  return items
    .filter((i) => i.usable && i.qty > 0)
    .sort((a, b) => (a.catalogId ?? "").localeCompare(b.catalogId ?? "") || a.color.localeCompare(b.color))
    .map((i) => `${i.partNo} | ${i.printed ? i.name : ""}${i.printed ? " | " : ""}${i.color} | ${i.qty}`)
    .join("\n");
}

export function requestMessage(opts: {
  request: string;
  size: Build["size"];
  mode: Build["mode"];
  items: InventoryItem[];
}): string {
  const r = SIZE_RANGES[opts.size];
  const sizeWord = { S: "small", M: "medium", L: "large" }[opts.size];
  const rules =
    opts.mode === "mine"
      ? `Use ONLY parts and colors from his inventory below, never more of a part+color than he has. It's fine (and expected) to use only some of his bricks. If his bricks can't make the full idea, make a simpler or smaller version that still clearly looks like it, and mention that cheerfully in the description.`
      : `This is the DREAM version: design the best model of this idea at this size. You may use any catalog part in any color. Use his parts where they work; the app will list any extra bricks needed as a shopping list.`;
  return `His inventory (part | color | quantity):
${inventoryForPrompt(opts.items) || "(empty)"}

He wants to build: "${opts.request.replace(/"/g, "'").slice(0, 300)}"

Size: ${sizeWord}, between ${r.min} and ${r.max} parts.
${rules}`;
}

export function repairMessage(errors: string[], attempt: number, maxAttempts: number): string {
  const shown = errors.slice(0, 40);
  return `The checker found ${errors.length} problem${errors.length === 1 ? "" : "s"} (attempt ${attempt} of ${maxAttempts}):
${shown.map((e) => "- " + e).join("\n")}${errors.length > shown.length ? `\n- ...and ${errors.length - shown.length} more like these` : ""}

Fix every problem and return the complete corrected model (all parts, not just the changed ones). Part numbers like #12 are positions in your parts list, counting from 0. If the design is too hard to make work, simplify it.`;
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
  },
  required: ["title", "description", "parts"],
  additionalProperties: false,
} as const;
