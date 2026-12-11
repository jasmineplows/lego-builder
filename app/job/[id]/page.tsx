"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import BuildingAnimation from "@/components/BuildingAnimation";

type JobStatus = { status: "queued" | "running" | "done" | "failed"; round: number; buildId?: string; message?: string; request: string; createdAt: number };

// A job still "running" this long after it started has lost its ticks: the server gives up at 60 minutes, plus up to 48 hours waiting for Claude credit.
const STALE_MS = 50 * 60 * 60_000;

export default function JobPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [job, setJob] = useState<JobStatus | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const res = await fetch(`/api/jobs/${id}`, { cache: "no-store" }).catch(() => null);
      if (res?.status === 404) return setMissing(true);
      const j: JobStatus | null = res?.ok ? await res.json() : null;
      if (j?.status === "running" && Date.now() - j.createdAt > STALE_MS) j.status = "failed";
      if (j) setJob(j);
      if (j?.status === "done" && j.buildId) return router.replace(`/build/${j.buildId}`);
      if (j?.status !== "failed") timer = setTimeout(poll, 10_000);
    };
    poll();
    return () => clearTimeout(timer);
  }, [id, router]);

  if (missing || job?.status === "failed") {
    return (
      <div className="card flex flex-col items-center gap-4 py-12 text-center">
        <p className="text-3xl font-black">Oh no, that build didn&apos;t work 😕</p>
        <p className="text-xl text-slate-600">{missing ? "I couldn't find that build." : job?.message ?? "Something went wrong."}</p>
        <Link href="/" className="kid-button bg-brick-red text-white">Try again 🚀</Link>
      </div>
    );
  }

  const status =
    !job || job.status === "queued" ? "Getting ready…" : job.status === "done" ? "All done! Opening it…" : job.round > 0 ? `Fixing a few wobbly bricks (round ${job.round})…` : "Thinking up a design…";
  return (
    <div className="flex flex-col items-center justify-center gap-6 py-16 text-center">
      <BuildingAnimation />
      {job && <p className="text-3xl font-black">Building {job.request}!</p>}
      <p className="text-xl text-slate-600" aria-live="polite">{status}</p>
      <p className="text-sm text-slate-500">Big builds can take a while. We&apos;ll email you when it&apos;s ready, so you can close this page.</p>
    </div>
  );
}
