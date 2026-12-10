// Writes a demo inventory and a hand-made demo build into .data/ (the local dev store),
// so the viewer, steps and print page can be tried without calling Claude.
// Run: npx tsx scripts/seed-demo.ts
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseInventoryText } from "../lib/inventory/parse";
import { validateBuild } from "../lib/geometry/validate";
import { planSteps } from "../lib/geometry/steps";
import { SIZE_RANGES, type Build, type BuildPart } from "../lib/geometry/model";

const dir = path.join(process.cwd(), ".data");
mkdirSync(dir, { recursive: true });
const write = (key: string, value: unknown) => writeFileSync(path.join(dir, encodeURIComponent(key) + ".json"), JSON.stringify(value));

const sample = readFileSync(path.join(process.cwd(), "tests/fixtures/sample.tsv"), "utf8");
const extra = [
  "Bricks\tBrick 2 x 2\tDark Bluish Gray\t3003\t4211063\t4",
  "Plates\tPlate 2 x 6\tLight Bluish Gray\t3795\t4211002\t3",
  "Bricks\tBrick 2 x 4\tBlue\t3001\t300123\t4",
  "Bricks\tBrick 1 x 2\tLight Bluish Gray\t3004\t4211388\t4",
  "Bricks\tBrick 2 x 2\tLight Bluish Gray\t3003\t4211387\t2",
  "Bricks\tBrick, Round 1 x 1\tTrans-Red\t3062b\t3006041\t2",
  "Cones\tCone 1 x 1\tYellow\t4589\t458924\t2",
  "Tiles\tTile 2 x 2\tYellow\t3068b\t306824\t2",
  "Slopes\tSlope 45 2 x 2\tRed\t3039\t303921\t4",
].join("\n");
const { items } = parseInventoryText(sample.trimEnd() + "\n" + extra);
write("bb:inventory", { items, updatedAt: new Date().toISOString() });

const P = (part: string, color: string, x: number, y: number, z: number, rot: 0 | 90 | 180 | 270 = 0): BuildPart => ({ part, color, x, y, z, rot });
const robot: BuildPart[] = [
  P("3003", "Dark Bluish Gray", 10, 0, 10), P("3003", "Dark Bluish Gray", 13, 0, 10), // feet
  P("3795", "Light Bluish Gray", 10, 3, 10), // hips
  P("3001", "Blue", 11, 4, 10), P("3001", "Blue", 11, 7, 10), // body
  P("3795", "Light Bluish Gray", 10, 10, 10), // shoulders
  P("3004", "Light Bluish Gray", 10, 7, 10, 90), P("3004", "Light Bluish Gray", 15, 7, 10, 90), // arms hang from shoulders
  P("3003", "Light Bluish Gray", 12, 11, 10), // head
  P("98138pr0048", "White", 12, 14, 11), P("98138pr0048", "White", 13, 14, 11), // eyes
  P("4589", "Yellow", 12, 14, 10), P("3062b", "Trans-Red", 13, 14, 10), // antennas
];
const v = validateBuild(robot, { inventory: items, mode: "mine" });
if (!v.ok) {
  console.error(v.errors);
  process.exit(1);
}
const build: Build = {
  id: "demo-robot",
  title: "Beep the Robot",
  description: "A friendly little robot with glowing antennas and big round eyes!",
  request: "a robot",
  size: "S",
  mode: "mine",
  parts: robot,
  steps: planSteps(robot, v, SIZE_RANGES.S.perStep),
  shortfall: v.shortfall,
  createdAt: new Date().toISOString(),
};
write("bb:build:demo-robot", build);
write("bb:builds", [
  { id: build.id, title: build.title, request: build.request, size: build.size, mode: build.mode, createdAt: build.createdAt, partCount: robot.length },
]);
console.log(`Seeded ${items.length} inventory rows and "${build.title}" (${robot.length} parts, ${build.steps.length} steps).`);
