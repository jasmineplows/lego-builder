import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync(new URL("../app/build/[id]/page.tsx", import.meta.url), "utf8");

describe("builders can skip to any step", () => {
  it("the step screen has a labelled 'Go to step' picker listing every step", () => {
    expect(page).toMatch(/<select[^>]*aria-label="Go to step"/);
    expect(page).toMatch(/build\.steps\.map\(/);
  });

  it("picking a step jumps straight to it", () => {
    expect(page).toMatch(/onChange=\{\(e\) => setStep\(Number\(e\.target\.value\)\)\}/);
  });
});
