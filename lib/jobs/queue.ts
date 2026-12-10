import { Client } from "@upstash/qstash";

export async function enqueueTick({ id, seq, delaySeconds }: { id: string; seq: number; delaySeconds: number }, appUrl: string): Promise<void> {
  const token = process.env.QSTASH_TOKEN;
  if (!token) throw new Error("QSTASH_TOKEN is not set");
  await new Client({ token }).publishJSON({
    url: `${appUrl}/api/jobs/tick?id=${encodeURIComponent(id)}&seq=${seq}`,
    body: { id, seq },
    delay: delaySeconds,
    deduplicationId: `${id}-${seq}`,
  });
}
