"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";

const IDEAS = [
  { emoji: "🐉", text: "a dragon" },
  { emoji: "🚒", text: "a fire truck" },
  { emoji: "🚀", text: "a rocket ship" },
  { emoji: "🏰", text: "a castle tower" },
  { emoji: "🦖", text: "a dinosaur" },
  { emoji: "🏠", text: "a house" },
  { emoji: "🚗", text: "a race car" },
  { emoji: "🤖", text: "a robot" },
];

const SIZES = [
  { id: "S", label: "Small", hint: "quick build", emoji: "🐭" },
  { id: "M", label: "Medium", hint: "a bit longer", emoji: "🐶" },
  { id: "L", label: "Large", hint: "big project", emoji: "🐘" },
] as const;

const EMAIL_KEY = "bb-email";

export default function Home() {
  const [idea, setIdea] = useState("");
  const [size, setSize] = useState<"S" | "M" | "L">("S");
  const [mode, setMode] = useState<"mine" | "dream">("mine");
  const savedEmail = useSyncExternalStore(
    () => () => {},
    () => localStorage.getItem(EMAIL_KEY) ?? "",
    () => "",
  );
  const [typedEmail, setTypedEmail] = useState<string | null>(null);
  const email = typedEmail ?? savedEmail;
  const [sending, setSending] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function build() {
    if (!idea.trim() || !email.trim()) return;
    setError(null);
    setSending(true);
    try {
      localStorage.setItem(EMAIL_KEY, email.trim());
      const res = await fetch("/api/design", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request: idea, size, mode, email: email.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.id) throw new Error(data.error ?? "Something went wrong.");
      setJobId(data.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  if (jobId) {
    return (
      <div className="card flex flex-col items-center gap-4 py-12 text-center">
        <p className="text-3xl font-black">Building {idea.trim()}! 🧱</p>
        <p className="text-xl">We&apos;ll email you at <b>{email.trim()}</b> when it&apos;s ready.</p>
        <p className="text-slate-600">Big builds can take a while. You can close this page.</p>
        <Link href={`/job/${jobId}`} className="kid-button bg-brick-blue text-white">See how it&apos;s going</Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="card">
        <label htmlFor="idea" className="block text-3xl font-black mb-3">
          What do you want to build? 🤔
        </label>
        <textarea
          id="idea"
          value={idea}
          onChange={(e) => setIdea(e.target.value)}
          placeholder="A blue dragon with big wings…"
          rows={2}
          maxLength={300}
          className="w-full rounded-2xl border-4 border-brick-blue/30 bg-sky/50 p-4 text-2xl font-bold focus:border-brick-blue focus:outline-none"
        />
        <div className="mt-4 flex flex-wrap gap-2">
          {IDEAS.map((i) => (
            <button
              key={i.text}
              onClick={() => setIdea(i.text)}
              className="rounded-full bg-sky px-4 py-2 text-lg font-bold ring-2 ring-brick-blue/20 hover:ring-brick-blue"
            >
              <span aria-hidden>{i.emoji}</span> {i.text.replace(/^an? /, "")}
            </button>
          ))}
        </div>
      </section>

      <section className="card">
        <h2 className="text-2xl font-black mb-3">How big?</h2>
        <div className="grid grid-cols-3 gap-3">
          {SIZES.map((s) => (
            <button
              key={s.id}
              onClick={() => setSize(s.id)}
              aria-pressed={size === s.id}
              className={`rounded-3xl p-4 text-center ring-4 transition ${size === s.id ? "bg-brick-yellow ring-[#1d2733]" : "bg-sky ring-transparent hover:ring-brick-yellow"}`}
            >
              <div className="text-4xl" aria-hidden>{s.emoji}</div>
              <div className="text-xl font-black">{s.label}</div>
              <div className="text-sm text-slate-600">{s.hint}</div>
            </button>
          ))}
        </div>
      </section>

      <section className="card">
        <h2 className="text-2xl font-black mb-3">Which bricks?</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            onClick={() => setMode("mine")}
            aria-pressed={mode === "mine"}
            className={`rounded-3xl p-4 text-left ring-4 ${mode === "mine" ? "bg-brick-green text-white ring-[#1d2733]" : "bg-sky ring-transparent hover:ring-brick-green"}`}
          >
            <div className="text-xl font-black">🧱 Use my bricks</div>
            <div className={`text-sm ${mode === "mine" ? "text-white/90" : "text-slate-600"}`}>Only bricks you have. You can build it right now!</div>
          </button>
          <button
            onClick={() => setMode("dream")}
            aria-pressed={mode === "dream"}
            className={`rounded-3xl p-4 text-left ring-4 ${mode === "dream" ? "bg-[#7b3fe4] text-white ring-[#1d2733]" : "bg-sky ring-transparent hover:ring-[#7b3fe4]"}`}
          >
            <div className="text-xl font-black">✨ Dream big</div>
            <div className={`text-sm ${mode === "dream" ? "text-white/90" : "text-slate-600"}`}>The best version, plus a list of bricks you&apos;d still need.</div>
          </button>
        </div>
      </section>

      <section className="card">
        <label htmlFor="email" className="block text-2xl font-black mb-1">Where should we send it?</label>
        <p className="text-sm text-slate-600 mb-3">A grown-up&apos;s email. We&apos;ll send a link when the build is ready.</p>
        <input
          id="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setTypedEmail(e.target.value)}
          placeholder="grown-up@example.com"
          className="w-full rounded-2xl border-4 border-brick-blue/30 bg-sky/50 p-3 text-xl font-bold focus:border-brick-blue focus:outline-none"
        />
      </section>

      {error && <p className="card bg-red-50 text-xl font-bold text-red-700" role="alert">{error}</p>}

      <button onClick={build} disabled={!idea.trim() || !email.trim() || sending} className="kid-button bg-brick-red text-white text-3xl py-6">
        {sending ? "Sending…" : "Build it! 🚀"}
      </button>
    </div>
  );
}
