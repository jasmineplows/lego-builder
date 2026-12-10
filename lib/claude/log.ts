// Per-attempt timing/token log row. Numbers and short strings only: never prompt text, responses or keys.
type UsageLike = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
};

/** Logged when each design batch is submitted: numbers and short labels only. */
export function attemptStartLog(a: { attempt: number; size: string; model?: string; effort: string; requestChars: number; systemChars: number; lookAgain: boolean }) {
  return { attempt: a.attempt, size: a.size, model: a.model, effort: a.effort, requestChars: a.requestChars, systemChars: a.systemChars, lookAgain: a.lookAgain ? 1 : 0 };
}

export function attemptLog(a: {
  attempt: number;
  startedAt: number;
  now: number;
  usage: UsageLike | null | undefined;
  stopReason: string | null | undefined;
  partCount: number;
  errorCount: number;
  thinkingChars: number;
  textChars: number;
  lookAgain: boolean;
}) {
  const n = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return {
    attempt: a.attempt,
    ms: a.now - a.startedAt,
    inputTokens: n(a.usage?.input_tokens),
    outputTokens: n(a.usage?.output_tokens),
    cacheReadTokens: n(a.usage?.cache_read_input_tokens),
    cacheCreateTokens: n(a.usage?.cache_creation_input_tokens),
    parts: a.partCount,
    errors: a.errorCount,
    stopReason: a.stopReason ?? "",
    thinkingChars: a.thinkingChars,
    textChars: a.textChars,
    lookAgain: a.lookAgain ? 1 : 0,
  };
}
