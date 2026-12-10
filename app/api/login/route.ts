import { NextResponse } from "next/server";
import { AUTH_COOKIE, checkPasscode, sessionToken } from "@/lib/auth";

export async function POST(request: Request) {
  const { passcode } = (await request.json().catch(() => ({}))) as { passcode?: string };
  // Slow down guessing.
  await new Promise((r) => setTimeout(r, 600));
  if (!passcode || !(await checkPasscode(passcode))) {
    return NextResponse.json({ error: "That's not the passcode." }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(AUTH_COOKIE, await sessionToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  return res;
}
