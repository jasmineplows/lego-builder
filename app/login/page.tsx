"use client";

import { useState } from "react";
import { Logo } from "@/components/NavBar";

export default function LoginPage() {
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passcode }) });
    setBusy(false);
    if (res.ok) {
      const next = new URLSearchParams(window.location.search).get("next") ?? "/";
      window.location.href = next.startsWith("/") && !next.startsWith("//") ? next : "/";
    } else setError((await res.json().catch(() => ({}))).error ?? "That didn't work.");
  }

  return (
    <form onSubmit={submit} className="mx-auto mt-16 flex max-w-sm flex-col items-center gap-4 card">
      <Logo size={80} />
      <h1 className="text-3xl font-black">Brick Buddy</h1>
      <p className="text-center text-slate-600">Ask a grown-up to type the family passcode.</p>
      <input
        type="password"
        value={passcode}
        onChange={(e) => setPasscode(e.target.value)}
        autoFocus
        className="w-full rounded-2xl border-4 border-brick-blue/30 p-3 text-center text-2xl focus:border-brick-blue focus:outline-none"
        aria-label="Family passcode"
      />
      {error && <p className="font-bold text-red-700">{error}</p>}
      <button disabled={busy || !passcode} className="kid-button w-full bg-brick-red text-white">{busy ? "Checking…" : "Let's go!"}</button>
    </form>
  );
}
