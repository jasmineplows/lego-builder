import { NextResponse } from "next/server";
import { listBuilds } from "@/lib/store";

export async function GET() {
  return NextResponse.json(await listBuilds());
}
