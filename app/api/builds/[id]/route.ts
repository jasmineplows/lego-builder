import { NextResponse } from "next/server";
import { deleteBuild, getBuild, saveBuild } from "@/lib/store";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const build = await getBuild((await params).id);
  if (!build) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(build);
}

// Only the thumbnail can be changed after a build is made; the model and steps never change.
export async function PATCH(request: Request, { params }: Ctx) {
  const build = await getBuild((await params).id);
  if (!build) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { thumbnail } = (await request.json().catch(() => ({}))) as { thumbnail?: string };
  if (typeof thumbnail === "string" && thumbnail.startsWith("data:image/") && thumbnail.length < 200_000) {
    build.thumbnail = thumbnail;
    await saveBuild(build);
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  await deleteBuild((await params).id);
  return NextResponse.json({ ok: true });
}
