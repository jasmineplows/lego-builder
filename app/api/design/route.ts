import { randomUUID } from "node:crypto";
import { countDesignToday, getInventory, saveJob } from "@/lib/store";
import { usableItems } from "@/lib/inventory/parse";
import { enqueueTick } from "@/lib/jobs/queue";
import { appUrlFor } from "@/lib/jobs/app-url";
import type { Job } from "@/lib/jobs/tick";
import type { Build } from "@/lib/geometry/model";

export const maxDuration = 300;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { request?: string; size?: string; mode?: string; email?: unknown };
  const idea = (body.request ?? "").trim().slice(0, 300);
  const size = (body.size === undefined ? "M" : ["S", "M", "L"].includes(body.size) ? body.size : "S") as Build["size"];
  const mode = (body.mode === "dream" ? "dream" : "mine") as Build["mode"];
  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (!idea) return Response.json({ error: "Tell me what to build!" }, { status: 400 });
  if (email.length > 254 || !EMAIL.test(email)) return Response.json({ error: "Please type a grown-up's email address." }, { status: 400 });

  const limit = Number(process.env.DAILY_BUILD_LIMIT ?? 20);
  if ((await countDesignToday()) > limit) {
    return Response.json({ error: "That's all the new builds for today. Come back tomorrow, or build one from My Builds!" }, { status: 429 });
  }
  const inventory = usableItems(await getInventory());
  if (mode === "mine" && inventory.reduce((n, i) => n + i.qty, 0) < 10) {
    return Response.json({ error: "I don't know your bricks yet! Ask a grown-up to add your inventory first." }, { status: 400 });
  }

  const job: Job = { id: randomUUID(), status: "queued", request: idea, size, mode, email, inventory, seq: 1, createdAt: Date.now() };
  await saveJob(job);
  try {
    await enqueueTick({ id: job.id, seq: job.seq, delaySeconds: 0 }, appUrlFor(request));
  } catch (e) {
    console.error("enqueue failed", (e as Error).message);
    return Response.json({ error: "The builder isn't set up yet. Ask a grown-up!" }, { status: 500 });
  }
  return Response.json({ id: job.id });
}
