export type EmailMessage = { to: string; subject: string; html: string; text: string };

/** Sends through Resend. Never throws: the job page still shows the result if mail fails. */
export async function sendEmail(msg: EmailMessage, env: Record<string, string | undefined> = process.env, fetchImpl: typeof fetch = fetch): Promise<void> {
  const key = env.RESEND_API_KEY;
  if (!key) {
    console.warn("email-skipped", JSON.stringify({ reason: "no RESEND_API_KEY" }));
    return;
  }
  try {
    const res = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.RESEND_FROM || "Brick Buddy <onboarding@resend.dev>", to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text }),
    });
    if (!res.ok) console.error("email-failed", JSON.stringify({ status: res.status }));
  } catch (e) {
    console.error("email-failed", JSON.stringify({ error: (e as Error).name }));
  }
}
