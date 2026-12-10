"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { snapNotes } from "@/lib/geometry/snapnotes";
import { validateBuild } from "@/lib/geometry/validate";
import PartsCallout from "@/components/PartsCallout";
import type { Build } from "@/lib/geometry/model";
import { snapshot } from "@/lib/render/snapshot";

export default function PrintPage() {
  const { id } = useParams<{ id: string }>();
  const [build, setBuild] = useState<Build | null>(null);
  const [images, setImages] = useState<string[]>([]);
  const [cover, setCover] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/builds/${id}`).then((r) => r.json()).then(setBuild);
  }, [id]);

  useEffect(() => {
    if (!build) return;
    const stepOf = new Map<number, number>();
    build.steps.forEach((s, k) => s.parts.forEach((i) => stepOf.set(i, k)));
    // Render step pictures one at a time so the page stays responsive.
    let k = -1;
    const out: string[] = [];
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      if (k === -1) {
        setCover(snapshot(build.parts, { width: 900, height: 600, background: "#ffffff" }));
        k = 0;
        timer = setTimeout(next, 0);
        return;
      }
      if (k >= build.steps.length) return;
      const step = k;
      out.push(
        snapshot(build.parts, {
          width: 600,
          height: 420,
          background: "#ffffff",
          frameParts: build.parts,
          styleOf: (i) => {
            const s = stepOf.get(i) ?? 0;
            return s < step ? "faded" : s === step ? "new" : "hidden";
          },
        }),
      );
      setImages([...out]);
      k++;
      timer = setTimeout(next, 0);
    };
    timer = setTimeout(next, 0);
    return () => clearTimeout(timer);
  }, [build]);

  const mates = useMemo(
    () => (build ? validateBuild(build.parts, { inventory: [], mode: "dream" }).mates : []),
    [build],
  );

  if (!build) return <p className="p-8">Loading…</p>;
  const ready = images.length === build.steps.length;

  return (
    <div className="bg-white max-w-4xl mx-auto p-6">
      <div className="no-print mb-6 flex items-center gap-3">
        <Link href={`/build/${build.id}`} className="rounded-2xl bg-sky px-4 py-2 font-bold">⬅️ Back</Link>
        <button onClick={() => window.print()} disabled={!ready} className="kid-button bg-brick-blue text-white text-lg py-2">
          {ready ? "🖨️ Print" : `Drawing steps… ${images.length}/${build.steps.length}`}
        </button>
      </div>

      <section className="print-step mb-8 text-center">
        <h1 className="text-4xl font-black">{build.title}</h1>
        <p className="text-lg text-slate-700">{build.description}</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {cover && <img src={cover} alt={build.title} className="mx-auto mt-4 w-full max-w-2xl" />}
        <p className="text-sm text-slate-500">{build.parts.length} pieces · {build.steps.length} steps</p>
      </section>

      <section className="print-step mb-8">
        <PartsCallout parts={build.parts} title="All the pieces" large={false} />
      </section>

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        {build.steps.map((s, k) => (
          <section key={k} className="print-step rounded-2xl border-2 border-slate-200 p-3">
            <div className="flex items-start gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brick-yellow text-2xl font-black">{k + 1}</div>
              <PartsCallout parts={s.parts.map((i) => build.parts[i])} title="" large={false} />
            </div>
            {snapNotes(build.parts, mates, build.steps, k).map((x, j) => (
              <p key={j} className="mt-1 text-sm">🔗 {x.text}</p>
            ))}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {images[k] ? <img src={images[k]} alt={`Step ${k + 1}`} className="mt-2 w-full" /> : <div className="mt-2 aspect-[10/7] bg-slate-50" />}
          </section>
        ))}
      </div>
    </div>
  );
}
