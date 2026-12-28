"use client";

import { createContext, useContext, useRef, useState, useEffect, type ReactNode } from "react";
import type { RosterSheet } from "@/lib/roster-spreadsheet";
import { DropZone } from "@/components/drop-zone";
import { formatOrderSize, formatSize, sizeFieldsForItems } from "@/lib/order-items";

export type ImportedRow = {
  name: string;
  number: string;
  sizes: Record<string, string>;
  notes?: string;
  design?: string;
};

/** AI roster import: paste text or add a photo, review the parsed rows, then
 *  confirm. The AI only fills the preview - the coach always approves. */
export type ImportItemDef = { key: string; label: string; sizes: string[] };

const Draft = createContext<{ sheet: RosterSheet | null; setSheet: (sheet: RosterSheet | null) => void } | null>(null);

export function RosterDraft({ children }: { children: ReactNode }) {
  const [sheet, setSheet] = useState<RosterSheet | null>(null);
  return <Draft.Provider value={{ sheet, setSheet }}>{children}</Draft.Provider>;
}

const isSheet = (file: File) => /\.(xlsx|csv|tsv)$/i.test(file.name);

export function StageRoster({ itemKeys, sport }: { itemKeys: string[]; sport?: string | null }) {
  const draft = useContext(Draft);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function read(file: File) {
    setError("");
    setBusy(true);
    try {
      if (!isSheet(file)) throw new Error("Choose an .xlsx, .csv or .tsv file.");
      const { spreadsheetRows } = await import("@/lib/roster-spreadsheet");
      draft?.setSheet(await spreadsheetRows(file, sizeFieldsForItems(itemKeys, sport)));
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  }
  return (
    <div className="border border-line bg-steel p-4 text-sm">
      <h2 className="display text-foreground">Have your roster ready?</h2>
      <p className="text-muted my-2">Load an Excel or CSV file with Name, Number and Size. Optional Qty repeats each row. It stays in this tab until you approve your designs and confirm the rows. Reloading clears the file.</p>
      {draft?.sheet?.rows ? (
        <p className="text-foreground" role="status">{draft.sheet.rows.length} rows ready for review after approval.
          <button type="button" onClick={() => draft.setSheet(null)} className="ml-3 text-brand underline">Remove</button>
        </p>
      ) : (
        <label className="cursor-pointer inline-block border border-brand px-4 py-2 text-foreground focus-within:ring-2">
          {busy ? "Reading…" : "Choose roster file"}
          <input type="file" className="sr-only" disabled={busy} accept=".xlsx,.csv,.tsv" onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void read(file);
          }} />
        </label>
      )}
      {error && <p role="alert" className="text-brand">{error}</p>}
    </div>
  );
}

