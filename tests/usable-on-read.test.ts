import { describe, expect, it } from "vitest";
import { usableItems, type InventoryItem } from "../lib/inventory/parse";

const stored = (over: Partial<InventoryItem>): InventoryItem => ({
  key: `${over.partNo}|${over.color}`,
  partNo: "3001",
  catalogId: null,
  printed: false,
  name: "",
  color: "Red",
  qty: 2,
  category: "",
  elementId: "",
  usable: false,
  reason: "special piece (not in the builder yet)",
  ...over,
});

describe("usableItems recomputes from the current catalog", () => {
  it("returns a stored usable:false item whose part is now in the catalog", () => {
    const items = usableItems({ items: [stored({ partNo: "14417", color: "Red" })], updatedAt: "" });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ partNo: "14417", catalogId: "14417", usable: true });
  });

  it("still drops parts that are not in the catalog", () => {
    const items = usableItems({ items: [stored({ partNo: "5973", color: "Dark Green", usable: true, reason: undefined })], updatedAt: "" });
    expect(items).toHaveLength(0);
  });

  it("still drops zero-quantity items", () => {
    expect(usableItems({ items: [stored({ partNo: "14417", color: "Red", qty: 0 })], updatedAt: "" })).toHaveLength(0);
  });
});
