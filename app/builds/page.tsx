"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { BuildSummary } from "@/lib/store";

export default function BuildsPage() {
  const [builds, setBuilds] = useState<BuildSummary[] | null>(null);

  useEffect(() => {
    fetch("/api/builds").then((r) => r.json()).then(setBuilds).catch(() => setBuilds([]));
  }, []);

  async function remove(id: string, title: string) {
    if (!confirm(`Delete "${title}"?`)) return;
    await fetch(`/api/builds/${id}`, { method: "DELETE" });
    setBuilds((b) => b?.filter((x) => x.id !== id) ?? null);
  }

  if (!builds) return <div className="h-64 animate-pulse rounded-3xl bg-white/60" />;

  return (
    <div>
      <h1 className="text-4xl font-black mb-4">My Builds ⭐</h1>
      {builds.length === 0 ? (
        <div className="card text-xl">
          Nothing here yet! <Link href="/" className="font-bold text-brick-blue underline">Build something</Link> and it will show up here.
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {builds.map((b) => (
            <li key={b.id} className="card p-0 overflow-hidden flex flex-col">
              <Link href={`/build/${b.id}`} className="block">
                {b.thumbnail ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={b.thumbnail} alt={b.title} className="aspect-[4/3] w-full object-cover bg-sky" />
                ) : (
                  <div className="aspect-[4/3] w-full bg-sky flex items-center justify-center text-6xl">🧱</div>
                )}
                <div className="p-4">
                  <div className="text-xl font-black">{b.title}</div>
                  <div className="text-sm text-slate-500">
                    {b.partCount} pieces · {b.mode === "mine" ? "my bricks" : "dream"} · {new Date(b.createdAt).toLocaleDateString()}
                  </div>
                </div>
              </Link>
              <button onClick={() => remove(b.id, b.title)} className="mt-auto self-end px-4 pb-3 text-sm text-slate-400 hover:text-red-600">
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
