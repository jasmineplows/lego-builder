import type { EmailMessage } from "./email";

type ApiErrorLike = { status?: number; type?: string; message?: string; error?: ApiErrorLike };

export function isOutOfCredit(e: unknown): boolean {
  const err = e as ApiErrorLike | null | undefined;
  if (!err) return false;
  if (err.status === 402) return true;
  const nodes = [err, err.error, err.error?.error];
  if (nodes.some((n) => n?.type === "billing_error")) return true;
  return (err.status === undefined || err.status === 400) && nodes.some((n) => /credit balance/i.test(n?.message ?? ""));
}

export async function alertOutOfCredit({ claim, sendEmail }: { claim(): Promise<boolean>; sendEmail(msg: EmailMessage): Promise<void> }): Promise<void> {
  if (!(await claim())) return;
  const body = "Brick Buddy builds are failing because the Claude account is out of credit. Players are not told, and builds keep retrying for up to 48 hours. Once another $5 of credit is added, they finish on their own.";
  await sendEmail({
    to: "jasmineplows@gmail.com",
    subject: "Brick Buddy is out of Claude credit",
    text: body,
    html: `<p>${body}</p>`,
  });
}
