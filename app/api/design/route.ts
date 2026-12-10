import { randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { DesignError, designBuild } from "@/lib/claude/design";
import { countDesignToday, getInventory, saveBuild } from "@/lib/store";
import { usableItems } from "@/lib/inventory/parse";
import type { Build } from "@/lib/geometry/model";

export const maxDuration = 300;

type Event = { type: "status"; message: string } | { type: "done"; id: string } | { type: "error"; message: string };

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { request?: string; size?: string; mode?: string };
  const idea = (body.request ?? "").trim().slice(0, 300);
  const size = (["S", "M", "L"].includes(body.size ?? "") ? body.size : "S") as Build["size"];
  const mode = (body.mode === "dream" ? "dream" : "mine") as Build["mode"];
  if (!idea) return Response.json({ error: "Tell me what to build!" }, { status: 400 });

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: Event) => controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
      try {
        const limit = Number(process.env.DAILY_BUILD_LIMIT ?? 20);
        if ((await countDesignToday()) > limit) {
          send({ type: "error", message: "That's all the new builds for today. Come back tomorrow, or build one from My Builds!" });
          return;
        }
        const inventory = usableItems(await getInventory());
        if (mode === "mine" && inventory.reduce((n, i) => n + i.qty, 0) < 10) {
          send({ type: "error", message: "I don't know your bricks yet! Ask a grown-up to add your inventory first." });
          return;
        }
        const result = await designBuild({ request: idea, size, mode, inventory, progress: (message) => send({ type: "status", message }) });
        const build: Build = { ...result, id: randomUUID(), createdAt: new Date().toISOString() };
        await saveBuild(build);
        send({ type: "done", id: build.id });
      } catch (e) {
        console.error("design failed", e);
        let message = "Oops, something went wrong. Let's try again!";
        if (e instanceof DesignError) message = e.kidMessage;
        else if (e instanceof Anthropic.AuthenticationError) message = "The builder isn't set up yet (the API key is missing or wrong). Ask a grown-up!";
        else if (e instanceof Anthropic.RateLimitError) message = "The builder is very busy. Wait a minute and try again!";
        send({ type: "error", message });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" } });
}
