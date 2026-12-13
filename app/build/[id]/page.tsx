"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import BrickViewer from "@/components/ViewerClient";
import PartsCallout from "@/components/PartsCallout";
import type { Build } from "@/lib/geometry/model";
import { solvePoses } from "@/lib/geometry/pose";
import { poseNotes, snapNotes } from "@/lib/geometry/snapnotes";
import { validateBuild } from "@/lib/geometry/validate";
import { thumbnail } from "@/lib/render/snapshot";

/** Mates (not stored in builds, recomputed: cheap, and works for old builds) and the posed shape, if it has poses. */
function analyse(b: Build) {
  const v = validateBuild(b.parts, { inventory: [], mode: "dream" });
  const posed = b.poses?.length ? solvePoses(b.parts, b.poses, v) : null;
  return { mates: v.mates, transforms: posed?.transforms, poseLines: posed ? poseNotes(b.parts, b.poses!, posed.moving) : [] };
}

export default function BuildPage() {
  const { id } = useParams<{ id: string }>();
  const [build, setBuild] = useState<Build | null>(null);
  const [error, setError] = useState<string | null>(null);
  // -1 = overview, 0..n-1 = steps, then "Now pose it!" (only with poses), then finished
  const [step, setStep] = useState(-1);

  useEffect(() => {
    fetch(`/api/builds/${id}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("I couldn't find that build."))))
      .then((b: Build) => {
        setBuild(b);
        if (!b.thumbnail) {
          // Save a little picture for the My Builds gallery.
          setTimeout(() => {
            try {
              const thumb = thumbnail(b.parts, analyse(b).transforms);
              fetch(`/api/builds/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ thumbnail: thumb }) });
            } catch {
              /* no WebGL: skip the thumbnail */
            }
          }, 300);
        }
      })
      .catch((e) => setError(e.message));
  }, [id]);

  const n = build?.steps.length ?? 0;
  const stepIndexOf = useMemo(() => {
    const m = new Map<number, number>();
    build?.steps.forEach((s, k) => s.parts.forEach((i) => m.set(i, k)));
    return m;
  }, [build]);

  const { mates, transforms, poseLines } = useMemo(() => (build ? analyse(build) : { mates: [], transforms: undefined, poseLines: [] }), [build]);
  const finished = n + (transforms ? 1 : 0);
  const notes = useMemo(
    () => (build && step >= 0 && step < n ? snapNotes(build.parts, mates, build.steps, step) : []),
    [build, mates, step, n],
  );
  const snaps = useMemo(() => notes.map((x) => ({ part: x.part, vec: x.vec })), [notes]);

  const styleOf = useCallback(
    (i: number) => {
      if (step < 0 || step >= n) return "normal" as const;
      const k = stepIndexOf.get(i) ?? 0;
      return k < step ? ("faded" as const) : k === step ? ("new" as const) : ("hidden" as const);
    },
    [step, n, stepIndexOf],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (step < 0) return;
      if (e.key === "ArrowRight") setStep((s) => Math.min(finished, s + 1));
      if (e.key === "ArrowLeft") setStep((s) => Math.max(0, s - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, finished]);

  if (error) return <p className="card text-xl font-bold">{error} <Link className="underline" href="/">Make a new one</Link></p>;
  if (!build) return <div className="h-[60vh] animate-pulse rounded-3xl bg-white/60" />;

  const current = step >= 0 && step < n ? build.steps[step].parts.map((i) => build.parts[i]) : [];

  // ---------- Overview ----------
  if (step < 0) {
    return (
      <div className="flex flex-col gap-4">
        <div className="card">
          <h1 className="text-4xl font-black">{build.title}</h1>
          <p className="mt-1 text-xl text-slate-700">{build.description}</p>
          <p className="mt-2 text-sm text-slate-500">
            {build.parts.length} pieces · {n} steps · {build.mode === "mine" ? "uses only your bricks" : "dream version"}
          </p>
        </div>
        <BrickViewer parts={build.parts} transforms={transforms} className="h-[55vh] min-h-80 w-full overflow-hidden rounded-3xl bg-white shadow-sm" />
        <p className="text-center text-slate-500 no-print">👆 Drag to spin it around. Pinch or scroll to zoom.</p>
        {build.shortfall.length > 0 && (
          <div className="card">
            <h2 className="text-2xl font-black">Bricks you still need ✨</h2>
            <p className="text-slate-600 mb-3">This dream version needs a few bricks you don&apos;t have yet:</p>
            <ul className="grid gap-1 sm:grid-cols-2">
              {build.shortfall.map((s) => (
                <li key={`${s.part}|${s.color}`} className="rounded-xl bg-sky px-3 py-2">
                  <b>{s.need - s.have} ×</b> {s.color} {s.name} <span className="text-xs text-slate-500">(part {s.part}, you have {s.have})</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <button onClick={() => setStep(0)} className="kid-button bg-brick-green text-white sm:col-span-2 text-3xl">
            Let&apos;s build it! 🧱
          </button>
          <Link href={`/print/${build.id}`} className="kid-button bg-white text-center text-[#1d2733]">
            🖨️ Print guide
          </Link>
        </div>
      </div>
    );
  }

  // ---------- Now pose it! ----------
  if (step === n && transforms) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-center text-5xl font-black">Now pose it! 🦖</h1>
        <div className="grid gap-4 md:grid-cols-[1fr_280px]">
          <BrickViewer parts={build.parts} transforms={transforms} className="h-[52vh] min-h-72 w-full overflow-hidden rounded-3xl bg-white shadow-sm" />
          <div className="card">
            <ul className="flex flex-col gap-2">
              {poseLines.map((line, k) => (
                <li key={k} className="text-xl font-bold leading-snug">🤸 {line}</li>
              ))}
            </ul>
            <p className="mt-4 text-slate-600">Gently bend the joints until your model looks like this.</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <button onClick={() => setStep(n - 1)} className="kid-button bg-white text-[#1d2733] text-3xl">⬅️ Back</button>
          <button onClick={() => setStep(finished)} className="kid-button bg-brick-blue text-white text-3xl">Done! 🎉</button>
        </div>
      </div>
    );
  }

  // ---------- Finished ----------
  if (step >= n) {
    return (
      <div className="flex flex-col gap-4 text-center">
        <h1 className="text-5xl font-black">Ta-da! 🎉</h1>
        <p className="text-2xl">You built {build.title}!</p>
        <BrickViewer parts={build.parts} transforms={transforms} className="h-[55vh] min-h-80 w-full overflow-hidden rounded-3xl bg-white shadow-sm" />
        <div className="grid gap-3 sm:grid-cols-2">
          <button onClick={() => setStep(finished - 1)} className="kid-button bg-white text-[#1d2733]">⬅️ Back</button>
          <Link href="/" className="kid-button bg-brick-red text-white">Build something new! 🚀</Link>
        </div>
      </div>
    );
  }

  // ---------- Steps ----------
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <button onClick={() => setStep(-1)} className="rounded-2xl bg-white px-3 py-2 font-bold shadow-sm">✕</button>
        <div className="flex-1">
          <div className="flex items-center gap-2 text-2xl font-black">
            <select
              aria-label="Go to step"
              value={step}
              onChange={(e) => setStep(Number(e.target.value))}
              className="rounded-2xl bg-white px-3 py-2 text-2xl font-black shadow-sm"
            >
              {build.steps.map((_, i) => (
                <option key={i} value={i}>Step {i + 1}</option>
              ))}
            </select>
            <span>of {n}</span>
          </div>
          <div className="mt-1 h-3 w-full overflow-hidden rounded-full bg-white">
            <div className="h-full rounded-full bg-brick-green transition-all" style={{ width: `${((step + 1) / n) * 100}%` }} />
          </div>
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-[1fr_280px]">
        <BrickViewer
          parts={build.parts}
          styleOf={styleOf}
          styleKey={step}
          dropIn={build.steps[step].parts}
          snaps={snaps}
          className="h-[52vh] min-h-72 w-full overflow-hidden rounded-3xl bg-white shadow-sm"
        />
        <div className="card">
          <PartsCallout parts={current} />
          {notes.length > 0 && (
            <ul className="mt-4 flex flex-col gap-2">
              {notes.map((x, k) => (
                <li key={k} className="text-xl font-bold leading-snug">🔗 {x.text}</li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-slate-600">The bright new pieces show where they go. Spin the model to see them from every side!</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <button onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0} className="kid-button bg-white text-[#1d2733] text-3xl">
          ⬅️ Back
        </button>
        <button onClick={() => setStep((s) => s + 1)} className="kid-button bg-brick-blue text-white text-3xl">
          {step === n - 1 ? (transforms ? "Pose it! 🦖" : "Done! 🎉") : "Next ➡️"}
        </button>
      </div>
    </div>
  );
}
