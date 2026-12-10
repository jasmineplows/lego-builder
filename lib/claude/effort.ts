// Thinking effort for design calls (Opus 5.5, adaptive thinking). "high" spent ~73 s thinking on a Small
// build and a Large one hit the 300 s limit. Fix rounds only repair the listed errors, so they think least.
export function designEffort(size: "S" | "M" | "L", attempt: number): "low" | "medium" {
  if (attempt >= 2) return "low";
  return size === "S" ? "medium" : "low";
}
