import { NextResponse } from "next/server";
import { getJob } from "@/lib/store";

type Ctx = { params: Promise<{ id: string }> };

// Status only: never the email, inventory or conversation.
export async function GET(_req: Request, { params }: Ctx) {
  const job = await getJob((await params).id);
  if (!job) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { status, round = 0, buildId, message, request, createdAt } = job;
  return NextResponse.json({ status, round, buildId, message, request, createdAt });
}
