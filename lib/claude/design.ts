import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { InventoryItem } from "../inventory/parse";
import { SIZE_RANGES, type Build, type BuildDraft, type BuildPart } from "../geometry/model";
import { validateBuild, type ValidationResult } from "../geometry/validate";
import { planSteps } from "../geometry/steps";
import { BUILD_SCHEMA, SYSTEM_PROMPT, repairMessage, requestMessage } from "./prompt";

const MODEL = "claude-opus-5-5";
const MAX_ATTEMPTS = 4; // first design + up to 3 fix rounds

const DraftSchema = z.object({
  title: z.string(),
  description: z.string(),
  parts: z.array(
    z.object({
      part: z.string(),
      color: z.string(),
      x: z.number(),
      y: z.number(),
      z: z.number(),
      rot: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
    }),
  ),
});

export type Progress = (message: string) => void;

export class DesignError extends Error {
  constructor(message: string, readonly kidMessage: string) {
    super(message);
  }
}

export async function designBuild(opts: {
  request: string;
  size: Build["size"];
  mode: Build["mode"];
  inventory: InventoryItem[];
  progress: Progress;
}): Promise<Omit<Build, "id" | "createdAt">> {
  const client = new Anthropic();
  const range = SIZE_RANGES[opts.size];
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    { role: "user", content: requestMessage({ request: opts.request, size: opts.size, mode: opts.mode, items: opts.inventory }) },
  ];

  let lastErrors: string[] = [];
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    opts.progress(attempt === 1 ? "Thinking up a design…" : "Fixing a few wobbly bricks…");

    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 64000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: { effort: "high", format: { type: "json_schema", schema: BUILD_SCHEMA } },
      cache_control: { type: "ephemeral" },
      system: SYSTEM_PROMPT,
      messages,
    });

    // Friendly live progress: count parts as they stream in.
    let text = "";
    let lastCount = 0;
    stream.on("text", (delta) => {
      text += delta;
      const count = (text.match(/"part"\s*:/g) ?? []).length;
      if (count >= lastCount + 5) {
        lastCount = count;
        opts.progress(`Placing brick ${count}…`);
      }
    });

    const message = await stream.finalMessage();
    if (message.stop_reason === "refusal") {
      throw new DesignError("Claude declined the request", "Hmm, I can't build that one. Let's try a different idea!");
    }
    if (message.stop_reason === "max_tokens") {
      throw new DesignError("Design ran out of room", "That one got too big! Try a smaller size.");
    }

    const out = message.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    let draft: BuildDraft;
    try {
      draft = DraftSchema.parse(JSON.parse(out)) as BuildDraft;
    } catch (e) {
      lastErrors = [`Your reply was not valid build JSON: ${(e as Error).message.slice(0, 300)}`];
      messages.push({ role: "assistant", content: message.content }, { role: "user", content: repairMessage(lastErrors, attempt, MAX_ATTEMPTS) });
      continue;
    }

    opts.progress(`Checking all ${draft.parts.length} bricks…`);
    const parts = draft.parts.map((p) => ({ ...p, color: p.color.trim(), part: p.part.trim() })) as BuildPart[];
    const v: ValidationResult = validateBuild(parts, { inventory: opts.inventory, mode: opts.mode, maxParts: Math.ceil(range.max * 1.15) });
    const tooFew = parts.length < Math.floor(range.min * 0.6) ? [`The model has only ${parts.length} parts; aim for ${range.min} to ${range.max}.`] : [];
    const errors = [...v.errors, ...(v.ok ? tooFew : [])];

    if (errors.length === 0) {
      opts.progress("Writing the building steps…");
      const steps = planSteps(parts, v, range.perStep);
      return {
        title: draft.title.slice(0, 60),
        description: draft.description.slice(0, 400),
        request: opts.request,
        size: opts.size,
        mode: opts.mode,
        parts,
        steps,
        shortfall: v.shortfall,
      };
    }

    lastErrors = errors;
    messages.push({ role: "assistant", content: message.content }, { role: "user", content: repairMessage(errors, attempt, MAX_ATTEMPTS) });
  }

  throw new DesignError(
    `Design still had problems after ${MAX_ATTEMPTS} tries: ${lastErrors.slice(0, 5).join(" | ")}`,
    "That one was too tricky to make exactly right. Try a smaller size or a different idea!",
  );
}
