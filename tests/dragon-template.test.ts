import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseInventoryText, type InventoryItem } from "../lib/inventory/parse";
import { SYSTEM_PROMPT, requestMessage } from "../lib/claude/prompt";
import { SIZE_RANGES } from "../lib/geometry/model";

const hers = parseInventoryText(readFileSync(new URL("./fixtures/her-usable.tsv", import.meta.url), "utf8")).items;
const JOINT = /^(14417|14418|14704|22890|14419|60470b|11476|63868|61252|60897|44567b|50340|57909b|48336|2540|60478|65578|44861|79987|30383)$/;
const noJoints = hers.filter((i) => !JOINT.test(i.catalogId ?? ""));
const ask = (idea: string, size: "S" | "M" | "L", items: InventoryItem[] = hers) => requestMessage({ request: idea, size, mode: "mine", items });
const dragon = "a dragon with a long bendy neck and tail";
const mech = "a ninja mech with arms";
const pairsAsked = (r: string) => Number(r.match(/at least (\d+) snapped joint pairs/i)?.[1] ?? 0);

describe("Large builds use the Forest Fang Dragon as their template", () => {
  it("Large asks for 150 to 200 parts", () => {
    for (const idea of [dragon, mech, "a big fire station"]) expect(ask(idea, "L")).toMatch(/between 150 and 200 parts/);
  });

  it("Large does not invite fewer parts (a live run came back with 53)", () => {
    for (const idea of [dragon, mech, "a big fire station"]) expect(ask(idea, "L")).not.toMatch(/fewer/i);
  });

  it("Small and Medium ranges are unchanged", () => {
    expect(ask(dragon, "S")).toMatch(/between 12 and 35 parts/);
    expect(ask(dragon, "M")).toMatch(/between 30 and 90 parts/);
  });

  it("a Large creature request describes the dragon's structure with a part budget per section", () => {
    const r = ask(dragon, "L");
    expect(r).toContain("Forest Fang Dragon");
    expect(r).toMatch(/193/);
    for (const section of [/body/i, /neck/i, /tail/i, /hip/i, /knee/i, /wing/i, /head/i]) expect(r).toMatch(section);
    for (const section of ["body", "neck", "tail", "leg", "wing", "head"]) {
      expect(r, section).toMatch(new RegExp(`${section}[^\\n]{0,60}?~?\\d+`, "i"));
    }
    expect(r).toMatch(/segment/i);
  });

  it("a Large dragon request gives shape guidance so it doesn't come out flat", () => {
    const r = ask(dragon, "L");
    expect(r).toMatch(/body 4-6 studs wide/i);
    expect(r).toMatch(/legs[^\n]{0,40}lift the body[^\n]{0,30}off the ground/i);
    expect(r).toMatch(/neck[^\n]{0,20}rises up/i);
    expect(r).toMatch(/jaw, horns and teeth/i);
    expect(r).toMatch(/wings spread wide/i);
    for (const size of ["S", "M"] as const) expect(ask(dragon, size)).not.toMatch(/studs wide|spread wide/i);
  });

  it("Large creatures and mechs must use plenty of snapped joint pairs", () => {
    for (const idea of [dragon, mech]) {
      const last = ask(idea, "L").trim().split("\n").pop()!;
      expect(last).toMatch(/MUST/);
      expect(pairsAsked(last), idea).toBeGreaterThanOrEqual(8);
    }
  });

  it("Small and Medium keep the light joint nudge and no dragon template", () => {
    for (const size of ["S", "M"] as const) {
      const r = ask(dragon, size);
      expect(pairsAsked(r)).toBe(2);
      expect(r).not.toContain("Forest Fang Dragon");
    }
  });

  it("no template or joint talk when he owns no joint pieces", () => {
    const r = ask(dragon, "L", noJoints);
    expect(r).not.toContain("Forest Fang Dragon");
    expect(r).not.toMatch(/joint|snap|socket/i);
  });

  it("does not paste a parts list: the Large request stays lean", () => {
    expect(SYSTEM_PROMPT.length + ask(dragon, "L").length).toBeLessThanOrEqual(17500);
  });

  it("the checker and step planner accept a dragon-sized build", () => {
    expect(Math.ceil(SIZE_RANGES.L.max * 1.15)).toBeGreaterThanOrEqual(200);
    expect(Math.ceil(193 / SIZE_RANGES.L.perStep)).toBeLessThanOrEqual(50);
  });
});
