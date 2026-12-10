import { randomUUID } from "node:crypto";
import { saveFeedback, type FeedbackEntry } from "@/lib/store";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const message = typeof body.message === "string" ? body.message.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim() : "";
  const { page, buildId } = body;
  if (!message || message.length > 2000) return Response.json({ error: "Tell us what happened (up to 2000 letters)." }, { status: 400 });
  if (email.length > 254 || !EMAIL.test(email)) return Response.json({ error: "Please type a grown-up's email address." }, { status: 400 });
  if (typeof page !== "string" || page.length > 300) return Response.json({ error: "Bad page." }, { status: 400 });
  if (buildId !== undefined && (typeof buildId !== "string" || buildId.length > 100)) return Response.json({ error: "Bad build link." }, { status: 400 });

  const entry: FeedbackEntry = { id: randomUUID(), createdAt: new Date().toISOString(), message, email, page, ...(buildId ? { buildId } : {}), status: "new" };
  await saveFeedback(entry);
  return Response.json({ id: entry.id });
}
