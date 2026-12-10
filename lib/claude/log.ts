// Per-attempt timing/token log row. Numbers and short strings only: never prompt text, responses or keys.
type UsageLike = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
};

/** Logged before each stream call: numbers and short labels only. */
export function attemptStartLog(a: { attempt: number; size: string; effort: string; requestChars: number; systemChars: number }) {
  return { attempt: a.attempt, size: a.size, effort: a.effort, requestChars: a.requestChars, systemChars: a.systemChars };
}

/** Logged every 15 s while streaming, so a run killed by the time limit still leaves evidence. */
export function heartbeatLog(a: { attempt: number; startedAt: number; now: number; gotFirstDelta: boolean; textChars: number; parts: number }) {
  return { attempt: a.attempt, elapsedMs: a.now - a.startedAt, gotFirstDelta: a.gotFirstDelta, textChars: a.textChars, parts: a.parts };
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
  firstTokenMs: number;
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
    firstTokenMs: a.firstTokenMs,
  };
}
