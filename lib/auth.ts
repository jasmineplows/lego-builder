// Family passcode: one shared passcode, exchanged for a signed cookie.
// Works in the proxy (Web Crypto) and in route handlers.

export const AUTH_COOKIE = "bb_family";

export function authEnabled(): boolean {
  return !!process.env.FAMILY_PASSCODE;
}

async function hmac(message: string): Promise<string> {
  const secret = (process.env.SESSION_SECRET ?? "") + "|" + (process.env.FAMILY_PASSCODE ?? "");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The cookie value for a signed-in family device. Changing the passcode signs everyone out. */
export async function sessionToken(): Promise<string> {
  return hmac("family-session-v1");
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function isValidSession(cookie: string | undefined): Promise<boolean> {
  if (!authEnabled()) return true;
  if (!cookie) return false;
  return safeEqual(cookie, await sessionToken());
}

export async function checkPasscode(input: string): Promise<boolean> {
  const expected = process.env.FAMILY_PASSCODE ?? "";
  // Compare HMACs so the comparison is constant-length.
  return safeEqual(await hmac("pass:" + input.trim().toLowerCase()), await hmac("pass:" + expected.trim().toLowerCase()));
}
