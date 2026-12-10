import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mail = vi.hoisted(() => {
  const sendMail = vi.fn(async () => ({ messageId: "m1" }));
  const createTransport = vi.fn(() => ({ sendMail }));
  return { sendMail, createTransport };
});
vi.mock("nodemailer", () => ({ default: { createTransport: mail.createTransport }, createTransport: mail.createTransport }));

import { sendEmail } from "../lib/jobs/email";

const msg = { to: "kid@example.com", subject: "Your build is ready", html: "<p>hi</p>", text: "hi" };
const env = { GMAIL_USER: "jasmineplows@gmail.com", GMAIL_APP_PASSWORD: "app-pass-test" };

describe("Gmail email", () => {
  beforeEach(() => {
    mail.sendMail.mockClear();
    mail.createTransport.mockClear();
  });

  it("skips and logs when the Gmail settings are missing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    for (const e of [{}, { GMAIL_USER: env.GMAIL_USER }, { GMAIL_APP_PASSWORD: env.GMAIL_APP_PASSWORD }]) await sendEmail(msg, e);
    expect(mail.createTransport).not.toHaveBeenCalled();
    expect(mail.sendMail).not.toHaveBeenCalled();
    expect(warn.mock.calls.length + log.mock.calls.length).toBeGreaterThanOrEqual(3);
    warn.mockRestore();
    log.mockRestore();
  });

  it("sends through Gmail SMTP on port 465 with TLS, from Brick Buddy <GMAIL_USER> to the typed address", async () => {
    await sendEmail(msg, env);
    expect(mail.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: env.GMAIL_USER, pass: env.GMAIL_APP_PASSWORD } }),
    );
    expect(mail.sendMail).toHaveBeenCalledTimes(1);
    expect(mail.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ from: "Brick Buddy <jasmineplows@gmail.com>", to: "kid@example.com", subject: msg.subject, html: msg.html, text: msg.text }),
    );
  });

  it("a failed send is logged, never thrown", async () => {
    mail.sendMail.mockRejectedValueOnce(new Error("535 auth failed"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(sendEmail(msg, env)).resolves.toBeUndefined();
    expect(err).toHaveBeenCalled();
    expect(JSON.stringify(err.mock.calls)).not.toContain(env.GMAIL_APP_PASSWORD);
    err.mockRestore();
  });

  it("no Resend code, settings or docs are left", () => {
    for (const f of ["lib/jobs/email.ts", "README.md", ".env.example", "package.json"]) {
      expect(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"), f).not.toMatch(/resend/i);
    }
    const example = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
    expect(example).toMatch(/^GMAIL_USER=\s*$/m);
    expect(example).toMatch(/^GMAIL_APP_PASSWORD=\s*$/m);
  });
});
