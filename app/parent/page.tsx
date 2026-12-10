"use client";

import { useEffect, useMemo, useState } from "react";
import { parseInventoryRows, parseInventoryText, type InventoryItem } from "@/lib/inventory/parse";

async function fileToRows(file: File): Promise<string[][] | string> {
  if (/\.xlsx$/i.test(file.name)) {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await file.arrayBuffer());
    const sheet = wb.worksheets[0];
    const rows: string[][] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const cells: string[] = [];
      for (let c = 1; c <= sheet.columnCount; c++) cells.push(row.getCell(c).text ?? "");
      rows.push(cells);
    });
    return rows;
  }
  return file.text();
}

type Filter = "all" | "usable" | "special";

export default function ParentPage() {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [paste, setPaste] = useState("");

  useEffect(() => {
    fetch("/api/inventory")
      .then((r) => r.json())
      .then((inv) => {
        setItems(inv.items ?? []);
        setUpdatedAt(inv.updatedAt);
      });
  }, []);

  function load(result: { items: InventoryItem[]; warnings: string[] }) {
    setItems(result.items);
    setWarnings(result.warnings);
    setDirty(true);
    setMessage(result.items.length ? `Read ${result.items.length} rows. Check them below, then press Save.` : null);
  }

  async function onFile(file: File) {
    const data = await fileToRows(file);
    load(typeof data === "string" ? parseInventoryText(data) : parseInventoryRows(data));
  }

  async function save() {
    setSaving(true);
    const res = await fetch("/api/inventory", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items }) });
    setSaving(false);
    if (res.ok) {
      const inv = await res.json();
      setUpdatedAt(inv.updatedAt);
      setDirty(false);
      setMessage("Saved! The builder will use these bricks.");
    } else setMessage("Couldn't save. Please try again.");
  }

  function setQty(key: string, qty: number) {
    setItems((list) => list.map((i) => (i.key === key ? { ...i, qty: Math.max(0, qty) } : i)));
    setDirty(true);
  }

  const stats = useMemo(() => {
    const usable = items.filter((i) => i.usable && i.qty > 0);
    const special = items.filter((i) => !i.usable);
    return {
      usableKinds: usable.length,
      usablePieces: usable.reduce((n, i) => n + i.qty, 0),
      specialKinds: special.length,
      specialPieces: special.reduce((n, i) => n + i.qty, 0),
    };
  }, [items]);

  const shown = items.filter((i) => {
    if (filter === "usable" && !i.usable) return false;
    if (filter === "special" && i.usable) return false;
    if (search) {
      const s = search.toLowerCase();
      return i.name.toLowerCase().includes(s) || i.partNo.includes(s) || i.color.toLowerCase().includes(s);
    }
    return true;
  });

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-3xl font-black">Grown-ups: brick inventory 🔧</h1>

      <section className="card">
        <h2 className="text-xl font-bold mb-2">Upload the inventory</h2>
        <p className="text-slate-600 mb-3">
          A spreadsheet (.xlsx), CSV or tab-separated file with columns like <i>Category, Piece, Color, Part No., Element ID, Quantity</i>.
          Only <b>Part No.</b> and <b>Quantity</b> are required; Color is needed for building.
        </p>
        <input
          type="file"
          accept=".csv,.tsv,.txt,.xlsx"
          onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
          className="block w-full text-base file:mr-4 file:rounded-2xl file:border-0 file:bg-brick-blue file:px-4 file:py-2 file:font-bold file:text-white"
        />
        <details className="mt-3">
          <summary className="cursor-pointer text-slate-600">…or paste it in</summary>
          <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={6} className="mt-2 w-full rounded-xl border p-2 font-mono text-sm" placeholder="Paste rows copied from a spreadsheet, including the header row" />
          <button onClick={() => load(parseInventoryText(paste))} className="mt-2 rounded-xl bg-brick-blue px-4 py-2 font-bold text-white">Read pasted text</button>
        </details>
        {updatedAt && <p className="mt-3 text-sm text-slate-500">Last saved {new Date(updatedAt).toLocaleString()}.</p>}
      </section>

      {items.length > 0 && (
        <section className="grid gap-3 sm:grid-cols-2">
          <div className="card bg-green-50">
            <div className="text-3xl font-black">{stats.usablePieces}</div>
            <div className="text-slate-700">pieces the builder can use ({stats.usableKinds} kinds)</div>
          </div>
          <div className="card bg-amber-50">
            <div className="text-3xl font-black">{stats.specialPieces}</div>
            <div className="text-slate-700">special pieces it can&apos;t use yet ({stats.specialKinds} kinds): animals, dragon heads, clips, hinges…</div>
          </div>
        </section>
      )}

      {warnings.length > 0 && (
        <details className="card bg-amber-50">
          <summary className="cursor-pointer font-bold">{warnings.length} row{warnings.length > 1 ? "s" : ""} skipped</summary>
          <ul className="mt-2 text-sm">{warnings.slice(0, 50).map((w, i) => <li key={i}>{w}</li>)}</ul>
        </details>
      )}

      {message && <p className="card font-bold" role="status">{message}</p>}

      {items.length > 0 && (
        <section className="card">
          <div className="flex flex-wrap items-center gap-2 mb-3">
            {(["all", "usable", "special"] as Filter[]).map((f) => (
              <button key={f} onClick={() => setFilter(f)} className={`rounded-xl px-3 py-1 font-bold ${filter === f ? "bg-[#1d2733] text-white" : "bg-sky"}`}>
                {f === "all" ? "All" : f === "usable" ? "Usable" : "Can't use yet"}
              </button>
            ))}
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search…" className="ml-auto rounded-xl border px-3 py-1" />
            <button onClick={save} disabled={!dirty || saving} className="rounded-xl bg-brick-green px-4 py-2 font-bold text-white disabled:opacity-40">
              {saving ? "Saving…" : dirty ? "Save" : "Saved"}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1 pr-2">Part</th>
                  <th className="py-1 pr-2">Name</th>
                  <th className="py-1 pr-2">Color</th>
                  <th className="py-1 pr-2">Qty</th>
                  <th className="py-1">Builder</th>
                </tr>
              </thead>
              <tbody>
                {shown.slice(0, 500).map((i) => (
                  <tr key={i.key} className="border-t">
                    <td className="py-1 pr-2 font-mono">{i.partNo}</td>
                    <td className="py-1 pr-2">{i.name}</td>
                    <td className="py-1 pr-2">{i.color}</td>
                    <td className="py-1 pr-2">
                      <input type="number" min={0} value={i.qty} onChange={(e) => setQty(i.key, parseInt(e.target.value || "0", 10))} className="w-20 rounded-lg border px-2 py-1" />
                    </td>
                    <td className="py-1">{i.usable ? <span className="text-green-700">✓ usable</span> : <span className="text-amber-700">{i.reason}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {shown.length > 500 && <p className="mt-2 text-sm text-slate-500">Showing 500 of {shown.length}. Use search to find others.</p>}
          </div>
        </section>
      )}
    </div>
  );
}
