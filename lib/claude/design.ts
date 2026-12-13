import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { InventoryItem } from "../inventory/parse";
import { SIZE_RANGES, type Build, type BuildDraft, type BuildPart } from "../geometry/model";
import { validateBuild, validatePoses } from "../geometry/validate";
import { planSteps } from "../geometry/steps";
import { BUILD_SCHEMA, SYSTEM_PROMPT } from "./prompt";

const MODEL = "claude-opus-5-5";
const EFFORT = { S: "medium", M: "high", L: "xhigh" } as const;
export const MAX_ATTEMPTS = 4; // first design + up to 3 fix rounds

export const KID_MESSAGES = {
  refusal: "Hmm, I can't build that one. Let's try a different idea!",
  tooBig: "That one got too big! Try a smaller size.",
  tooTricky: "That one was too tricky to make exactly right. Try a smaller size or a different idea!",
  tooSlow: "That one took too long to build. Let's try again!",
  generic: "Oops, something went wrong. Let's try again!",
};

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
  poses: z.array(z.object({ a: z.number(), b: z.number(), bend: z.number(), turn: z.number() })).default([]),
});

export function designParams(messages: Anthropic.Beta.BetaMessageParam[], size?: Build["size"]): Anthropic.Beta.MessageCreateParamsNonStreaming {
  return {
    model: MODEL,
    max_tokens: 128000,
    thinking: { type: "adaptive" },
    output_config: { effort: size ? EFFORT[size] : "high", format: { type: "json_schema", schema: BUILD_SCHEMA } },
    cache_control: { type: "ephemeral" },
    system: SYSTEM_PROMPT,
    messages,
  };
}

export type Reply = Pick<Anthropic.Beta.BetaMessage, "content" | "stop_reason" | "usage">;

export type Checked =
  | { kind: "fail"; kidMessage: string }
  | { kind: "fix"; errors: string[]; parts: number }
  | { kind: "ok"; build: Omit<Build, "id" | "createdAt"> };

/** Reads one design reply: a hard failure, checker errors to send back, or the finished build. */
export function checkReply(
  message: Reply,
  job: { request: string; size: Build["size"]; mode: Build["mode"]; inventory: InventoryItem[] },
): Checked {
  if (message.stop_reason === "refusal") return { kind: "fail", kidMessage: KID_MESSAGES.refusal };
  if (message.stop_reason === "max_tokens") return { kind: "fail", kidMessage: KID_MESSAGES.tooBig };

  const out = message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  let draft: BuildDraft;
  try {
    draft = DraftSchema.parse(JSON.parse(out)) as BuildDraft;
  } catch (e) {
    return { kind: "fix", errors: [`Your reply was not valid build JSON: ${(e as Error).message.slice(0, 300)}`], parts: 0 };
  }

  const range = SIZE_RANGES[job.size];
  const parts = draft.parts.map((p) => ({ ...p, color: p.color.trim(), part: p.part.trim() })) as BuildPart[];
  const v = validateBuild(parts, { inventory: job.inventory, mode: job.mode, maxParts: Math.ceil(range.max * 1.15) });
  const tooFew = parts.length < Math.floor(range.min * 0.6) ? [`The model has only ${parts.length} parts; aim for ${range.min} to ${range.max}.`] : [];
  const errors = [...v.errors, ...(v.ok ? [...tooFew, ...validatePoses(parts, draft.poses, v)] : [])];
  if (errors.length > 0) return { kind: "fix", errors, parts: parts.length };

  return {
    kind: "ok",
    build: {
      title: draft.title.slice(0, 60),
      description: draft.description.slice(0, 400),
      request: job.request,
      size: job.size,
      mode: job.mode,
      parts,
      steps: planSteps(parts, v, range.perStep),
      shortfall: v.shortfall,
      poses: draft.poses,
    },
  };
}
