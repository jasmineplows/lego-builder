import { createHash, timingSafeEqual } from "node:crypto";

const digest = (s: string) => createHash("sha256").update(s).digest();

/** Returns a 401 response unless the request carries `Authorization: Bearer <FEEDBACK_ADMIN_TOKEN>`. */
export function requireAdmin(request: Request): Response | null {
  const expected = process.env.FEEDBACK_ADMIN_TOKEN;
  const given = /^Bearer (.*)$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (expected && given !== undefined && timingSafeEqual(digest(given), digest(expected))) return null;
  return Response.json({ error: "Unauthorized" }, { status: 401 });
}
