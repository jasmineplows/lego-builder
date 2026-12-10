import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { parseInventoryRows, parseInventoryText } from "../lib/inventory/parse";
import { xlsxToRows } from "../lib/inventory/xlsx";

const header = ["Category", "Piece", "Color", "Part No.", "Element ID", "Quantity"];
const data = [
  ["Bricks", "Brick 2 x 4", "Red", "3001", "300121", "12"],
  ["Plates", "Plate 2 x 6", "Light Bluish Gray", "3795", "4211002", "3"],
];

async function makeXlsx(): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Inventory");
  sheet.addRow(header);
  sheet.addRow(["Bricks", "Brick 2 x 4", "Red", "3001", "300121", 12]);
  sheet.addRow(data[1]);
  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf).buffer as ArrayBuffer;
}

describe("spreadsheet upload parsing", () => {
  it("reads an .xlsx file", async () => {
    const rows = await xlsxToRows(await makeXlsx());
    expect(rows[0]).toEqual(header);
    const { items } = parseInventoryRows(rows);
    expect(items).toHaveLength(2);
    expect(items.find((i) => i.partNo === "3001")).toMatchObject({ color: "Red", qty: 12, category: "Bricks", elementId: "300121", name: "Brick 2 x 4" });
    expect(items.find((i) => i.partNo === "3795")).toMatchObject({ color: "Light Bluish Gray", qty: 3, elementId: "4211002" });
  });

  it("reads a .csv file", () => {
    const csv = [header, ...data].map((r) => r.join(",")).join("\n");
    const { items } = parseInventoryText(csv);
    expect(items.map((i) => [i.partNo, i.color, i.qty])).toEqual([
      ["3001", "Red", 12],
      ["3795", "Light Bluish Gray", 3],
    ]);
  });

  it("reads a .tsv file", () => {
    const tsv = [header, ...data].map((r) => r.join("\t")).join("\n");
    const { items } = parseInventoryText(tsv);
    expect(items.map((i) => [i.partNo, i.color, i.qty, i.elementId])).toEqual([
      ["3001", "Red", 12, "300121"],
      ["3795", "Light Bluish Gray", 3, "4211002"],
    ]);
  });
});
