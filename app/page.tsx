"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import BuildingAnimation from "@/components/BuildingAnimation";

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

export default function Home() {
  const router = useRouter();
  const [idea, setIdea] = useState("");
  const [size, setSize] = useState<"S" | "M" | "L">("S");
  const [mode, setMode] = useState<"mine" | "dream">("mine");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function build() {
    if (!idea.trim()) return;
    setError(null);
    setStatus("Getting my thinking cap on…");
    try {
      const res = await fetch("/api/design", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request: idea, size, mode }),
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Something went wrong.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const ev = JSON.parse(line);
          if (ev.type === "status") setStatus(ev.message);
          if (ev.type === "error") throw new Error(ev.message);
          if (ev.type === "done") {
            router.push(`/build/${ev.id}`);
            return;
          }
        }
      }
      throw new Error("The builder stopped before finishing. Let's try again!");
    } catch (e) {
      setStatus(null);
      setError((e as Error).message);
    }
  }

  if (status) {
    return (
      <div className="flex flex-col items-center justify-center gap-6 py-16 text-center">
        <BuildingAnimation />
        <p className="text-3xl font-black">Building {idea.trim()}!</p>
        <p className="text-xl text-slate-600" aria-live="polite">{status}</p>
        <p className="text-sm text-slate-500">Big builds can take a couple of minutes.</p>
        <p className="text-sm text-slate-500">Please keep this page open and your screen awake until your build is ready!</p>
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

      {error && <p className="card bg-red-50 text-xl font-bold text-red-700" role="alert">{error}</p>}

      <button onClick={build} disabled={!idea.trim()} className="kid-button bg-brick-red text-white text-3xl py-6">
        Build it! 🚀
      </button>
    </div>
  );
}
