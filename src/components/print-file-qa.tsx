"use client";

import { useState } from "react";
import { DropZone } from "@/components/drop-zone";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { upload } from "@vercel/blob/client";

type Mismatch = {
  kind: "missing" | "extra" | "wrong_size" | "wrong_number" | "name_typo" | "wrong_name_placement" | "unexpected_name" | "unverified_name_placement";
  roster?: { name?: string; number?: string; size?: string };
  printed?: { name?: string; number?: string; size?: string };
  detail: string;
};

type VerifyResult = {
  ok: boolean;
  summary: string;
  extracted: { name: string; number: string; size: string }[];
  mismatches: Mismatch[];
  dismissed?: number[];
  verifiedAt: string;
  model: string;
};

type RosterEntry = { name: string; number: string; size: string; item?: string };

type Props = {
  token: string; // team order manage token (or store token)
  basePath?: string; // API base; defaults to the team-order endpoints
  group?: string; // store design group key (sent to store verify/override APIs)
  rosterCount: number;
  roster?: RosterEntry[];
  addonCount?: number; // roster rows added as paid add-ons (enables add-ons-only mode)
  addonRoster?: RosterEntry[]; // the new add-on pieces shown when add-ons-only is on
  initialPrintFileUrls?: string[] | null;
  initialResult?: VerifyResult | null;
};

const KIND_LABEL: Record<Mismatch["kind"], string> = {
  missing: "Missing from print",
  extra: "Extra on print",
  wrong_size: "Wrong size",
  wrong_number: "Wrong number",
  name_typo: "Name typo",
  wrong_name_placement: "Name on wrong side",
  unexpected_name: "Unexpected printed name",
  unverified_name_placement: "Name placement needs review",
};

