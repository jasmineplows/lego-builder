// Runs one real background build through the same tick code the app uses, with an in-memory store,
// a local loop instead of QStash and emails printed to the console. Costs real API money.
// Writes before.json / after.json (the build before and after the look-again round) and their pictures to the output folder.
// Run: ANTHROPIC_API_KEY=... npx tsx scripts/e2e-batch.ts "a dragon" L mine out/dragon [tests/fixtures/her-usable.tsv]
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { parseInventoryText, usableItems } from "../lib/inventory/parse";
import { validateBuild, validatePoses } from "../lib/geometry/validate";
import type { Build } from "../lib/geometry/model";
import { tick, type Job } from "../lib/jobs/tick";
import { renderViews } from "../lib/render/raster";

const [idea, sizeArg, modeArg, outDir, inventoryPath = "tests/fixtures/her-usable.tsv"] = process.argv.slice(2);
if (!idea || !["S", "M", "L"].includes(sizeArg) || !["mine", "dream"].includes(modeArg) || !outDir) {
  console.error('Usage: npx tsx scripts/e2e-batch.ts "<idea>" <S|M|L> <mine|dream> <outDir> [inventory.tsv]');
  process.exit(1);
}
const size = sizeArg as Build["size"];
const mode = modeArg as Build["mode"];

const inventory = usableItems({ items: parseInventoryText(readFileSync(inventoryPath, "utf8")).items, updatedAt: "" });
const jobs = new Map<string, Job>();
const builds = new Map<string, Build>();
const pending: { id: string; seq: number; delaySeconds: number }[] = [];
const client = new Anthropic();

async function main() {
  const startedAt = Date.now();
  const job: Job = { id: randomUUID(), status: "queued", request: idea, size, mode, email: "e2e@example.com", inventory, seq: 1, createdAt: startedAt };
  jobs.set(job.id, job);
  pending.push({ id: job.id, seq: job.seq, delaySeconds: 0 });

  while (pending.length) {
    const next = pending.shift()!;
    await new Promise((r) => setTimeout(r, next.delaySeconds * 1000));
    await tick(next, {
      getJob: async (id) => structuredClone(jobs.get(id) ?? null),
      saveJob: async (j) => void jobs.set(j.id, structuredClone(j)),
      saveBuild: async (b) => void builds.set(b.id, b),
      batches: client.beta.messages.batches,
      enqueue: async (t) => void pending.push(t),
      sendEmail: async (m) => console.log("email", JSON.stringify({ to: m.to, subject: m.subject, text: m.text })),
      alertOutOfCredit: async () => console.log("out of credit"),
      render: renderViews,
      now: Date.now,
      appUrl: "http://localhost:3000",
    });
  }

  const final = jobs.get(job.id)!;
  const build = final.buildId ? builds.get(final.buildId) : undefined;
  console.log("status", final.status, final.message ?? "");
  console.log("elapsed", `${Math.round((Date.now() - startedAt) / 1000)} s`);
  console.log("rounds", final.round ?? 0, "look-again round", final.lookRound ?? "none");
  mkdirSync(outDir, { recursive: true });
  const save = (name: string, b: Pick<Build, "parts" | "poses">) => {
    writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify(b, null, 2));
    renderViews(b).forEach((png, i) => writeFileSync(path.join(outDir, `${name}-${["front", "back", "side"][i]}.png`), png));
    const v = validateBuild(b.parts, { inventory, mode });
    const poseErrors = v.ok ? validatePoses(b.parts, b.poses ?? [], v).length : 0;
    console.log(name, JSON.stringify({ pieces: b.parts.length, ok: v.ok, errors: v.errors.length, poses: b.poses?.length ?? 0, poseErrors, mates: v.mates.length, shortfall: v.shortfall.length }));
  };
  if (final.fallback) save("before", final.fallback);
  if (build) save("after", build);
  console.log("wrote", outDir);
}

main().catch((e) => {
  console.error("e2e failed", (e as Error).name, (e as Error).message);
  process.exit(1);
});
