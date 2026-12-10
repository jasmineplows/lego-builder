"use client";

import { useEffect, useState } from "react";
import { findPart } from "@/lib/catalog/parts";
import type { BuildPart } from "@/lib/geometry/model";
import { jointLabel } from "@/lib/geometry/snapnotes";
import { partIcon } from "@/lib/render/snapshot";

export type PartGroup = { part: BuildPart; count: number; name: string; joint: string | null };

export function groupParts(parts: BuildPart[]): PartGroup[] {
  const map = new Map<string, PartGroup>();
  for (const p of parts) {
    const key = `${p.part}|${p.color}`;
    const g = map.get(key);
    if (g) g.count++;
    else {
      const def = findPart(p.part);
      map.set(key, { part: p, count: 1, name: def?.name ?? p.part, joint: def ? jointLabel(def) : null });
    }
  }
  return [...map.values()];
}

export default function PartsCallout({ parts, title = "You need:", large = true }: { parts: BuildPart[]; title?: string; large?: boolean }) {
  const groups = groupParts(parts);
  const [icons, setIcons] = useState<Record<string, string>>({});

  useEffect(() => {
    // Draw the icons just after paint (needs WebGL, so browser only).
    const frame = requestAnimationFrame(() => {
      const next: Record<string, string> = {};
      for (const g of groups) next[`${g.part.part}|${g.part.color}`] = partIcon(g.part);
      setIcons(next);
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parts]);

  return (
    <div>
      {title && <h3 className="text-xl font-black mb-2">{title}</h3>}
      <ul className="flex flex-wrap gap-3">
        {groups.map((g) => {
          const key = `${g.part.part}|${g.part.color}`;
          return (
            <li key={key} className="flex items-center gap-2 rounded-2xl bg-sky px-3 py-2" title={`${g.name}, ${g.part.color}`}>
              {icons[key] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={icons[key]} alt={`${g.part.color} ${g.name}`} width={large ? 72 : 48} height={large ? 72 : 48} />
              ) : (
                <div style={{ width: large ? 72 : 48, height: large ? 72 : 48 }} />
              )}
              <div className="leading-tight">
                <div className={`${large ? "text-3xl" : "text-xl"} font-black`}>×{g.count}</div>
                <div className="text-xs text-slate-600 max-w-28">{g.part.color} {g.name}</div>
                {g.joint && <div className="text-xs font-bold text-brick-blue">🔗 {g.joint}</div>}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