export function PrintFileQA({ token, basePath, group, rosterCount, roster = [], addonCount = 0, addonRoster = [], initialPrintFileUrls, initialResult }: Props) {
  const api = basePath ?? `/api/team-order/${token}`;
  const [printFileUrls, setPrintFileUrls] = useState<string[]>(initialPrintFileUrls ?? []);
  // When paid add-ons exist, the designer can verify a sheet of just the added
  // pieces without re-flagging the already-printed originals. Default ON when
  // there ARE add-ons, so the current add-on roster shows instead of the full
  // (already-produced) roster.
  const [addonsOnly, setAddonsOnly] = useState(addonCount > 0);
  const [status, setStatus] = useState<"idle" | "uploading" | "verifying" | "done" | "error">(
    initialResult ? "done" : "idle",
  );
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VerifyResult | null>(initialResult ?? null);
  const [dismissed, setDismissed] = useState<number[]>(initialResult?.dismissed ?? []);
  const router = useRouter();

  // A flagged issue the human marks OK (e.g. the AI misread a funky font).
  async function toggleDismiss(i: number) {
    const next = dismissed.includes(i) ? dismissed.filter((x) => x !== i) : [...dismissed, i];
    setDismissed(next);
    try {
      await fetch(`${api}/print-file-override`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dismissed: next, group }),
      });
      router.refresh(); // update the pipeline gate above
    } catch {
      /* local state already updated; a reload will re-sync */
    }
  }

  // Upload one or more sheets; each is appended to the list.
  async function onFilesChange(files: FileList | null) {
    if (!files || files.length === 0) return;
    setError(null);
    setStatus("uploading");
    try {
      const uploaded: string[] = [];
      for (const file of Array.from(files).slice(0, 10)) {
        const blob = await upload(`print-files/${Date.now()}-${file.name}`, file, {
          access: "public",
          handleUploadUrl: "/api/design-request/upload",
        });
        uploaded.push(blob.url);
      }
      setPrintFileUrls((prev) => [...prev, ...uploaded].slice(0, 10));
      setStatus("idle");
    } catch (e) {
      setError((e as Error).message);
      setStatus("error");
    }
  }

  function removeFile(url: string) {
    setPrintFileUrls((prev) => prev.filter((u) => u !== url));
  }

  async function verify() {
    if (printFileUrls.length === 0) return;
    setError(null);
    setStatus("verifying");
    try {
      const res = await fetch(`${api}/verify-print-file`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ printFileUrls, group, scope: addonsOnly ? "addons" : "full" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Verification failed");
      setResult(data.result);
      setDismissed(data.result?.dismissed ?? []); // fresh run clears overrides
      setStatus("done");
    } catch (e) {
      setError((e as Error).message);
      setStatus("error");
    }
  }

  return (
    <section className="bg-steel border border-line p-5 space-y-4">
      <header>
        <h2 className="display text-lg text-foreground">Print File QA</h2>
        <p className="text-sm text-muted mt-1">
          Upload the print-file layout - <strong className="text-foreground">a high-quality PDF reads best</strong>{" "}
          (photos can be blurry). Our AI reads every jersey and cross-checks it against the submitted
          roster, flagging typos, wrong sizes, or missing players before production. The submitted
          roster is below so you can also eyeball it yourself, and every uploaded file stays openable.
        </p>
      </header>

      {/* Side-by-side compare: what the coach submitted vs what's on the print
          file, so staff can double-check the AI (or catch anything it misses). */}
      <div className="grid sm:grid-cols-2 gap-4">
        <RosterTable
          title={addonsOnly ? `New add-on pieces (${addonRoster.length})` : `Submitted roster (${roster.length})`}
          rows={addonsOnly ? addonRoster : roster}
          emptyText={addonsOnly ? "No new add-on pieces." : "No roster on file."}
        />
        <RosterTable
          title={result ? `On the print file (${result.extracted.length})` : "On the print file"}
          rows={result?.extracted ?? []}
          emptyText="Upload + verify to read the print file."
        />
      </div>

      {/* Upload + preview. Multiple sheets allowed - a print file can span
          two, three, or four files. */}
      <div className="flex flex-col sm:flex-row gap-4">
        <DropZone onFiles={onFilesChange} disabled={status === "uploading" || status === "verifying"} className="flex-1">
          <label className="block cursor-pointer">
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,application/pdf"
              multiple
              className="hidden"
              disabled={status === "uploading" || status === "verifying"}
              onChange={(e) => onFilesChange(e.target.files)}
            />
            <span className="block bg-ink border border-line px-3 py-2.5 text-sm text-foreground/80 text-center hover:bg-ink/80">
              {status === "uploading"
                ? "Uploading…"
                : printFileUrls.length
                ? "Add another sheet"
                : "Upload or drop print file(s)"}
            </span>
          </label>
        </DropZone>
        <button
          onClick={verify}
          disabled={printFileUrls.length === 0 || status === "verifying" || status === "uploading"}
          className="clip-slant bg-brand text-on-brand display text-sm px-5 py-2.5 hover:bg-brand-dark disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {status === "verifying"
            ? "Verifying…"
            : result
            ? "Re-verify"
            : `Verify${printFileUrls.length > 1 ? ` ${printFileUrls.length} sheets` : ""}`}
        </button>
      </div>

      {addonCount > 0 && (
        <label className="flex items-start gap-2 text-sm cursor-pointer -mt-1">
          <input
            type="checkbox"
            checked={addonsOnly}
            onChange={(e) => setAddonsOnly(e.target.checked)}
            className="mt-0.5 accent-[color:var(--brand-gold)]"
          />
          <span className="text-foreground">
            This sheet is <strong>add-ons only</strong>
            <span className="text-muted"> — check just the {addonCount} added piece{addonCount === 1 ? "" : "s"}, not the already-printed roster.</span>
          </span>
        </label>
      )}

      {printFileUrls.length > 0 && (
        <div className="grid sm:grid-cols-2 gap-3">
          {printFileUrls.map((url, i) => {
            const isPdf = /\.pdf(\?|$)/i.test(url);
            return (
              <div key={url} className="relative aspect-[16/9] bg-black/10 border border-line">
                {isPdf ? (
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="absolute inset-0 grid place-items-center hover:bg-foreground/5"
                  >
                    <span className="text-center">
                      <span className="block text-2xl"></span>
                      <span className="text-xs text-brand underline">Open PDF (sheet {i + 1})</span>
                    </span>
                  </a>
                ) : (
                  <a href={url} target="_blank" rel="noopener noreferrer" title="Open full size">
                    <Image
                      src={url}
                      alt={`Print file sheet ${i + 1}`}
                      fill
                      sizes="(max-width: 768px) 100vw, 360px"
                      className="object-contain"
                      unoptimized
                    />
                  </a>
                )}
                <span className="absolute top-1 left-1 text-[10px] bg-ink/80 text-foreground px-1.5 py-0.5">
                  Sheet {i + 1}
                </span>
                <button
                  type="button"
                  onClick={() => removeFile(url)}
                  disabled={status === "verifying" || status === "uploading"}
                  className="absolute top-1 right-1 text-xs bg-ink/80 text-muted hover:text-brand px-1.5 py-0.5"
                  aria-label={`Remove sheet ${i + 1}`}
                >
                  ✕
                </button>
              </div>
            );
          })}
        </div>
      )}

      {error && <p className="text-sm text-red-400">{error}</p>}

      {/* Result */}
      {result &&
        (() => {
          const unresolved = result.mismatches.filter((_, i) => !dismissed.includes(i)).length;
          const effectiveOk = result.ok || unresolved === 0;
          const clearedByOverride = !result.ok && unresolved === 0;
          return (
            <div
              className={`rounded border p-4 ${
                effectiveOk ? "border-green-500/40 bg-green-500/5" : "border-amber-500/40 bg-amber-500/5"
              }`}
            >
              <p className="display text-foreground">
                {effectiveOk ? "" : ""}
                {clearedByOverride
                  ? `All ${result.mismatches.length} flagged item${result.mismatches.length === 1 ? "" : "s"} reviewed and marked OK - clear for production.`
                  : unresolved > 0 && dismissed.length > 0
                  ? `${unresolved} issue${unresolved === 1 ? "" : "s"} left (${dismissed.length} marked OK).`
                  : result.summary}
              </p>
              <p className="text-xs text-muted mt-1">
                Verified {new Date(result.verifiedAt).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
              </p>

              {result.mismatches.length > 0 && (
                <ul className="mt-3 space-y-2">
                  {result.mismatches.map((m, i) => {
                    const isOk = dismissed.includes(i);
                    return (
                      <li
                        key={i}
                        className={`text-sm border-l-2 pl-3 flex items-start justify-between gap-3 ${
                          isOk ? "border-green-500/40 opacity-60" : "border-amber-500/60"
                        }`}
                      >
                        <div>
                          <span
                            className={`display text-xs uppercase tracking-wider ${
                              isOk ? "text-green-400" : "text-amber-300"
                            }`}
                          >
                            {isOk ? "Marked OK" : KIND_LABEL[m.kind]}
                          </span>
                          <p className={`text-foreground/90 ${isOk ? "line-through" : ""}`}>{m.detail}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleDismiss(i)}
                          className="shrink-0 text-xs display border border-line px-2.5 py-1 hover:border-brand/50"
                        >
                          {isOk ? "Undo" : "This is correct"}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              <p className="text-xs text-muted mt-3">
                The AI can misread funky fonts - use “This is correct” on anything it flagged wrongly.
                Full comparison is in the two tables above.
              </p>
            </div>
          );
        })()}
    </section>
  );
}

function RosterTable({ title, rows, emptyText }: { title: string; rows: RosterEntry[]; emptyText: string }) {
  const showItem = rows.some((r) => r.item);
  return (
    <div className="border border-line">
      <p className="display text-xs text-foreground bg-ink px-3 py-2 border-b border-line">{title}</p>
      {rows.length === 0 ? (
        <p className="text-xs text-muted px-3 py-3">{emptyText}</p>
      ) : (
        <div className="max-h-72 overflow-y-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-muted sticky top-0 bg-steel">
                {showItem && <th className="px-3 py-1.5">Item</th>}
                <th className="px-3 py-1.5">Name</th>
                <th className="px-3 py-1.5">#</th>
                <th className="px-3 py-1.5">Size</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-t border-line/50">
                  {showItem && <td className="px-3 py-1.5 text-foreground">{r.item || "-"}</td>}
                  <td className="px-3 py-1.5 text-foreground uppercase">{r.name || "-"}</td>
                  <td className="px-3 py-1.5 text-muted">{r.number || "-"}</td>
                  <td className="px-3 py-1.5 text-muted">{r.size || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
