import Anthropic from "@anthropic-ai/sdk";
import { Receiver } from "@upstash/qstash";
import { claimCreditAlert, getJob, saveBuild, saveJob } from "@/lib/store";
import { alertOutOfCredit } from "@/lib/jobs/credit";
import { enqueueTick } from "@/lib/jobs/queue";
import { sendEmail } from "@/lib/jobs/email";
import { appUrlFor } from "@/lib/jobs/app-url";
import { tick } from "@/lib/jobs/tick";
import { renderViews } from "@/lib/render/raster";

export const maxDuration = 60;

// Called by QStash only (not behind the family passcode): the Upstash-Signature check comes first.
export async function POST(request: Request) {
  const signature = request.headers.get("upstash-signature");
  const body = await request.text();
  const appUrl = appUrlFor(request);
  try {
    if (!signature) throw new Error("missing signature");
    const receiver = new Receiver({
      currentSigningKey: process.env.QSTASH_CURRENT_SIGNING_KEY,
      nextSigningKey: process.env.QSTASH_NEXT_SIGNING_KEY,
      devMode: false,
    });
    const { pathname, search } = new URL(request.url);
    await receiver.verify({ signature, body, url: process.env.APP_URL ? `${appUrl}${pathname}${search}` : undefined });
  } catch {
    return Response.json({ error: "Bad signature" }, { status: 401 });
  }

  const { id, seq } = JSON.parse(body) as { id?: unknown; seq?: unknown };
  if (typeof id !== "string" || typeof seq !== "number") return Response.json({ error: "Bad tick" }, { status: 400 });

  const client = new Anthropic();
  try {
    await tick(
      { id, seq },
      {
        getJob,
        saveJob,
        saveBuild,
        batches: client.beta.messages.batches,
        enqueue: (t) => enqueueTick(t, appUrl),
        sendEmail: (msg) => sendEmail(msg),
        alertOutOfCredit: () => alertOutOfCredit({ claim: claimCreditAlert, sendEmail }),
        render: renderViews,
        now: Date.now,
        appUrl,
      },
    );
  } catch (e) {
    console.error("job-tick-error", JSON.stringify({ id, seq, error: (e as Error).name, status: (e as { status?: number }).status ?? 0 }));
    return Response.json({ error: "Tick failed" }, { status: 500 });
  }
  return Response.json({ ok: true });
}
