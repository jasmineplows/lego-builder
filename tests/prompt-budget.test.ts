import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findPart } from "../lib/catalog/parts";
import { parseInventoryText, type InventoryItem } from "../lib/inventory/parse";
import { validateBuild } from "../lib/geometry/validate";
import { JOINT_EXAMPLE, SYSTEM_PROMPT, jointSection, requestMessage } from "../lib/claude/prompt";
import { attemptLog } from "../lib/claude/log";

const hers = parseInventoryText(readFileSync(new URL("./fixtures/her-usable.tsv", import.meta.url), "utf8")).items;
const idea = "a dragon with a long bendy neck and tail";
const large = (items: InventoryItem[], mode: "mine" | "dream" = "mine") => requestMessage({ request: idea, size: "L", mode, items });

const JOINT_IDS = ["14417", "14418", "14704", "22890", "14419", "60470b", "11476", "63868", "61252", "60897", "44567b", "50340", "57909b", "48336", "2540", "60478", "65578", "44861", "79987", "30383"];
const isJointItem = (i: InventoryItem) => JOINT_IDS.includes(i.catalogId ?? "");
const withoutJoints = hers.filter((i) => !isJointItem(i));
const only = (ids: string[]) => [...withoutJoints, ...hers.filter((i) => ids.includes(i.catalogId ?? ""))];

describe("prompt size budget", () => {
  it("her fixture really has joint pieces and many other parts", () => {
    expect(hers.length).toBe(180);
    expect(hers.filter(isJointItem).length).toBeGreaterThan(20);
  });

  it("system prompt stays under the pre-joint size (was 14,335; joints were 16,991)", () => {
    expect(SYSTEM_PROMPT.length).toBeLessThanOrEqual(11500);
  });

  it("system + a Large 'mine' request with her whole inventory stays small", () => {
    const total = SYSTEM_PROMPT.length + large(hers).length;
    // before this PR: 16,991 + 4,406 = 21,397
    expect(total).toBeLessThanOrEqual(16500);
  });

  it("the joint section for everything she owns is small", () => {
    expect(jointSection(hers).length).toBeLessThanOrEqual(3300);
  });

  it("the system prompt keeps every rule the checker needs", () => {
    for (const must of ["PLATES", "rot 90", "high back row", "studs", "floating", "single model", "inventory", "0..47"]) {
      expect(SYSTEM_PROMPT.toLowerCase(), must).toContain(must.toLowerCase());
    }
    expect(SYSTEM_PROMPT).toContain("3031"); // catalog still there
    expect(SYSTEM_PROMPT).toContain('"part"'); // JSON example still there
  });

  it("asks for a short plan, JSON only", () => {
    expect(SYSTEM_PROMPT + large(hers)).toMatch(/short|brief|little/i);
    expect(SYSTEM_PROMPT).toMatch(/only the JSON|JSON only|no (preamble|extra text)/i);
  });
});

