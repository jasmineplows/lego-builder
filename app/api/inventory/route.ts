import { NextResponse } from "next/server";
import { getInventory, saveInventory } from "@/lib/store";
import type { Inventory, InventoryItem } from "@/lib/inventory/parse";

export async function GET() {
  return NextResponse.json((await getInventory()) ?? { items: [], updatedAt: null });
}

export async function PUT(request: Request) {
  const body = (await request.json().catch(() => null)) as { items?: InventoryItem[] } | null;
  if (!body || !Array.isArray(body.items) || body.items.length > 20000) {
    return NextResponse.json({ error: "Expected { items: [...] }" }, { status: 400 });
  }
  const items = body.items
    .filter((i) => i && typeof i.partNo === "string" && typeof i.color === "string")
    .map((i) => ({ ...i, qty: Math.max(0, Math.floor(Number(i.qty) || 0)) }));
  const inv: Inventory = { items, updatedAt: new Date().toISOString() };
  await saveInventory(inv);
  return NextResponse.json(inv);
}
