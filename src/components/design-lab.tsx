"use client";

import { useRef, useState, useEffect } from "react";
import Image from "next/image";
import { DropZone, firstImageFile } from "@/components/drop-zone";
import { SmsConsentNote } from "@/components/sms-consent";
import { hatReferenceAsset, SPORT_MENU } from "@/lib/product-mockups";
import { AI_CONCEPT_CONSENT, AI_CONCEPT_CONSENT_VERSION } from "@/lib/ai-concept-handoff";

/** Private AI jersey designer preview. Each generation ~13 cents; the API
 *  enforces a daily cap and requires the test key or an admin session. */
export function DesignLab({ testKey, ladder, paidJustNow }: { testKey?: string; ladder?: boolean; paidJustNow?: boolean }) {
  // Sport -> Item -> Style cascade (shared with the staff studio via SPORT_MENU).
  const [sportKey, setSportKey] = useState<string>(SPORT_MENU[0].key);
  const [itemIdx, setItemIdx] = useState(0);
  const [style, setStyle] = useState<string>(SPORT_MENU[0].items[0].styles[0]);
  const currentSport = SPORT_MENU.find((s) => s.key === sportKey) ?? SPORT_MENU[0];
  const currentItem = currentSport.items[itemIdx] ?? currentSport.items[0];
  const product = currentItem.product;
  const sport = currentItem.sport ?? "baseball"; // sport string sent to the AI
  const isHat = product === "hat";
  const selectedHatReference = isHat ? hatReferenceAsset(style) : null;
  const [primaryColor, setPrimaryColor] = useState("#0A0A0A");
  const [secondaryColor, setSecondaryColor] = useState("#B8A36C");
  const [extraColors, setExtraColors] = useState<string[]>([]);
  const [teamName, setTeamName] = useState("");
  const [backNumber, setBackNumber] = useState("");
  const [idea, setIdea] = useState("");
  const [logo, setLogo] = useState<string | null>(null);
  const [reference, setReference] = useState<string | null>(null);
  const [image, setImage] = useState<string | null>(null);
  const [cleanToken, setCleanToken] = useState<string | undefined>(undefined);
  const [history, setHistory] = useState<{ img: string; token?: string }[]>([]);
  const [refinement, setRefinement] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [need, setNeed] = useState<"email" | "upgrade" | null>(null);
  const [proceedOpen, setProceedOpen] = useState(false);
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [estimatedPieces, setEstimatedPieces] = useState("10-14");
  const [submitting, setSubmitting] = useState(false);
  const [decision, setDecision] = useState<"approve" | "changes">("approve");
  const [approvedImage, setApprovedImage] = useState<string | null>(null);
  const [changeNotes, setChangeNotes] = useState("");
  const [submitted, setSubmitted] = useState<{ reference: string; statusUrl?: string; checkoutUrl?: string; appearanceApproved?: boolean } | null>(null);
  const [email, setEmail] = useState("");
  const [leadFirst, setLeadFirst] = useState("");
  const [leadLast, setLeadLast] = useState("");
  const [leadPhone, setLeadPhone] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [smsOptIn, setSmsOptIn] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  function resetConceptForNewProduct() {
    setImage(null);
    setCleanToken(undefined);
    setHistory([]);
    setRefinement("");
    setSubmitted(null);
    setProceedOpen(false);
    setError(null);
  }

  function pickSport(key: string) {
    const sp = SPORT_MENU.find((s) => s.key === key) ?? SPORT_MENU[0];
    resetConceptForNewProduct();
    setSportKey(key);
    setItemIdx(0);
    setStyle(sp.items[0].styles[0]);
  }

  function pickItem(idx: number) {
    resetConceptForNewProduct();
    setItemIdx(idx);
    setStyle(currentSport.items[idx].styles[0]);
  }

  function pickStyle(nextStyle: string) {
    if (nextStyle === style) return;
    resetConceptForNewProduct();
    setStyle(nextStyle);
  }

  // Persist the whole working session to localStorage so an accidental reload
  // or a new window doesn't wipe the design in progress. Restored on mount.
  const LS_KEY = "slugger_jersey_maker_v1";
  const restored = useRef(false);
  /* eslint-disable react-hooks/set-state-in-effect -- this one-time effect hydrates client-only localStorage state after SSR */
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (d.sportKey && SPORT_MENU.some((s) => s.key === d.sportKey)) setSportKey(d.sportKey);
      if (typeof d.itemIdx === "number") setItemIdx(d.itemIdx);
      if (d.style) setStyle(d.style);
      if (d.primaryColor) setPrimaryColor(d.primaryColor);
      if (d.secondaryColor) setSecondaryColor(d.secondaryColor);
      if (Array.isArray(d.extraColors)) setExtraColors(d.extraColors);
      if (typeof d.teamName === "string") setTeamName(d.teamName);
      if (typeof d.backNumber === "string") setBackNumber(d.backNumber);
      if (typeof d.idea === "string") setIdea(d.idea);
      if (d.logo) setLogo(d.logo);
      if (d.reference) setReference(d.reference);
      if (d.image) setImage(d.image);
      if (d.cleanToken) setCleanToken(d.cleanToken);
      if (Array.isArray(d.history)) setHistory(d.history);
    } catch { /* ignore corrupt/oversized */ }
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!restored.current) return;
    // Trim history images down until it fits localStorage's ~5MB quota.
    let hist = history;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify({
          sportKey, itemIdx, style, primaryColor, secondaryColor, extraColors, teamName, backNumber, idea,
          logo, reference, image, cleanToken, history: hist,
        }));
        return;
      } catch {
        if (hist.length > 1) hist = hist.slice(0, Math.max(1, Math.floor(hist.length / 2)));
        else break; // even one image too big; give up quietly
      }
    }
  }, [sportKey, itemIdx, style, primaryColor, secondaryColor, extraColors, teamName, backNumber, idea, logo, reference, image, cleanToken, history]);

  const refFileRef = useRef<HTMLInputElement>(null);

  function pickImage(file: File | undefined, set: (v: string) => void) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new window.Image();
      img.onload = () => {
        const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
        set(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  }

  async function generate(refine: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/design-lab/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: testKey,
          ladder: ladder || undefined,
          product, sport, style, primaryColor, secondaryColor, extraColors, teamName, backNumber, idea,
          logo: logo ?? undefined,
          reference: reference ?? undefined,
          ...(refine && image ? { previousImage: image, refinement } : {}),
        }),
      });
      const data = await res.json();
      if (res.status === 403 && data.need) { setNeed(data.need); return; }
      if (!res.ok || !data.image) { setError(data.error ?? "Generation failed"); return; }
      setNeed(null);
      setImage(data.image);
      setCleanToken(data.cleanToken);
      setHistory((h) => [{ img: data.image, token: data.cleanToken }, ...h].slice(0, 12));
      setRefinement("");
    } catch {
      setError("Connection problem - try again");
    } finally {
      setBusy(false);
    }
  }

  const input = "w-full bg-steel border border-line px-3 py-2.5 text-base sm:text-sm text-foreground focus:border-brand focus:outline-none";
  const label = "display text-xs text-muted tracking-wide";

  return (
    <div className="space-y-6">
      {paidJustNow && (
        <div className="border border-green-600/60 bg-green-600/10 text-foreground p-4 rounded">
          <p className="display">✅ Design session active</p>
          <p className="text-sm text-muted mt-1">Unlimited concepts for this project - and your $10 is credited toward your order.</p>
        </div>
      )}
    <div className="grid gap-8 lg:grid-cols-2">
      {/* Controls */}
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className={label}>SPORT</label>
            <select value={sportKey} onChange={(e) => pickSport(e.target.value)} className={input}>
              {SPORT_MENU.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </div>
          <div>
            <label className={label}>ITEM</label>
            <select value={itemIdx} onChange={(e) => pickItem(Number(e.target.value))} className={input}>
              {currentSport.items.map((it, idx) => <option key={it.label} value={idx}>{it.label}</option>)}
            </select>
          </div>
          <div>
            <label className={label}>STYLE</label>
            <select value={style} onChange={(e) => pickStyle(e.target.value)} className={input}>
              {currentItem.styles.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
        </div>
        {selectedHatReference ? (
          <div className="flex items-center gap-3 border border-brand/35 bg-brand/[0.05] p-3">
            <Image src={selectedHatReference.src} alt={selectedHatReference.label} width={80} height={80} className="h-20 w-20 shrink-0 bg-white object-contain" />
            <div>
              <p className="display text-sm text-foreground">Using our {selectedHatReference.label}</p>
              <p className="mt-1 text-xs text-muted">The generator matches this hat&apos;s construction and shape, then replaces its existing artwork with your team design.</p>
            </div>
          </div>
        ) : null}
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className={label}>PRIMARY</label>
            <div className="flex items-center gap-2">
              <input type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="h-10 w-12 bg-steel border border-line cursor-pointer rounded" />
              <span className="text-xs text-muted font-mono">{primaryColor}</span>
            </div>
          </div>
          <div>
            <label className={label}>ACCENT</label>
            <div className="flex items-center gap-2">
              <input type="color" value={secondaryColor} onChange={(e) => setSecondaryColor(e.target.value)} className="h-10 w-12 bg-steel border border-line cursor-pointer rounded" />
              <span className="text-xs text-muted font-mono">{secondaryColor}</span>
            </div>
          </div>
          {extraColors.map((col, i) => (
            <div key={i}>
              <label className={label}>COLOR {i + 3}</label>
              <div className="flex items-center gap-2">
                <input type="color" value={col} onChange={(e) => setExtraColors((a) => a.map((v, j) => (j === i ? e.target.value : v)))} className="h-10 w-12 bg-steel border border-line cursor-pointer rounded" />
                <button type="button" onClick={() => setExtraColors((a) => a.filter((_, j) => j !== i))} className="text-xs text-muted underline">remove</button>
              </div>
            </div>
          ))}
          {extraColors.length < 2 && (
            <button type="button" onClick={() => setExtraColors((a) => [...a, "#FFFFFF"])} className="h-10 border border-dashed border-line text-muted display text-xs px-3 hover:border-brand/60">
              + Color
            </button>
          )}
        </div>
        <div className="grid grid-cols-[1fr_7rem] gap-3">
          <div>
            <label className={label}>{isHat ? "TEAM NAME / FRONT TEXT" : "TEAM NAME (ON THE CHEST)"}</label>
            <input value={teamName} onChange={(e) => setTeamName(e.target.value)} placeholder="e.g. MONSTARS" className={input} maxLength={30} />
          </div>
          <div>
            <label className={label}>BACK #</label>
            <input value={backNumber} onChange={(e) => setBackNumber(e.target.value)} placeholder="12" className={input} maxLength={4} />
          </div>
        </div>
        <div>
          <label className={label}>DESCRIBE YOUR IDEA</label>
          <textarea value={idea} onChange={(e) => setIdea(e.target.value)} rows={3} maxLength={500}
            placeholder={isHat ? "e.g. black crown, red brim, 3D puff logo, player number on the back…" : "e.g. lightning bolts down the sides, faded smoke pattern, retro 90s vibe, pinstripes…"} className={`${input} resize-y`} />
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className={label}>TEAM LOGO OR SKETCH (OPTIONAL)</label>
            <DropZone onFiles={(fs) => pickImage(firstImageFile(fs), setLogo)} className="flex items-center gap-2 mt-1">
              <button type="button" onClick={() => fileRef.current?.click()} className="border border-line text-foreground display text-sm px-3 py-2.5 hover:border-brand/60">
                {logo ? "Change" : "Upload logo"}
              </button>
              {logo && (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={logo} alt="Logo preview" className="h-10 w-10 object-contain bg-white rounded" />
                  <button type="button" onClick={() => setLogo(null)} className="text-xs text-muted underline">remove</button>
                </>
              )}
            </DropZone>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
              onChange={(e) => pickImage(e.target.files?.[0], setLogo)} />
          </div>
          <div>
            <label className={label}>REFERENCE {isHat ? "HAT" : "JERSEY"} (OPTIONAL)</label>
            <DropZone onFiles={(fs) => pickImage(firstImageFile(fs), setReference)} className="flex items-center gap-2 mt-1">
              <button type="button" onClick={() => refFileRef.current?.click()} className="border border-line text-foreground display text-sm px-3 py-2.5 hover:border-brand/60">
                {reference ? "Change" : "Upload reference"}
              </button>
              {reference && (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={reference} alt="Reference preview" className="h-10 w-10 object-contain bg-white rounded" />
                  <button type="button" onClick={() => setReference(null)} className="text-xs text-muted underline">remove</button>
                </>
              )}
            </DropZone>
            <p className="mt-1 text-[11px] text-muted">A {isHat ? "hat" : "jersey"} you like - we restyle its look in your colors.</p>
            <input ref={refFileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
              onChange={(e) => pickImage(e.target.files?.[0], setReference)} />
          </div>
        </div>
        <button type="button" onClick={() => generate(false)} disabled={busy}
          className="w-full clip-slant bg-brand hover:bg-brand-dark text-on-brand display text-lg py-3.5 transition-colors disabled:opacity-60">
          {busy ? "Designing… (about 15 seconds)" : image ? `Generate a Fresh ${currentItem.label}` : `Generate My ${currentItem.label}`}
        </button>
        {error && <p className="text-sm text-red-400">{error}</p>}
      </div>

      {/* Result */}
      <div>
        <div className={`relative aspect-[4/3] border border-line rounded overflow-hidden grid place-items-center ${image ? "bg-white" : "bg-steel"}`}>
          {image ? (
            <button type="button" onClick={() => setZoomOpen(true)} className="h-full w-full cursor-zoom-in" title="Tap to zoom">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image} alt={`AI ${currentItem.label.toLowerCase()} concept`} className="h-full w-full object-contain" />
              <span className="absolute bottom-1.5 right-2 text-[11px] bg-ink/80 text-foreground px-1.5 py-0.5 rounded">🔍 tap to zoom</span>
            </button>
          ) : (
            <div className="text-center px-8">
              <svg className="mx-auto mb-3 opacity-30" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M16 3l5 3-2 4-2-1v11H7V9L5 10 3 6l5-3c0 1.1 1.8 2 4 2s4-.9 4-2z" strokeLinejoin="round"/></svg>
              <p className="text-muted text-sm">Your {currentItem.label.toLowerCase()} concept appears here - two production-friendly views, side by side.</p>
            </div>
          )}
          {busy && <div className="absolute inset-0 bg-black/40 grid place-items-center"><p className="display text-white">Designing…</p></div>}
        </div>
        {zoomOpen && image && (
          <div className="fixed inset-0 z-[90] bg-black/85 grid place-items-center p-3 cursor-zoom-out" onClick={() => setZoomOpen(false)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={image} alt={`AI ${currentItem.label.toLowerCase()} concept - full size`} className="max-h-[95vh] max-w-[98vw] object-contain bg-white rounded" />
            <button type="button" className="absolute top-4 right-4 text-white text-3xl" aria-label="Close">×</button>
          </div>
        )}
        {image && (
          <div className="mt-3 space-y-2">
            <div className="flex gap-2">
              <input value={refinement} onChange={(e) => setRefinement(e.target.value)} maxLength={200}
                placeholder="Refine it: 'make the stripes thinner', 'add camo'…" className={input} />
              <button type="button" onClick={() => generate(true)} disabled={busy || !refinement.trim()}
                className="shrink-0 border border-brand/70 text-foreground display text-sm px-4 hover:bg-brand/10 disabled:opacity-50">
                Refine
              </button>
            </div>
            <div className="flex items-center justify-between gap-3">
              <a href={image} download="slugger-ai-concept.png" className="text-sm text-brand underline underline-offset-2">
                Download this concept
              </a>
              {!submitted && (
                <button type="button" onClick={() => setProceedOpen((v) => !v)}
                  className="clip-slant bg-brand hover:bg-brand-dark text-on-brand display text-sm px-5 py-2.5 transition-colors">
                  Proceed With This Design →
                </button>
              )}
            </div>
            {submitted && (
              <div className="border border-green-600/60 bg-green-600/10 p-4 rounded space-y-1">
                <p className="display text-foreground">{submitted.appearanceApproved ? "Design approved — production prep next" : "Changes sent to our designer"} - {submitted.reference}</p>
                <p className="text-sm text-muted">{submitted.appearanceApproved ? "We’ll apply official branding and prepare print files while preserving your selected look. Continue to your sizes and order details. Printing waits for the completed order, required payment, and print-file checks." : "Our designer will review your request and send a revised proof for approval."}</p>
                {submitted.statusUrl ? (
                  <a href={submitted.statusUrl} className="text-sm text-brand underline">Track your design here</a>
                ) : null}
              </div>
            )}
            {proceedOpen && !submitted && (
              <div className="border border-brand/50 bg-brand/10 p-4 rounded space-y-3">
                <p className="display text-foreground">Ready to use this design?</p>
                <p className="text-sm text-muted">Approve this look to move to production preparation. We correct the SA logo and jock tags using official artwork—not another design round. Any material visual changes come back to you for approval.</p>
                <fieldset className="space-y-3">
                  <legend className="sr-only">Design decision</legend>
                  <label className="flex gap-3 items-start"><input type="radio" name="concept-decision" checked={decision === "approve"} onChange={() => { setDecision("approve"); setApprovedImage(null); }} />Approve this look</label>
                  <label className="flex gap-3 items-start"><input type="radio" name="concept-decision" checked={decision === "changes"} onChange={() => { setDecision("changes"); setApprovedImage(null); }} />I want changes first</label>
                  {decision === "changes" ? <textarea aria-label="Requested design changes" value={changeNotes} onChange={(e) => setChangeNotes(e.target.value)} maxLength={1000} className={input} placeholder="What would you like changed?" /> : <label className="flex gap-3 items-start text-sm"><input type="checkbox" checked={approvedImage === image} onChange={(e) => setApprovedImage(e.target.checked ? image : null)} className="mt-1 shrink-0" />{AI_CONCEPT_CONSENT}</label>}
                </fieldset>
                <div className="grid sm:grid-cols-2 gap-3">
                  <input value={contactName} onChange={(e) => setContactName(e.target.value)} placeholder="Your name" className={input} maxLength={60} />
                  <input value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} type="email" placeholder="Email" className={input} maxLength={100} />
                  <input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder="Phone (optional)" className={input} maxLength={20} />
                  <select value={estimatedPieces} onChange={(e) => setEstimatedPieces(e.target.value)} className={input}>
                    {["6-9", "10-14", "15-24", "25+"].map((r) => <option key={r} value={r}>{r} pieces</option>)}
                  </select>
                </div>
                <SmsConsentNote onChange={setSmsOptIn} />
                <button
                  type="button"
                  disabled={submitting || !contactName.trim() || !contactEmail.includes("@") || !teamName.trim() || (decision === "approve" ? approvedImage !== image : !changeNotes.trim())}
                  onClick={async () => {
                    setSubmitting(true);
                    setError(null);
                    try {
                      const r = await fetch("/api/design-lab/submit", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          key: testKey, contactName, contactEmail, contactPhone, smsConsent: smsOptIn,
                          decision, consentVersion: decision === "approve" ? AI_CONCEPT_CONSENT_VERSION : undefined,
                          changeNotes: decision === "changes" ? changeNotes : undefined,
                          teamName, product, sport, style, backNumber, idea, estimatedPieces,
                          colorHexes: [primaryColor, secondaryColor, ...extraColors],
                          concept: image, cleanToken, logo: logo ?? undefined, reference: reference ?? undefined,
                        }),
                      });
                      const d = await r.json();
                      if (!r.ok || !d.reference) { setError(d.error ?? "Could not send - try again"); return; }
                      setSubmitted({ reference: d.reference, statusUrl: d.statusUrl, checkoutUrl: d.checkoutUrl, appearanceApproved: d.appearanceApproved });
                      setProceedOpen(false);
                    } catch {
                      setError("Could not send - try again");
                    } finally {
                      setSubmitting(false);
                    }
                  }}
                  className="w-full clip-slant bg-brand hover:bg-brand-dark text-on-brand display py-3 disabled:opacity-60"
                >
                  {submitting ? "Saving…" : decision === "approve" ? "Approve This Design & Continue" : "Send Requested Changes"}
                </button>
                {!teamName.trim() && <p className="text-xs text-red-400">Add your team name above first.</p>}
              </div>
            )}
            {history.length > 1 && (
              <div>
                <p className="display text-xs text-muted tracking-wide mt-2">EARLIER CONCEPTS - TAP TO BRING BACK</p>
                <div className="mt-1.5 flex gap-2 overflow-x-auto pb-1">
                  {history.map((h, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => { setImage(h.img); setCleanToken(h.token); }}
                      className={`shrink-0 h-16 w-[5.3rem] bg-white rounded overflow-hidden border-2 ${h.img === image ? "border-brand" : "border-line opacity-70 hover:opacity-100"}`}
                      aria-label={`Show concept ${history.length - i}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={h.img} alt={`Concept ${history.length - i}`} className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>

      {/* Gate modal: unmissable, centered, dark scrim. */}
      {need && (
        <div className="fixed inset-0 z-[70] bg-black/75 grid place-items-center p-4">
          <div className="w-full max-w-md bg-ink border border-brand/60 rounded-lg shadow-2xl p-6 space-y-4">
            {need === "email" ? (
              <>
                <div>
                  <p className="display text-2xl text-foreground">🔥 You&apos;re on a roll!</p>
                  <p className="text-sm text-muted mt-1">
                    Unlock <span className="text-brand font-semibold">7 more free designs</span> - and we&apos;ll save
                    your concepts so our designer can pick up right where you leave off.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <input value={leadFirst} onChange={(e) => setLeadFirst(e.target.value)} placeholder="First name" className={input} maxLength={40} />
                  <input value={leadLast} onChange={(e) => setLeadLast(e.target.value)} placeholder="Last name" className={input} maxLength={40} />
                  <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="Email" className={`${input} col-span-2`} maxLength={100} />
                  <input value={leadPhone} onChange={(e) => setLeadPhone(e.target.value)} type="tel" placeholder="Phone" className={`${input} col-span-2`} maxLength={20} />
                </div>
                <SmsConsentNote />
                {error && <p className="text-sm text-red-400">{error}</p>}
                <button
                  type="button"
                  disabled={unlocking || !leadFirst.trim() || !leadLast.trim() || !email.includes("@") || leadPhone.replace(/\D/g, "").length < 10}
                  onClick={async () => {
                    setUnlocking(true);
                    setError(null);
                    try {
                      const r = await fetch("/api/design-lab/unlock", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ email, firstName: leadFirst, lastName: leadLast, phone: leadPhone }),
                      });
                      if (r.ok) {
                        setNeed(null);
                        setContactName(`${leadFirst.trim()} ${leadLast.trim()}`);
                        setContactEmail(email);
                        setContactPhone(leadPhone);
                      } else {
                        setError((await r.json()).error ?? "Try again");
                      }
                    } finally {
                      setUnlocking(false);
                    }
                  }}
                  className="w-full clip-slant bg-brand hover:bg-brand-dark text-on-brand display text-lg py-3.5 disabled:opacity-50"
                >
                  {unlocking ? "Unlocking…" : "Unlock 7 More Free Designs"}
                </button>
                <p className="text-[11px] text-muted text-center">No spam - we only reach out about your designs.</p>
              </>
            ) : (
              <>
                <div>
                  <p className="display text-2xl text-foreground">Reserve your designer</p>
                  <p className="text-sm text-muted mt-1">
                    <span className="text-brand font-semibold">$10 - credited in full to your order.</span>
                  </p>
                </div>
                <ul className="text-sm text-muted list-disc pl-5 space-y-1">
                  <li>Unlimited AI concepts for this project</li>
                  <li>Priority proof from our real designer</li>
                  <li>The full $10 comes off your order</li>
                </ul>
                {error && <p className="text-sm text-red-400">{error}</p>}
                <button
                  type="button"
                  disabled={unlocking}
                  onClick={async () => {
                    setUnlocking(true);
                    try {
                      const r = await fetch("/api/design-lab/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ returnTo: window.location.pathname + window.location.search }) });
                      const d = await r.json();
                      if (d.url) window.location.href = d.url;
                      else { setError(d.error ?? "Checkout unavailable"); setUnlocking(false); }
                    } catch { setError("Checkout unavailable"); setUnlocking(false); }
                  }}
                  className="w-full clip-slant bg-brand hover:bg-brand-dark text-on-brand display text-lg py-3.5 disabled:opacity-60"
                >
                  {unlocking ? "Opening checkout…" : "Reserve My Designer - $10"}
                </button>
              </>
            )}
            <button type="button" onClick={() => setNeed(null)} className="w-full text-center text-xs text-muted underline">
              Not now - back to my designs
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