export function RosterImport({
  itemKeys,
  itemDefs,
  sport,
  onConfirm,
  confirmLabel,
  designs = [],
  teamRoster = false,
}: {
  itemKeys: string[];
  /** Explicit item definitions (store items). Defaults to team-order types. */
  itemDefs?: ImportItemDef[];
  sport?: string | null;
  onConfirm: (rows: ImportedRow[]) => Promise<void> | void;
  confirmLabel?: string;
  designs?: string[];
  teamRoster?: boolean;
}) {
  const defs: ImportItemDef[] = itemDefs ?? sizeFieldsForItems(itemKeys, sport);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const fileName = file?.name ?? "";
  const fileRef = useRef<HTMLInputElement>(null);
  const context = useContext(Draft);
  const draft = teamRoster ? context : null;
  const [preview, setPreview] = useState<ImportedRow[] | null>(() => draft?.sheet?.rows ?? null);
  const [sheet, setSheet] = useState<RosterSheet | null>(() => draft?.sheet ?? null);
  const box = useRef<HTMLDivElement>(null);
  const [staged] = useState(Boolean(draft?.sheet?.rows));
  useEffect(() => {
    if (staged) box.current?.scrollIntoView({ block: "start" });
  }, [staged]);
  const [every, setEvery] = useState(false);
  const repeat = every && designs.length > 1 && itemKeys.length === 1 && /jersey/.test(itemKeys[0]);
  const count = (preview?.length ?? 0) * (repeat ? designs.length : 1);
  const [busy, setBusy] = useState<"" | "parsing" | "saving">("");
  const [error, setError] = useState("");

  async function parse() {
    setBusy("parsing");
    setError("");
    try {
      if (file && isSheet(file)) {
        if (text.trim()) throw new Error("Use one source at a time. Clear the pasted text to read this file.");
        const { spreadsheetRows } = await import("@/lib/roster-spreadsheet");
        const parsed = await spreadsheetRows(file, defs);
        setSheet(parsed);
        setPreview(parsed.rows);
        return;
      }
      if (file && !file.type.startsWith("image/")) throw new Error("Choose an .xlsx, .csv, .tsv or photo.");
      const form = new FormData();
      form.set("text", text);
      form.set("items", JSON.stringify(defs.map((d) => d.key)));
      // Send the exact sport-aware choices shown in the preview. Otherwise the
      // parser falls back to the generic jersey scale and can discard AXS/YXS.
      form.set("itemDefs", JSON.stringify(defs));
      if (file) form.set("image", file);
      const res = await fetch("/api/roster/parse", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not read the roster");
      setPreview(data.rows);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  function update(i: number, patch: Partial<ImportedRow>) {
    setPreview((p) => (p ? p.map((r, j) => (j === i ? { ...r, ...patch } : r)) : p));
  }
  function updateSize(i: number, key: string, value: string) {
    setPreview((p) =>
      p ? p.map((r, j) => (j === i ? { ...r, sizes: { ...r.sizes, [key]: value } } : r)) : p,
    );
  }

  async function confirm() {
    if (!preview?.length) return;
    setBusy("saving");
    setError("");
    try {
      const rows = repeat ? preview.flatMap((row) => designs.map((design) => ({ ...row, design }))) : preview;
      if (teamRoster && rows.length > 200) throw new Error("Add up to 200 rows at a time. Split the roster into smaller files.");
      if (teamRoster && designs.length > 1 && rows.some((row) => !designs.includes(row.design ?? ""))) {
        throw new Error("Choose an approved design for each row.");
      }
      if (teamRoster && rows.some((row) => !defs.some((d) => row.sizes[d.key])
        || defs.some((d) => row.sizes[d.key] && !d.sizes.includes(row.sizes[d.key])))) {
        throw new Error("Check the sizes. Each row needs a valid size for at least one item.");
      }
      await onConfirm(rows);
      draft?.setSheet(null); setSheet(null);
      setEvery(false);
      setPreview(null);
      setText("");
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  return (
    <div ref={box} className="bg-steel border border-brand/30 p-4 scroll-mt-6">
      <h3 className="display text-foreground">Upload your roster</h3>
      <p className="text-sm text-muted mt-1">
        Choose an Excel (.xlsx), CSV or TSV file with Name, Number and Size columns. Optional Qty repeats each row. Or paste a list or add a photo for AI import.
        You&apos;ll review every row before anything is added.
      </p>

      {!preview && (
        <>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={'e.g. "Smith 23 Large, Johnny #7 youth medium, De La Cruz 12 XL..."'}
            className="mt-3 w-full bg-ink border border-line px-3 py-2.5 text-sm text-foreground placeholder:text-muted/60 focus:border-brand focus:outline-none min-h-20"
            disabled={busy !== ""}
          />
          <DropZone
            onFiles={(fs) => setFile(fs[0])}
            disabled={busy !== ""}
            className="mt-2 flex flex-wrap items-center gap-2"
          >
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="text-xs display text-foreground border border-line px-3 py-2 hover:border-brand/50"
              disabled={busy !== ""}
            >
              {fileName || "Choose or drop a spreadsheet or photo"}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.csv,.tsv,image/*"
              className="hidden"
              onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ""; }}
            />
            {file && <button type="button" disabled={!!busy} onClick={() => setFile(null)} className="text-sm text-muted underline">Remove file</button>}
            <button
              type="button"
              onClick={parse}
              disabled={busy !== "" || (!text.trim() && !fileName)}
              className="clip-slant bg-brand text-on-brand display text-sm px-5 py-2 hover:bg-brand-dark disabled:opacity-50"
            >
              {busy === "parsing" ? "Reading..." : "Read Roster"}
            </button>
          </DropZone>
        </>
      )}

      {preview && (
        <div className="mt-3">
          <p className="text-sm text-foreground">
            Found <strong>{preview.length}</strong> roster row{preview.length === 1 ? "" : "s"} - check every row, fix anything we misread, then confirm.
          </p>
          {sheet?.warnings.map((message) => <p key={message} className="mt-2 text-amber-300 text-sm">{message}</p>)}
          {sheet && sheet.coaches.length > 0 && (
            <div className="mt-3 text-sm border border-line p-3 text-foreground">
              Found {sheet.coaches.length} separate coach rows. These are excluded unless you add them.
              <button type="button" className="block mt-2 text-brand underline" disabled={!!busy}
                onClick={() => { setPreview([...preview, ...sheet.coaches]); setSheet({ ...sheet, coaches: [] }); }}>
                Add coaches to preview
              </button>
            </div>
          )}
          {designs.length > 1 && (
            <div className="my-3 space-y-2 text-sm text-foreground">
              {itemKeys.length === 1 && /jersey/.test(itemKeys[0]) && (
                <label className="flex gap-2 items-center">
                  <input type="checkbox" className="accent-brand h-5 w-5" checked={repeat} onChange={(e) => setEvery(e.target.checked)} />
                  One jersey in every approved design for each row ({preview.length} × {designs.length} = {preview.length * designs.length} jerseys)
                </label>
              )}
              {repeat ? <p>{designs.join(" · ")}. Extras also receive every design.</p> : (
                <select aria-label="Assign design to all rows" className="bg-ink border border-line px-2 py-2 w-full" value=""
                  onChange={(e) => { const design = e.target.value; if (design) setPreview(preview.map((row) => ({ ...row, design }))); }}>
                  <option value="">Assign one design to all rows or choose below</option>
                  {designs.map((d) => <option key={d}>{d}</option>)}
                </select>
              )}
            </div>
          )}
          <div className="mt-3 space-y-2">
            {preview.map((r, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 bg-ink border border-line p-2">
                <span className="text-xs text-muted w-5">{i + 1}</span>
                <input
                  value={r.name}
                  onChange={(e) => update(i, { name: e.target.value })}
                  placeholder="Name"
                  className="flex-1 min-w-28 bg-steel border border-line px-2 py-1.5 text-sm text-foreground"
                />
                <input
                  value={r.number}
                  onChange={(e) => update(i, { number: e.target.value })}
                  placeholder="#"
                  className="w-14 bg-steel border border-line px-2 py-1.5 text-sm text-foreground"
                />
                {designs.length > 1 && !repeat && (
                  <select aria-label={`Design for row ${i + 1}`} className="max-w-full bg-steel text-foreground border border-line px-2 py-2 text-sm"
                    value={r.design ?? ""} onChange={(e) => update(i, { design: e.target.value })}>
                    <option value="">Choose design</option>
                    {r.design && !designs.includes(r.design) && <option disabled value={r.design}>Check {r.design}</option>}
                    {designs.map((d) => <option key={d}>{d}</option>)}
                  </select>
                )}
                {r.notes !== undefined && <input aria-label="Notes" value={r.notes} onChange={(e) => update(i, { notes: e.target.value })} className="bg-steel text-sm text-foreground p-2" />}
                {defs.map((def) => {
                  const allowed = def.sizes;
                  const val = r.sizes[def.key] ?? "";
                  return (
                    <select
                      key={def.key}
                      value={val}
                      onChange={(e) => updateSize(i, def.key, e.target.value)}
                      title={def.label}
                      className={`bg-steel border px-2 py-1.5 text-sm ${
                        val && !allowed.includes(val) ? "border-amber-500 text-amber-400" : "border-line text-foreground"
                      }`}
                    >
                      <option value="">{def.label}: -</option>
                      {val && !allowed.includes(val) && <option value={val}>⚠ {formatSize(val)}</option>}
                      {allowed.map((s) => (
                        <option key={s} value={s}>
                          {formatOrderSize(def.key, s)}
                        </option>
                      ))}
                    </select>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setPreview((p) => (p ? p.filter((_, j) => j !== i) : p))}
                  className="text-muted hover:text-brand px-1"
                  aria-label={`Remove ${r.name}`}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={confirm}
              disabled={busy !== "" || preview.length === 0}
              className="clip-slant bg-brand text-on-brand display text-sm px-5 py-2.5 hover:bg-brand-dark disabled:opacity-50"
            >
              {busy === "saving" ? "Adding..." : confirmLabel ?? `Confirm and add ${count} ${count === 1 ? "row" : "rows"}`}
            </button>
            <button
              type="button"
              onClick={() => { setPreview(null); setEvery(false); draft?.setSheet(null); setSheet(null); setError(""); }}
              disabled={busy !== ""}
              className="text-xs display text-muted border border-line px-3 py-2 hover:border-brand/50"
            >
              Start over
            </button>
          </div>
        </div>
      )}

      {error && <p className="mt-2 text-sm text-brand">{error}</p>}
    </div>
  );
}
