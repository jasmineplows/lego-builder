import nodemailer from "nodemailer";

export type EmailMessage = { to: string; subject: string; html: string; text: string };

/** Sends through Gmail SMTP. Never throws: the job page still shows the result if mail fails. */
export async function sendEmail(msg: EmailMessage, env: Record<string, string | undefined> = process.env): Promise<void> {
  const user = env.GMAIL_USER;
  const pass = env.GMAIL_APP_PASSWORD;
  if (!user || !pass) {
    console.warn("email-skipped", JSON.stringify({ reason: "no GMAIL_USER or GMAIL_APP_PASSWORD" }));
    return;
  }
  try {
    const transport = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass } });
    await transport.sendMail({ from: `Brick Buddy <${user}>`, to: msg.to, subject: msg.subject, html: msg.html, text: msg.text });
  } catch (e) {
    const err = e as { name?: string; code?: string };
    console.error("email-failed", JSON.stringify({ error: err.name, code: err.code }));
  }
}
