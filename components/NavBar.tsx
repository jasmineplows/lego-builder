"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Build", emoji: "🧱" },
  { href: "/builds", label: "My Builds", emoji: "⭐" },
  { href: "/parent", label: "Grown-ups", emoji: "🔧" },
];

export default function NavBar() {
  const path = usePathname();
  if (path === "/login" || path.startsWith("/print")) return null;
  return (
    <header className="no-print w-full bg-brick-yellow shadow-[0_4px_0_rgba(0,0,0,0.12)] mb-6">
      <nav className="max-w-5xl mx-auto flex items-center gap-2 px-4 py-3">
        <Link href="/" className="flex items-center gap-2 mr-auto">
          <Logo />
          <span className="text-2xl font-black tracking-tight text-[#1d2733]">Brick Buddy</span>
        </Link>
        {LINKS.map((l) => {
          const active = l.href === "/" ? path === "/" : path.startsWith(l.href);
          return (
            <Link
              key={l.href}
              href={l.href}
              className={`rounded-2xl px-3 py-2 text-base font-bold sm:text-lg ${active ? "bg-white text-[#1d2733]" : "text-[#1d2733]/80 hover:bg-white/60"}`}
            >
              <span className="mr-1" aria-hidden>{l.emoji}</span>
              <span className={l.href === "/parent" ? "hidden sm:inline" : ""}>{l.label}</span>
            </Link>
          );
        })}
      </nav>
    </header>
  );
}

export function Logo({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size * 0.75} viewBox="0 0 40 30" aria-hidden>
      <rect x="1" y="9" width="38" height="20" rx="3" fill="#e3000b" />
      {[5, 15, 25].map((x) => (
        <rect key={x} x={x} y="3" width="10" height="7" rx="2" fill="#e3000b" />
      ))}
      <rect x="1" y="9" width="38" height="20" rx="3" fill="none" stroke="rgba(0,0,0,.2)" strokeWidth="1.5" />
    </svg>
  );
}
