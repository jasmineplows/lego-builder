import { describe, expect, it, vi } from "vitest";
import { sendEmail } from "../lib/jobs/email";

const msg = { to: "kid@example.com", subject: "Your build is ready", html: "<p>hi</p>", text: "hi" };

describe("Resend email", () => {
  it("skips and logs when RESEND_API_KEY is missing", async () => {
    const f = vi.fn();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await sendEmail(msg, {}, f as unknown as typeof fetch);
    expect(f).not.toHaveBeenCalled();
    expect(log.mock.calls.length + warn.mock.calls.length).toBeGreaterThan(0);
    log.mockRestore();
    warn.mockRestore();
  });

  it("posts to the Resend API with the key, default sender and recipient", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ id: "e1" }), { status: 200 }));
    await sendEmail(msg, { RESEND_API_KEY: "test-key" }, f as unknown as typeof fetch);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer test-key");
    const body = JSON.parse(init.body as string);
    expect(body.from).toMatch(/onboarding@resend\.dev/);
    expect(JSON.stringify(body.to)).toContain("kid@example.com");
    expect(body.subject).toBe("Your build is ready");
  });

  it("uses RESEND_FROM when set", async () => {
    const f = vi.fn(async () => new Response("{}", { status: 200 }));
    await sendEmail(msg, { RESEND_API_KEY: "k", RESEND_FROM: "Brick Buddy <bb@example.com>" }, f as unknown as typeof fetch);
    expect(JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).from).toBe("Brick Buddy <bb@example.com>");
  });
});
