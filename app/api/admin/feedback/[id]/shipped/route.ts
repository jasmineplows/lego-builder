import { requireAdmin } from "@/lib/admin-auth";
import { sendEmail } from "@/lib/jobs/email";
import { appUrlFor } from "@/lib/jobs/app-url";
import { getFeedback, saveFeedback } from "@/lib/store";

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const { id } = await params;
  const entry = await getFeedback(id);
  if (!entry) return Response.json({ error: "Not found" }, { status: 404 });
  if (entry.status === "shipped") return Response.json({ id, status: "shipped", emailed: false });

  const body = (await request.json().catch(() => ({}))) as { prUrl?: unknown; summary?: unknown };
  const prUrl = typeof body.prUrl === "string" ? body.prUrl : undefined;
  const summary = typeof body.summary === "string" && body.summary.trim() ? body.summary.trim() : undefined;
  await saveFeedback({ ...entry, status: "shipped", shippedAt: new Date().toISOString(), prUrl, summary });

  const quote = entry.message.length > 80 ? `${entry.message.slice(0, 80)}...` : entry.message;
  const link = appUrlFor(request);
  await sendEmail({
    to: entry.email,
    subject: "Your Brick Buddy feedback is fixed!",
    text: `Thanks for telling us: "${quote}"\n\nWe fixed it, and it's live now!${summary ? `\n\n${summary}` : ""}\n\nTry it here: ${link}`,
    html: `<p>Thanks for telling us: &ldquo;${escapeHtml(quote)}&rdquo;</p><p>We fixed it, and it's live now!</p>${summary ? `<p>${escapeHtml(summary)}</p>` : ""}<p><a href="${escapeHtml(link)}">Try it here</a></p>`,
  });
  return Response.json({ id, status: "shipped", emailed: true });
}
