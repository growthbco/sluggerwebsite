"use client";

import { useRef, useState } from "react";
import NextImage from "next/image";
import { upload } from "@vercel/blob/client";
import { DropZone, firstImageFile } from "@/components/drop-zone";
import { StaffProofComposer } from "@/components/slugger-proof";
import type { AiStudioVersion } from "@/db/schema";
import { proofItem, validProofColors, type ProofSpec } from "@/lib/slugger-proof";
import { hatReferenceAsset, SPORT_MENU } from "@/lib/product-mockups";

type Props = {
  token: string;
  teamName: string;
  latestChangeRequest?: string;
  initialVersions?: AiStudioVersion[];
  lastSentByRender?: Record<string, ProofSpec>;
  lastMasterByRender?: Record<string, string | undefined>;
  briefSport?: string;
  briefStyle?: string;
  briefColors?: string[];
  /** The client's inspiration uploads - one tap to use as the reference. */
  inspirationImages?: string[];
};

// Cross-origin Blob links need attachment disposition for a direct download.
function studioDownload(url: string) {
  if (!url.includes(".public.blob.vercel-storage.com/")) return url;
  return url + (url.includes("?") ? "&" : "?") + "download=1";
}

/** Staff-only AI design studio on the designer's manage page. Generate a
 *  mockup from the brief, refine it with change instructions, and every
 *  version is saved to the design request - so anyone on the team can pick up
 *  exactly where the design left off. */
