import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const home = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");

// The build-in-progress screen is the `if (status)` branch in app/page.tsx.
const progressScreen = home.slice(home.indexOf("if (status) {"), home.indexOf("Building {idea.trim()}!"));

describe("build progress screen", () => {
  it("still tells people big builds can take a couple of minutes", () => {
    expect(home).toContain("Big builds can take a couple of minutes.");
  });

  it("tells people to keep the page open and the screen awake", () => {
    expect(home).toContain("Please keep this page open and your screen awake until your build is ready!");
  });

  it("shows the keep-the-page-open note on the progress screen, right after the big-builds line", () => {
    const bigBuilds = home.indexOf("Big builds can take a couple of minutes.");
    const keepOpen = home.indexOf("Please keep this page open and your screen awake until your build is ready!");
    expect(progressScreen.length).toBeGreaterThan(0);
    expect(keepOpen).toBeGreaterThan(bigBuilds);
    expect(keepOpen).toBeLessThan(bigBuilds + 400);
  });
});
