import { COLOR_NAMES_LONGEST_FIRST, findColor } from "../catalog/colors";
import { findPart, splitPartNo } from "../catalog/parts";

export type InventoryItem = {
  key: string; // `${partNo}|${color}`
  partNo: string; // cleaned part number, e.g. "3069bpr0123" or "3001"
  catalogId: string | null; // base shape in our catalog, if we know it
  printed: boolean;
  name: string;
  color: string;
  qty: number;
  category: string;
  elementId: string;
  usable: boolean;
  reason?: string; // why it can't be used yet
};

export type Inventory = {
  items: InventoryItem[];
  updatedAt: string;
};

export type ParseResult = {
  items: InventoryItem[];
  warnings: string[];
};

// ---------- text → rows ----------

/** Split CSV or TSV text into rows. Handles quoted CSV fields. */
export function textToRows(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const firstLine = lines.find((l) => l.trim()) ?? "";
  const delim = firstLine.includes("\t") ? "\t" : firstLine.includes(";") && !firstLine.includes(",") ? ";" : ",";
  if (delim === "\t") return lines.filter((l) => l.trim()).map((l) => l.split("\t"));

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === delim) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

// ---------- header detection ----------

type Col = "category" | "piece" | "color" | "partNo" | "elementId" | "qty";

const HEADER_PATTERNS: Record<Col, RegExp> = {
  category: /^(category|type|group)$/i,
  piece: /^(piece|name|description|part name|item name|desc)$/i,
  color: /^(colou?r|colou?r name)$/i,
  partNo: /^(part\s*(no\.?|num(ber)?|#|id)?|design\s*id|item\s*(no\.?|number)|bricklink id|bl id)$/i,
  elementId: /^(element\s*(id|no\.?|number)?|lego element)$/i,
  qty: /^(quantity|qty|count|amount|number|#)$/i,
};

function mapHeader(header: string[]): Partial<Record<Col, number>> {
  const map: Partial<Record<Col, number>> = {};
  header.forEach((h, i) => {
    const t = h.trim();
    for (const col of Object.keys(HEADER_PATTERNS) as Col[]) {
      if (map[col] === undefined && HEADER_PATTERNS[col].test(t)) {
        map[col] = i;
        break;
      }
    }
  });
  return map;
}

/** Pull a known color name off the end of a merged "Piece Color" cell. */
function splitMergedColor(cell: string): { piece: string; color: string } | null {
  const t = cell.trim();
  for (const c of COLOR_NAMES_LONGEST_FIRST) {
    if (t.length > c.length && t.toLowerCase().endsWith(c.toLowerCase())) {
      const before = t.slice(0, t.length - c.length);
      if (/[\s,]$/.test(before)) return { piece: before.trim().replace(/,$/, ""), color: t.slice(t.length - c.length) };
    }
  }
  return null;
}

function checkUsable(clean: string, printed: boolean, colorRaw: string) {
  const colorDef = findColor(colorRaw);
  const part = findPart(clean);
  let usable = true;
  let reason: string | undefined;
  if (!part) {
    usable = false;
    reason = "special piece (not in the builder yet)";
  } else if (!colorDef) {
    usable = false;
    reason = `unknown color "${colorRaw}"`;
  } else if (printed && !(part.kind === "tile" || part.kind === "round-tile" || part.kind === "curved-slope" || part.kind === "slope")) {
    usable = false;
    reason = "printed piece";
  }
  return { part, colorDef, usable, reason };
}

// ---------- main ----------

export function parseInventoryRows(rows: string[][]): ParseResult {
  const warnings: string[] = [];
  const headerIdx = rows.findIndex((r) => {
    const m = mapHeader(r);
    return m.partNo !== undefined && m.qty !== undefined;
  });
  if (headerIdx < 0) {
    return { items: [], warnings: ["Couldn't find a header row with a part number column and a quantity column."] };
  }
  const header = rows[headerIdx];
  const map = mapHeader(header);

  const merged = new Map<string, InventoryItem>();

  for (let r = headerIdx + 1; r < rows.length; r++) {
    let cells = rows[r].map((c) => (c ?? "").toString());
    if (!cells.some((c) => c.trim())) continue;

    // Repair rows where the Piece and Color cells got merged into one, shifting the rest left:
    // the Color cell then holds a part number instead of a color.
    if (map.piece !== undefined && map.color === map.piece + 1) {
      const colorCell = (cells[map.color] ?? "").trim();
      if (!findColor(colorCell) && /^['‘’]?\d/.test(colorCell)) {
        const split = splitMergedColor(cells[map.piece] ?? "");
        if (split) cells = [...cells.slice(0, map.piece), split.piece, split.color, ...cells.slice(map.piece + 1)];
      }
    }

    const get = (c: Col) => (map[c] !== undefined ? (cells[map[c]!] ?? "").trim() : "");
    const rawPart = get("partNo");
    const qty = parseInt(get("qty").replace(/[^\d-]/g, ""), 10);
    if (!rawPart || !Number.isFinite(qty) || qty <= 0) {
      warnings.push(`Row ${r + 1}: skipped (missing part number or quantity).`);
      continue;
    }
    let colorRaw = get("color");
    let piece = get("piece");
    if (!colorRaw && piece) {
      const split = splitMergedColor(piece);
      if (split) {
        piece = split.piece;
        colorRaw = split.color;
      }
    }
    const { clean, printed } = splitPartNo(rawPart);
    const { part, colorDef, usable, reason } = checkUsable(clean, printed, colorRaw);
    const color = colorDef?.name ?? colorRaw;

    const key = `${clean}|${color}`;
    const existing = merged.get(key);
    if (existing) {
      existing.qty += qty;
      continue;
    }
    merged.set(key, {
      key,
      partNo: clean,
      catalogId: part?.id ?? null,
      printed,
      name: piece.trim() || part?.name || clean,
      color,
      qty,
      category: get("category"),
      elementId: get("elementId").replace(/^'/, ""),
      usable,
      reason,
    });
  }

  return { items: [...merged.values()], warnings };
}

export function parseInventoryText(text: string): ParseResult {
  return parseInventoryRows(textToRows(text));
}

export function usableItems(inv: Inventory | null): InventoryItem[] {
  return (inv?.items ?? [])
    .map((i) => {
      const { part, usable, reason } = checkUsable(i.partNo, i.printed, i.color);
      return { ...i, catalogId: part?.id ?? null, usable, reason };
    })
    .filter((i) => i.usable && i.qty > 0);
}