export function AiDesignStudio({
  token, teamName, latestChangeRequest, initialVersions = [], inspirationImages = [],
  lastSentByRender = {}, lastMasterByRender = {}, briefSport, briefStyle, briefColors = [],
}: Props) {
  const [versions, setVersions] = useState<AiStudioVersion[]>(initialVersions);
  const [activeIdx, setActiveIdx] = useState(initialVersions.length - 1);
  const [instruction, setInstruction] = useState(latestChangeRequest ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);
  const [sentSpecs, setSentSpecs] = useState(lastSentByRender);
  const [masters, setMasters] = useState(lastMasterByRender);

  // Staff-supplied reference image + colors (optional overrides).
  const [refImage, setRefImage] = useState<string | null>(null);
  // Sport -> item -> style cascade state.
  const [sportKey, setSportKey] = useState<string>(SPORT_MENU[0].key);
  const [itemIdx, setItemIdx] = useState(0);
  const [style, setStyle] = useState<string>(SPORT_MENU[0].items[0].styles[0]);
  const currentSport = SPORT_MENU.find((s) => s.key === sportKey) ?? SPORT_MENU[0];
  const currentItem = currentSport.items[itemIdx] ?? currentSport.items[0];
  const product = currentItem.product;
  const selectedHatReference = product === "hat" ? hatReferenceAsset(style) : null;
  const pickSport = (key: string) => {
    const sp = SPORT_MENU.find((s) => s.key === key) ?? SPORT_MENU[0];
    setSportKey(key);
    setItemIdx(0);
    setStyle(sp.items[0].styles[0]);
  };
  const pickItem = (idx: number) => {
    setItemIdx(idx);
    setStyle(currentSport.items[idx].styles[0]);
  };
  // Jersey cut - "" = whatever the customer's brief says.
  const [useColors, setUseColors] = useState(false);
  const [primary, setPrimary] = useState("#1f4fd8");
  const [accent, setAccent] = useState("#d81f1f");
  const fileRef = useRef<HTMLInputElement>(null);

  const active = versions[activeIdx];
  const latestMaster = active && masters[active.url];
  const proof = active && (sentSpecs[active.url] ?? {
    team: teamName,
    sport: active.proofSport || active.sport || briefSport || "Team apparel",
    item: proofItem(active.product ?? "jersey", active.style ?? (!active.product || active.product === "jersey" ? briefStyle : undefined)),
    option: active.option ?? activeIdx + 1,
    revision: active.revision ?? 1,
    colors: validProofColors(active.colorHexes ?? briefColors),
  });

  // Which client-inspiration thumbnail is currently the reference (if any).
  const [inspoIdx, setInspoIdx] = useState<number | null>(null);

  // Downscale a data URL to keep the request small; a reference only needs to
  // convey the vibe.
  function downscale(dataUrl: string, done: (out: string) => void) {
    const img = new Image();
    img.onload = () => {
      const max = 1024;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) { done(dataUrl); return; }
      ctx.drawImage(img, 0, 0, w, h);
      done(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => done(dataUrl);
    img.src = dataUrl;
  }

  async function onPickFile(file: File) {
    const dataUrl: string = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.onerror = reject;
      r.readAsDataURL(file);
    });
    setInspoIdx(null);
    downscale(dataUrl, setRefImage);
  }

  /** One tap: use one of the client's inspiration uploads as the reference -
   *  no download/re-upload round trip. */
  async function selectInspiration(url: string, idx: number) {
    try {
      setError(null);
      const res = await fetch(url);
      const blob = await res.blob();
      const dataUrl: string = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.onerror = reject;
        r.readAsDataURL(blob);
      });
      downscale(dataUrl, (out) => { setRefImage(out); setInspoIdx(idx); });
    } catch {
      setError("Couldn't load that inspiration image - try downloading it instead.");
    }
  }

  async function run(action: "generate" | "refine") {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const res = await fetch(`/api/design-request/${token}/ai-design`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          instruction,
          // Identify the version only. The server resolves its latest clean art.
          baseUrl: action === "refine" ? active?.url : undefined,
          // Refine keeps the active version's product; generate uses the picker.
          product: action === "refine" ? (active?.product ?? product) : product,
          // Send the uploaded reference on BOTH actions: on refine it becomes
          // the image being edited ("look at this and change X").
          refImage: refImage ?? undefined,
          colors: action === "generate" && useColors ? [primary, accent] : undefined,
          // On a fresh mockup, send the picked sport + style. Refine keeps the
          // active version as-is.
          sport: action === "generate" ? currentItem.sport : undefined,
          proofSport: action === "generate" ? (currentSport.key === "extras" ? "Team apparel" : currentSport.label) : undefined,
          // "Standard" is the default look - send no explicit style so the
          // prompt stays clean (avoids "shorts, Standard").
          style: action === "generate" && style && style !== "Standard" ? style : undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok || !d.version) { setError(d.error ?? "Generation failed"); return; }
      const next = d.versions ?? [...versions, d.version];
      setVersions(next);
      setActiveIdx(next.length - 1);
      setInstruction("");
      if (d.usedFallback) setNote("Made with the backup model (Pro busy) - lettering may be slightly softer.");
    } catch {
      setError("Connection problem - try again");
    } finally {
      setBusy(false);
    }
  }

  async function sendAsProof(file: File, label: string, spec: ProofSpec) {
    if (!active || busy) throw new Error("Wait for the active design to finish.");
    const proofLabel = label.trim() || `${spec.item} • Option ${spec.option} • R${spec.revision}`;
    if (proofLabel.length > 60) throw new Error("Use a proof label of 60 characters or fewer.");
    setBusy(true); setError(null); setNote(null);
    try {
      // Upload exactly what staff reviewed, never the source or clean master.
      const { url } = await upload(`design-proofs/${file.name}`, file, {
        access: "public",
        handleUploadUrl: "/api/design-request/upload",
      });
      const res = await fetch(`/api/design-request/${token}/proof`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          urls: [url], labels: { [url]: proofLabel },
          studioProof: { sourceUrl: active.url, spec },
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || data?.ok !== true) throw new Error(data?.error || "Check sent proofs before trying again. Delivery could not be confirmed.");
      setSentSpecs(current => ({ ...current, [active.url]: spec }));
      setMasters(current => ({ ...current, [active.url]: data.masterUrl }));
      return String(data.notice || "Proof saved. Check delivery in the request history.");
    } finally { setBusy(false); }
  }

  const input = "w-full bg-steel border border-line px-3 py-2.5 text-base sm:text-sm text-foreground placeholder:text-muted/60 focus:border-brand focus:outline-none";

  return (
    <section className="mt-10 border border-brand/40 bg-brand/[0.04] p-5">
      <div className="flex items-center gap-2">
        <span className="display text-brand text-sm">⚡ STAFF</span>
        <h2 className="display text-xl text-foreground">AI Design Studio</h2>
      </div>
      <p className="mt-1 text-sm text-muted">
        Create or revise {teamName}&apos;s mockup with AI. Every version is saved here, so anyone on
        the team can pick up exactly where the design left off.
      </p>

      <div className={active ? "mt-5 grid grid-cols-1 gap-6" : "mt-5 grid gap-6 lg:grid-cols-2"}>
        <div className="min-w-0 space-y-3">
          {active ? (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <button type="button" onClick={() => setZoom(active.url)} className="flex items-center gap-2 text-brand underline underline-offset-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={active.url} alt="" className="h-12 w-16 rounded border border-line bg-white object-contain" />
                Enlarge original
              </button>
              <a href={studioDownload(active.cleanUrl || active.url)} download target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-2">
                {active.cleanUrl ? "Download original (clean)" : "Download original"}
              </a>
              {latestMaster && (
                <a href={studioDownload(latestMaster)} download target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-2">
                  Download latest sent colors (clean)
                </a>
              )}
            </div>
          ) : (
            <div className="grid aspect-[4/3] place-items-center rounded border border-line text-center text-sm text-muted">
              {busy ? "Generating artwork…" : "Generate a mockup from the brief to prepare a proof."}
            </div>
          )}
          {versions.length > 1 && (
            <div className="mt-3">
              <p className="display text-xs text-muted tracking-wide">VERSION HISTORY</p>
              <div className="mt-1.5 flex gap-2 overflow-x-auto pb-1">
                {versions.map((v, i) => (
                  <button key={v.url} type="button" disabled={busy} aria-pressed={i === activeIdx} onClick={() => setActiveIdx(i)} title={v.note}
                    className={`shrink-0 h-16 w-[5.3rem] bg-white rounded overflow-hidden border-2 ${i === activeIdx ? "border-brand" : "border-line opacity-70 hover:opacity-100"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={v.url} alt={`v${i + 1}`} className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            </div>
          )}
          {active && proof && (
            <fieldset className="min-w-0" disabled={busy}>
              <StaffProofComposer key={active.url} image={active.url} initial={proof} onSend={sendAsProof} />
            </fieldset>
          )}
        </div>

        <div className="min-w-0 space-y-3">
          <div>
            <label className="display text-xs text-muted tracking-wide">
              {active ? "DESCRIBE THE CHANGE (from the customer's request)" : "EXTRA DIRECTION (optional)"}
            </label>
            <textarea value={instruction} onChange={(e) => setInstruction(e.target.value)} rows={4} maxLength={800}
              placeholder={active ? "e.g. make the sleeves red, add pinstripes, bigger number…" : "e.g. horror theme, blood drips, distressed texture…"}
              className={`${input} resize-y`} />
          </div>

          {/* Product type + staff reference + colors - applied to a fresh mockup
              (Generate / Start a fresh mockup). Refine ignores these. */}
          <div className="space-y-3 border border-line rounded p-3 bg-steel/40">
              <div className="space-y-3">
                {/* Step 1: Sport */}
                <div>
                  <label className="display text-xs text-muted tracking-wide">SPORT {active ? "(for a fresh mockup)" : ""}</label>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {SPORT_MENU.map((s) => (
                      <button key={s.key} type="button" onClick={() => pickSport(s.key)}
                        className={`text-sm px-3 py-1.5 rounded border ${sportKey === s.key ? "bg-brand text-on-brand border-brand" : "border-line text-foreground hover:bg-brand/10"}`}>
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
                {/* Step 2: Item within the sport */}
                <div>
                  <label className="display text-xs text-muted tracking-wide">ITEM</label>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {currentSport.items.map((it, idx) => (
                      <button key={it.label} type="button" onClick={() => pickItem(idx)}
                        className={`text-sm px-3 py-1.5 rounded border ${itemIdx === idx ? "bg-brand text-on-brand border-brand" : "border-line text-foreground hover:bg-brand/10"}`}>
                        {it.label}
                      </button>
                    ))}
                  </div>
                </div>
                {/* Step 3: Style (always shown) */}
                <div>
                  <label className="display text-xs text-muted tracking-wide">STYLE</label>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {currentItem.styles.map((s) => (
                      <button key={s} type="button" onClick={() => setStyle(s)}
                        className={`text-sm px-3 py-1.5 rounded border ${style === s ? "bg-brand text-on-brand border-brand" : "border-line text-foreground hover:bg-brand/10"}`}>
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
                {selectedHatReference ? (
                  <div className="flex items-center gap-3 border border-brand/35 bg-brand/[0.05] p-3">
                    <NextImage src={selectedHatReference.src} alt={selectedHatReference.label} width={64} height={64} className="h-16 w-16 shrink-0 bg-white object-contain" />
                    <div>
                      <p className="display text-sm text-foreground">{selectedHatReference.label}</p>
                      <p className="mt-1 text-xs text-muted">Automatically used for the cap shape and construction. Its existing logo and colors are ignored.</p>
                    </div>
                  </div>
                ) : null}
              </div>
              <div>
                <label className="display text-xs text-muted tracking-wide">REFERENCE IMAGE (optional)</label>
                <DropZone
                  onFiles={(fs) => { const f = firstImageFile(fs); if (f) onPickFile(f); }}
                  className="mt-1.5 flex items-center gap-3 rounded"
                >
                  {refImage ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={refImage} alt="reference" className="h-14 w-14 object-cover rounded border border-line" />
                      <button type="button" onClick={() => { setRefImage(null); setInspoIdx(null); if (fileRef.current) fileRef.current.value = ""; }} className="text-sm text-brand underline underline-offset-2">Remove</button>
                    </>
                  ) : (
                    <>
                      <button type="button" onClick={() => fileRef.current?.click()} className="text-sm border border-brand/70 text-foreground hover:bg-brand/10 px-3 py-1.5 rounded">
                        Upload a reference
                      </button>
                      <span className="text-xs text-muted">or drag &amp; drop an image here</span>
                    </>
                  )}
                  <input ref={fileRef} type="file" accept="image/*" className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) onPickFile(f); }} />
                </DropZone>
                {inspirationImages.length > 0 && (
                  <div className="mt-2">
                    <p className="text-xs text-muted">…or tap an image the client sent (inspiration + message attachments) to use it directly:</p>
                    <div className="mt-1.5 flex flex-wrap gap-2.5">
                      {inspirationImages.filter((u) => !/\.(pdf|ai|eps|svg|zip|mp4|mov)($|\?)/i.test(u)).map((u, i) => (
                        <div key={u} className="relative h-24 w-24">
                          <button
                            type="button"
                            onClick={() => selectInspiration(u, i)}
                            title="Use as the reference image"
                            className={`h-full w-full rounded overflow-hidden border-2 bg-white ${inspoIdx === i ? "border-brand ring-1 ring-brand" : "border-line hover:border-brand/60"}`}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={u} alt={`Client inspiration ${i + 1}`} className="h-full w-full object-contain" />
                            {inspoIdx === i && <span className="absolute inset-0 bg-brand/25" />}
                          </button>
                          {/* Enlarge without selecting - opens the full-screen viewer. */}
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setZoom(u); }}
                            title="Enlarge"
                            className="absolute top-0.5 right-0.5 grid place-items-center h-5 w-5 rounded bg-black/60 text-white hover:bg-black/80"
                          >
                            <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3M11 8v6M8 11h6" /></svg>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <p className="mt-1 text-xs text-muted">On a fresh mockup: a jersey/sketch to riff on. On Generate revision: a logo/graphic to add to the current design.</p>
              </div>
              <div>
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input type="checkbox" checked={useColors} onChange={(e) => setUseColors(e.target.checked)} />
                  Set colors for the AI artwork
                </label>
                {useColors && (
                  <div className="mt-2 flex items-center gap-4 text-sm text-muted">
                    <label className="flex items-center gap-2">Primary
                      <input type="color" value={primary} onChange={(e) => setPrimary(e.target.value)} className="h-8 w-10 bg-transparent border border-line rounded" />
                    </label>
                    <label className="flex items-center gap-2">Accent
                      <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} className="h-8 w-10 bg-transparent border border-line rounded" />
                    </label>
                  </div>
                )}
              </div>
          </div>

          {active && (
            <p className="text-sm text-muted">
              AI revisions start from {latestMaster ? "the last colors sent for this version" : "the original artwork"}.
              Unsent color edits stay in the proof preview.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {active && (
              <button type="button" onClick={() => run("refine")} disabled={busy || !instruction.trim()}
                className="bg-brand hover:bg-brand-dark text-on-brand display px-5 py-2.5 rounded disabled:opacity-50">
                {busy ? "Working…" : "Generate revision"}
              </button>
            )}
            <button type="button" onClick={() => run("generate")} disabled={busy}
              className={`display px-5 py-2.5 rounded disabled:opacity-50 ${active ? "border border-brand/70 text-foreground hover:bg-brand/10" : "bg-brand hover:bg-brand-dark text-on-brand"}`}>
              {active ? "Start a fresh mockup" : busy ? "Working…" : "Generate mockup from brief"}
            </button>
          </div>
          {error && <p className="text-sm text-red-400">{error}</p>}
          {note && <p className="text-sm text-green-400">{note}</p>}
          <p className="text-xs text-muted">
            Jerseys, hats, hype chains, hoodies, pants, socks - in the team&apos;s colors, seeded with the customer&apos;s logo/reference plus anything you add above. ~13¢ each.
          </p>
        </div>
      </div>

      {/* Click-to-enlarge lightbox. */}
      {zoom && (
        <div
          onClick={() => setZoom(null)}
          className="fixed inset-0 z-50 bg-black/80 grid place-items-center p-4 cursor-zoom-out"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoom} alt="AI mockup enlarged" className="max-h-[92vh] max-w-[95vw] object-contain rounded shadow-2xl" />
        </div>
      )}
    </section>
  );
}