describe("joint pieces appear only when he owns them", () => {
  it("not in the system prompt at all", () => {
    for (const id of ["14417", "14704", "60470b", "48336", "44567b"]) expect(SYSTEM_PROMPT).not.toContain(`${id}:`);
    expect(SYSTEM_PROMPT).not.toMatch(/ball|socket/i);
  });

  it("no joint pieces owned: no joint section, nudge or example", () => {
    const req = large(withoutJoints);
    expect(jointSection(withoutJoints)).toBe("");
    expect(req).not.toMatch(/joint|snap|socket/i);
    expect(req).not.toContain(JSON.stringify(JOINT_EXAMPLE[1]));
  });

  it("owns joint pieces: nudge to use 2-4 snapped pairs, joint lines and the example", () => {
    const req = large(hers);
    expect(req).toMatch(/at least 2/i);
    expect(req).toMatch(/neck/i);
    expect(req).toMatch(/tail/i);
    expect(req).toMatch(/snap/i);
    expect(req).toContain(JSON.stringify(JOINT_EXAMPLE[1]));
    expect(req).toContain("14417");
  });

  it("lists only the joint pieces he owns", () => {
    const items = only(["14417", "14704"]);
    const s = jointSection(items);
    expect(s).toContain("14417");
    expect(s).toContain("14704");
    for (const id of ["60470b", "11476", "48336", "44567b", "50340", "22890", "57909b"]) expect(s).not.toContain(id);
  });

  it("the example only shows up when he owns a ball piece AND a socket piece, but the nudge shows with any joint piece", () => {
    const clipsOnly = only(["11476", "48336"]);
    const s = jointSection(clipsOnly);
    expect(s).toMatch(/at least 2/i);
    expect(s).not.toContain(JSON.stringify(JOINT_EXAMPLE[1]));
    const ballOnly = jointSection(only(["14417"]));
    expect(ballOnly).not.toContain(JSON.stringify(JOINT_EXAMPLE[1]));
    expect(jointSection(only(["14417", "14418"]))).toContain(JSON.stringify(JOINT_EXAMPLE[1]));
  });

  it("zero-quantity or unusable rows do not count as owned", () => {
    const none = hers.map((i) => (isJointItem(i) ? { ...i, qty: 0 } : i));
    expect(jointSection(none)).toBe("");
    const unusable = hers.map((i) => (isJointItem(i) ? { ...i, usable: false } : i));
    expect(jointSection(unusable)).toBe("");
  });

  it("dream mode also gets the joint section for what he owns", () => {
    expect(large(hers, "dream")).toMatch(/at least 2/i);
    expect(large(withoutJoints, "dream")).not.toMatch(/snap/i);
  });

  it("the Large request is capped in the prompt text only", () => {
    expect(large(hers)).toMatch(/between 80 and 1[0-5]0 parts/);
    expect(requestMessage({ request: idea, size: "S", mode: "mine", items: hers })).toMatch(/between 12 and 35 parts/);
  });
});

describe("the example mate", () => {
  it("every example part is a real catalog part", () => {
    for (const p of JOINT_EXAMPLE) expect(findPart(p.part), p.part).toBeDefined();
  });

  it("passes the validator and has exactly one snap", () => {
    const v = validateBuild(JOINT_EXAMPLE, { inventory: [], mode: "dream" });
    expect(v.errors).toEqual([]);
    expect(v.ok).toBe(true);
    expect(v.mates).toHaveLength(1);
  });

  it("is tiny", () => {
    expect(JOINT_EXAMPLE.length).toBeLessThanOrEqual(5);
    expect(JSON.stringify(JOINT_EXAMPLE).length).toBeLessThan(450);
  });
});

describe("attempt logging", () => {
  it("logs time, tokens and counts, nothing else", () => {
    const row = attemptLog({
      attempt: 2, startedAt: 1000, now: 61500,
      usage: { input_tokens: 5000, output_tokens: 9000, cache_read_input_tokens: 4000, cache_creation_input_tokens: 0 },
      stopReason: "end_turn", partCount: 90, errorCount: 3, thinkingChars: 12000, textChars: 6000, firstTokenMs: 2300,
    });
    expect(row).toMatchObject({ attempt: 2, ms: 60500, inputTokens: 5000, outputTokens: 9000, cacheReadTokens: 4000, parts: 90, errors: 3, stopReason: "end_turn", thinkingChars: 12000, textChars: 6000, firstTokenMs: 2300 });
    expect(Object.keys(row).sort()).toEqual(["attempt", "cacheCreateTokens", "cacheReadTokens", "errors", "firstTokenMs", "inputTokens", "ms", "outputTokens", "parts", "stopReason", "textChars", "thinkingChars"].sort());
    for (const v of Object.values(row)) expect(["number", "string"]).toContain(typeof v);
  });

  it("copes with missing usage", () => {
    const row = attemptLog({ attempt: 1, startedAt: 0, now: 10, usage: undefined, stopReason: null, partCount: 0, errorCount: 0, thinkingChars: 0, textChars: 0, firstTokenMs: 0 });
    expect(row.inputTokens).toBe(0);
    expect(row.stopReason).toBe("");
  });
});
