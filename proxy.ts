import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, isValidSession } from "@/lib/auth";

// Everything except the login page, the login API, the QStash tick (signature-checked), the admin API (bearer token) and static assets needs the family passcode.
export async function proxy(request: NextRequest) {
  if (await isValidSession(request.cookies.get(AUTH_COOKIE)?.value)) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Please enter the family passcode." }, { status: 401 });
  }
  const url = new URL("/login", request.url);
  url.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!login|api/login|api/jobs/tick|api/admin|_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
