import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const home = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
const jobPage = readFileSync(new URL("../app/job/[id]/page.tsx", import.meta.url), "utf8");

describe("builds run in the background and arrive by email", () => {
  it("asks for an email address and remembers it on this device", () => {
    expect(home).toMatch(/type="email"/);
    expect(home).toMatch(/localStorage\.getItem/);
    expect(home).toMatch(/localStorage\.setItem/);
  });

  it("after sending, says it will email and links to the job page", () => {
    expect(home).toContain("We&apos;ll email you at");
    expect(home).toContain("/job/${jobId}");
  });

  it("no longer asks people to keep the page open or the screen awake", () => {
    expect(home).not.toMatch(/keep this page open|screen awake/i);
    expect(home).not.toMatch(/getReader|wakeLock/);
  });

  it("the job page polls the status API, opens the build when done, and offers a try-again link on failure", () => {
    expect(jobPage).toContain("/api/jobs/${id}");
    expect(jobPage).toContain("/build/${j.buildId}");
    expect(jobPage).toMatch(/Try again/);
    expect(jobPage).toMatch(/href="\/"/);
  });
});
