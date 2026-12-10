import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseInventoryText, type InventoryItem } from "../lib/inventory/parse";
import { designEffort } from "../lib/claude/effort";
import { attemptStartLog, heartbeatLog } from "../lib/claude/log";
import { jointSection, requestMessage } from "../lib/claude/prompt";

const hers = parseInventoryText(readFileSync(new URL("./fixtures/her-usable.tsv", import.meta.url), "utf8")).items;
const ask = (idea: string, size: "S" | "M" | "L" = "S", items: InventoryItem[] = hers) => requestMessage({ request: idea, size, mode: "mine", items });
const only = (ids: string[]) => hers.filter((i) => !/^(14417|14418|14704|22890|14419|60470b|11476|63868|61252|60897|44567b|50340|57909b|48336|2540|60478|65578|44861|79987|30383)$/.test(i.catalogId ?? "") || ids.includes(i.catalogId ?? ""));

describe("thinking effort for design calls", () => {
  it("is never high: the live Large build timed out and Small spent 73 s thinking at 'high'", () => {
    for (const size of ["S", "M", "L"] as const) for (const attempt of [1, 2, 3, 4]) {
      expect(["low", "medium"], `${size} attempt ${attempt}`).toContain(designEffort(size, attempt));
    }
  });
  it("Large and Medium think least, and so do fix rounds", () => {
    expect(designEffort("L", 1)).toBe("low");
    expect(designEffort("M", 1)).toBe("low");
    expect(designEffort("S", 1)).toBe("medium");
    for (const size of ["S", "M", "L"] as const) for (const attempt of [2, 3, 4]) expect(designEffort(size, attempt)).toBe("low");
  });
});

describe("evidence logging for runs that get killed", () => {
  it("attempt-start row: only numbers and short labels", () => {
    const row = attemptStartLog({ attempt: 1, size: "L", effort: "low", requestChars: 5846, systemChars: 6873 });
    expect(row).toEqual({ attempt: 1, size: "L", effort: "low", requestChars: 5846, systemChars: 6873 });
  });
  it("heartbeat row says how far the stream got", () => {
    const row = heartbeatLog({ attempt: 1, startedAt: 1000, now: 31000, gotFirstDelta: false, textChars: 0, parts: 0 });
    expect(row).toEqual({ attempt: 1, elapsedMs: 30000, gotFirstDelta: false, textChars: 0, parts: 0 });
    const later = heartbeatLog({ attempt: 2, startedAt: 0, now: 90500, gotFirstDelta: true, textChars: 4200, parts: 61 });
    expect(later).toMatchObject({ elapsedMs: 90500, gotFirstDelta: true, parts: 61 });
    for (const v of [...Object.values(row), ...Object.values(later)]) expect(["number", "boolean"]).toContain(typeof v);
  });
});

describe("why no joint pieces were used: the nudge is sent for these ideas, so make it firmer", () => {
  const ideas = ["a ninja mech with arms", "a dragon with a long bendy neck and tail"];

  it("both test ideas get the joint section, example and nudge (it is not keyword-gated away)", () => {
    for (const idea of ideas) {
      const r = ask(idea);
      expect(r).toContain("Joint pieces he owns");
      expect(r).toContain('"part":"14417"');
      expect(r).toMatch(/at least 2/);
    }
  });

  it("for ideas with arms, necks, tails etc. the request ends with a firm instruction", () => {
    for (const idea of ideas) {
      const last = ask(idea, "L").trim().split("\n").pop()!;
      expect(last).toMatch(/MUST/);
      expect(last).toMatch(/at least 10/);
      expect(last).toMatch(/snapped/i);
    }
  });

  it("names which owned pieces to pair, with their colors", () => {
    const r = ask("a ninja mech with arms");
    expect(r).toMatch(/Pairs he can snap/);
    expect(r).toMatch(/14417[^\n]*Dark Bluish Gray[^\n]*14704[^\n]*Light Bluish Gray/);
    expect(r).toMatch(/48336/); // handle bar for clips
    expect(r).toMatch(/44567b[^\n]*50340/); // hinge pair
  });

  it("pair lines list only pairs he can really make", () => {
    const r = jointSection(only(["14417", "14704"]));
    expect(r).toMatch(/14417[^\n]*14704/);
    expect(r).not.toMatch(/48336|44567b|50340|11476|22890|14418/);
    const clipOnly = jointSection(only(["11476"]));
    expect(clipOnly).not.toMatch(/Pairs he can snap/); // a clip alone has no bar to snap onto
    expect(clipOnly).toMatch(/at least 2|use a pair/i);
    const hingeHalf = jointSection(only(["44567b"]));
    expect(hingeHalf).not.toMatch(/Pairs he can snap/);
  });

  it("an idea without limbs gets a soft, optional version", () => {
    const last = ask("a red race car").trim().split("\n").pop()!;
    expect(last).not.toMatch(/MUST/);
  });

  it("dream mode names owned pairs too", () => {
    const r = requestMessage({ request: "a ninja mech with arms", size: "S", mode: "dream", items: hers });
    expect(r).toMatch(/Pairs he can snap/);
  });

  it("nothing joint-related when he owns none", () => {
    const none = hers.filter((i) => !/^(14417|14418|14704|22890|14419|60470b|11476|63868|61252|60897|44567b|50340|57909b|48336|2540|60478|65578|44861|79987|30383)$/.test(i.catalogId ?? ""));
    expect(ask("a ninja mech with arms", "S", none)).not.toMatch(/MUST|snap|Pairs/i);
  });

  it("still within the size budget for a Large request", () => {
    expect(ask("a dragon with a long bendy neck and tail", "L").length + 6873).toBeLessThan(16500);
  });
});
