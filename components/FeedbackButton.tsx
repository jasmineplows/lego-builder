"use client";

import { useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";

const EMAIL_KEY = "bb-email";

const FIELD = "mt-1 w-full rounded-2xl border-2 border-slate-300 p-2 font-normal";

export default function FeedbackButton() {
  const path = usePathname();
  const savedEmail = useSyncExternalStore(
    () => () => {},
    () => localStorage.getItem(EMAIL_KEY) ?? "",
    () => "",
  );
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [typedLink, setTypedLink] = useState<string | null>(null);
  const [typedEmail, setTypedEmail] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (path === "/login" || path.startsWith("/print")) return null;

  const link = typedLink ?? (open && path.startsWith("/build/") ? window.location.href : "");
  const email = typedEmail ?? savedEmail;

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSending(true);
    try {
      localStorage.setItem(EMAIL_KEY, email.trim());
      const buildId = link.match(/\/build\/([^/?#\s]+)/)?.[1];
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, email: email.trim(), page: path, buildId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Something went wrong.");
      setDone(true);
      setMessage("");
      setTypedLink(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  function close() {
    setOpen(false);
    setDone(false);
    setError(null);
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="no-print kid-button fixed bottom-4 right-4 z-50 bg-brick-blue text-white">
        💬 Feedback
      </button>
    );
  }

  return (
    <div className="no-print card fixed bottom-4 right-4 z-50 w-[min(24rem,calc(100vw-2rem))]">
      {done ? (
        <div className="flex flex-col gap-3">
          <p className="text-2xl font-black">Thank you! 🎉</p>
          <p>We got your note and will take a look.</p>
          <button onClick={close} className="kid-button bg-brick-blue text-white">Close</button>
        </div>
      ) : (
        <form onSubmit={send} className="flex flex-col gap-3">
          <label className="font-bold">
            What happened?
            <textarea required maxLength={2000} rows={4} value={message} onChange={(e) => setMessage(e.target.value)} className={FIELD} />
          </label>
          <label className="font-bold">
            Build link (optional)
            <input type="text" value={link} onChange={(e) => setTypedLink(e.target.value)} className={FIELD} />
          </label>
          <label className="font-bold">
            A grown-up&apos;s email
            <input type="email" required value={email} onChange={(e) => setTypedEmail(e.target.value)} className={FIELD} />
          </label>
          {error && <p className="font-bold text-brick-red">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={sending} className="kid-button bg-brick-blue text-white">
              {sending ? "Sending..." : "Send"}
            </button>
            <button type="button" onClick={close} className="kid-button bg-white">Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}
