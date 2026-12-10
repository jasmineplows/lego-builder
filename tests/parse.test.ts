import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseInventoryRows, parseInventoryText, textToRows } from "../lib/inventory/parse";
import { splitPartNo } from "../lib/catalog/parts";

const sample = readFileSync(new URL("./fixtures/sample.tsv", import.meta.url), "utf8");

describe("inventory parser", () => {
  const { items, warnings } = parseInventoryText(sample);
  const find = (partNo: string, color: string) => items.find((i) => i.partNo === partNo && i.color === color);

  it("reads normal rows", () => {
    const claw = find("3171", "Pearl Gold");
    expect(claw?.qty).toBe(6);
    expect(claw?.elementId).toBe("6426622");
  });

  it("repairs rows where piece and color were merged", () => {
    const medium = find("87747", "Black");
    expect(medium).toBeDefined();
    expect(medium!.name).toBe("Animal Body Part, Barb / Claw / Tooth / Talon / Horn, Medium");
    expect(medium!.qty).toBe(6);
    expect(find("53451", "Pearl Gold")?.qty).toBe(23);
    expect(find("80017pr0003", "Dark Purple")).toBeDefined();
  });

  it("strips the leading apostrophe from part numbers", () => {
    expect(find("82276pat0001pr0002", "Pearl Gold")?.printed).toBe(true);
  });

  it("merges duplicate rows", () => {
    expect(find("3001", "Red")?.qty).toBe(15);
  });

  it("marks classic parts usable and special pieces not", () => {
    expect(find("3001", "Red")?.usable).toBe(true);
    expect(find("3022", "Light Bluish Gray")?.catalogId).toBe("3022");
    expect(find("3069b", "Black")?.usable).toBe(true);
    expect(find("98138pr0048", "White")?.usable).toBe(true); // printed eye tile: same shape as plain round tile
    expect(find("5973", "Dark Green")?.usable).toBe(false);
    expect(find("116021", "White")?.reason).toMatch(/special/);
  });

  it("skips zero-quantity rows with a warning", () => {
    expect(find("3005", "Lime")).toBeUndefined();
    expect(warnings.length).toBe(1);
  });

  it("parses quoted CSV", () => {
    const rows = textToRows('Part No.,Piece,Color,Quantity\n3001,"Brick 2 x 4, classic",Red,4\n');
    expect(rows[1]).toEqual(["3001", "Brick 2 x 4, classic", "Red", "4"]);
    const r = parseInventoryText('Part No.,Piece,Color,Quantity\n3001,"Brick 2 x 4, classic",Red,4\n');
    expect(r.items[0]).toMatchObject({ partNo: "3001", color: "Red", qty: 4, usable: true });
  });
});

describe("splitPartNo", () => {
  it("separates prints and patterns", () => {
    expect(splitPartNo("'3069bpr0123")).toEqual({ clean: "3069bpr0123", base: "3069b", printed: true });
    expect(splitPartNo("3001")).toEqual({ clean: "3001", base: "3001", printed: false });
    expect(splitPartNo("82276pat0001pr0002").base).toBe("82276");
  });
});

describe("spreadsheet quirks", () => {
  it("repairs merged piece/color cells even when the row is padded to full width (xlsx)", () => {
    const rows = [
      ["Category", "Piece", "Color", "Part No.", "Element ID", "Quantity"],
      ["Animals", " Animal Body Part, Barb / Claw / Tooth / Talon / Horn, Medium Black", "87747", "6270091", "6", ""],
      ["Bricks", "Brick 2 x 4", "Red", "3001", "300121", "12"],
    ];
    const { items } = parseInventoryRows(rows);
    expect(items.find((i) => i.partNo === "87747")).toMatchObject({ color: "Black", qty: 6 });
    expect(items.find((i) => i.partNo === "3001")).toMatchObject({ color: "Red", qty: 12 });
  });
});
