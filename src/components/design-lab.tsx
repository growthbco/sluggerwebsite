"use client";

import { useRef, useState, useEffect } from "react";
import { trackLead } from "@/lib/marketing-analytics";
import Image from "next/image";
import { DropZone, firstImageFile } from "@/components/drop-zone";
import { SmsConsentNote } from "@/components/sms-consent";
import { hatReferenceAsset, SPORT_MENU } from "@/lib/product-mockups";
import { conceptConsent, AI_CONCEPT_CONSENT_VERSION } from "@/lib/ai-concept-handoff";
import { BrandingChoice } from "@/components/branding-choice";
import { BRANDING_CONSENT_VERSION } from "@/lib/branding-choice";
import { CustomerProof } from "@/components/slugger-proof";
import { proofItem, type ProofSpec } from "@/lib/slugger-proof";
import { nextProofVersion, readMakerDraft, type Concept, type MakerInputs } from "@/lib/design-lab-history";
import css from "./team-tools.module.css";

// Public, labeled examples are display-only. Nothing here is sent as a
// reference or carried into a customer's generated design.
const cuts: Record<string, string> = {
  "Standard Crew Neck": "/styles/crew.jpg",
  "V-Neck": "/styles/v-neck-sa.jpg",
  "Two Button": "/styles/two-button-sa.jpg",
  "Full Button": "/styles/full-button.jpg",
  "Quarter-Zip": "/styles/quarter-zip.jpg",
};
const samples: Record<string, string> = {
  basketball: "/sports/teams/basketball-wild-pack.webp",
  flag_football: "/sports/teams/flag-unicorns.webp",
  soccer: "/sports/teams/soccer-rangers.webp",
  volleyball: "/home/nextgen.webp",
  pickleball: "/styles/sport-pickleball.jpg",
  bowling: "/sports/teams/bowling-pin-pals.webp",
  hockey: "/sports/teams/hockey-all-night-grooves.webp",
  cheer: "/styles/sport-cheer.jpg",
  polo: "/home/pool.webp",
  hoodie: "/outerwear/elite-green-hoodies.png",
  jacket: "/outerwear/diamond-boyz-zip-jacket.png",
  "hype-chain": "/products/chains/big-baller.jpg",
};

const LS_KEY = "slugger_jersey_maker_v1";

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
  const sample = selectedHatReference?.src ?? (
    product !== "jersey" ? samples[product] : sportKey === "baseball" ? cuts[style] : samples[sportKey]
  );
  const [primaryColor, setPrimaryColor] = useState("#0A0A0A");
  const [secondaryColor, setSecondaryColor] = useState("#B8A36C");
  const [extraColors, setExtraColors] = useState<string[]>([]);
  const [teamName, setTeamName] = useState("");
  const [backNumber, setBackNumber] = useState("");
  const [idea, setIdea] = useState("");
  const [logo, setLogo] = useState<string | null>(null);
  const [reference, setReference] = useState<string | null>(null);
  const [active, setActive] = useState<Concept | null>(null);
  const [history, setHistory] = useState<Concept[]>([]);
  const image = active?.img;
  const details = active?.details;
  const proofSport = SPORT_MENU.find(s => s.key === details?.sportKey) ?? currentSport;
  const proofProduct = proofSport.items[details?.itemIdx ?? 0];
  const proofTeam = details?.legacy ? teamName.trim() : details?.teamName.trim() || teamName.trim();
  const spec: ProofSpec | null = details ? {
    team: proofTeam,
    sport: proofSport.key === "extras" ? "Team apparel" : proofSport.label,
    item: proofItem(proofProduct.product, details.style),
    colors: details.legacy ? [] : [details.primaryColor, details.secondaryColor, ...details.extraColors],
    option: details.option, revision: details.revision,
  } : null;
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const proceedButton = useRef<HTMLButtonElement>(null);
  const confirmation = useRef<HTMLDivElement>(null);
  const [refinement, setRefinement] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [need, setNeed] = useState<"email" | "upgrade" | null>(null);
  const [proceedOpen, setProceedOpen] = useState(false);
  const [proofReady, setProofReady] = useState(false);
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [estimatedPieces, setEstimatedPieces] = useState("10-14");
  const [estimatedJerseys, setEstimatedJerseys] = useState("12");
  const [whiteLabel, setWhiteLabel] = useState(false);
  const sending = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [decision, setDecision] = useState<"approve" | "changes">("approve");
  const [approvedImage, setApprovedImage] = useState<string | null>(null);
  const [changeNotes, setChangeNotes] = useState("");
  const [submitted, setSubmitted] = useState<{ reference: string; statusUrl?: string; checkoutUrl?: string; appearanceApproved?: boolean; whiteLabel?: boolean } | null>(null);
  const [email, setEmail] = useState("");
  const [leadFirst, setLeadFirst] = useState("");
  const [leadLast, setLeadLast] = useState("");
  const [leadPhone, setLeadPhone] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [smsOptIn, setSmsOptIn] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  function resetReview() {
    setProofReady(false);
    setSmsOptIn(false);
    setWhiteLabel(false);
    setApprovedImage(null);
    setChangeNotes("");
    setDecision("approve");
    setRefinement("");
    setSubmitted(null);
    setProceedOpen(false);
    setError(null);
  }

  function resetConceptForNewProduct() {
    resetReview();
    setActive(null);
  }

  function openProof() {
    resetReview();
    // A missing master cannot be automatically approved. Keep the review route.
    if (!active?.token || details?.legacy) setDecision("changes");
    setProceedOpen(true);
    requestAnimationFrame(() => {
      reviewHeading.current?.focus({ preventScroll: true });
      reviewHeading.current?.scrollIntoView({ block: "start" });
    });
  }

  function restoreInputs(inputs: MakerInputs) {
    setSportKey(inputs.sportKey);
    setItemIdx(inputs.itemIdx);
    setStyle(inputs.style);
    setPrimaryColor(inputs.primaryColor);
    setSecondaryColor(inputs.secondaryColor);
    setExtraColors(inputs.extraColors);
    setTeamName(inputs.teamName);
    setBackNumber(inputs.backNumber);
    setIdea(inputs.idea);
    setLogo(inputs.logo);
    setReference(inputs.reference);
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
  const [restored, setRestored] = useState(false);
  /* eslint-disable react-hooks/set-state-in-effect -- hydrate localStorage after SSR */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const draft = readMakerDraft(raw);
        restoreInputs(draft.inputs);
        setActive(draft.active);
        setHistory(draft.history);
      }
    } catch { /* ignore corrupt/oversized */ }
    setRestored(true);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!restored) return;
    // Save the selected concept once. Trim the oldest other previews first.
    let hist = history.filter(h => h !== active);
    for (;;) {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify({
          sportKey, itemIdx, style, primaryColor, secondaryColor, extraColors, teamName, backNumber, idea,
          logo, reference, image: active?.img, cleanToken: active?.token, details: active?.details, history: hist,
        }));
        return;
      } catch {
        if (!hist.length) return;
        hist = hist.slice(0, Math.floor(hist.length / 2));
      }
    }
  }, [restored, sportKey, itemIdx, style, primaryColor, secondaryColor, extraColors, teamName, backNumber, idea, logo, reference, active, history]);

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
      const concept: Concept = {
        img: data.image,
        token: data.cleanToken,
        details: {
          // Refinements edit the displayed image via the text instruction.
          // Unapplied changes in the fresh-design controls are unrelated.
          ...(refine && details ? details : {
            sportKey, itemIdx, style, primaryColor, secondaryColor, extraColors, teamName, backNumber, idea, logo, reference,
          }),
          ...nextProofVersion(history, refine ? active : null),
        },
      };
      resetReview();
      setActive(concept);
      setHistory((h) => [concept, ...h].slice(0, 12));
    } catch {
      setError("Connection problem - try again");
    } finally {
      setBusy(false);
    }
  }

  const input = "w-full bg-steel border border-line px-3 py-2.5 text-base sm:text-sm text-foreground focus:border-brand focus:outline-none";
  const label = "display text-xs text-muted tracking-wide";
  const reviewing = proceedOpen && spec && image && active && details;
  const canApprove = !!active?.token && !details?.legacy;
  const showBranding = canApprove && decision === "approve" && proofProduct.product === "jersey";
  const estimateValid = !showBranding || (/^\d{1,5}$/.test(estimatedJerseys) && Number(estimatedJerseys) > 0);
  const hasChanges = details && (
    (details.teamName.trim() && details.teamName !== teamName) ||
    details.primaryColor !== primaryColor || details.secondaryColor !== secondaryColor ||
    details.extraColors.join() !== extraColors.join() || details.backNumber !== backNumber ||
    details.idea !== idea || details.logo !== logo || details.reference !== reference
  );

  return (
    <div className="space-y-6">
      {paidJustNow && (
        <div className="border border-green-600/60 bg-green-600/10 text-foreground p-4 rounded">
          <p className="display">✅ Design session active</p>
          <p className="text-sm text-muted mt-1">Unlimited concepts for this project - and your $10 is credited toward your order.</p>
        </div>
      )}
    <div className={css.workspace}>
      {/* Controls */}
      {!reviewing && (
      <fieldset disabled={busy} className={`${css.controls} space-y-4`}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="maker-sport" className={label}>Sport</label>
            <select id="maker-sport" value={sportKey} onChange={(e) => pickSport(e.target.value)} className={input}>
              {SPORT_MENU.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="maker-item" className={label}>Item</label>
            <select id="maker-item" value={itemIdx} onChange={(e) => pickItem(Number(e.target.value))} className={input}>
              {currentSport.items.map((it, idx) => <option key={it.label} value={idx}>{it.label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="maker-style" className={label}>Style</label>
            <select id="maker-style" value={style} onChange={(e) => pickStyle(e.target.value)} className={input}>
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
            <label htmlFor="maker-primary" className={label}>Primary</label>
            <div className="flex items-center gap-2">
              <input type="color" id="maker-primary" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="h-10 w-12 bg-steel border border-line cursor-pointer rounded" />
              <span className="text-xs text-muted font-mono">{primaryColor}</span>
            </div>
          </div>
          <div>
            <label htmlFor="maker-accent" className={label}>Accent</label>
            <div className="flex items-center gap-2">
              <input type="color" id="maker-accent" value={secondaryColor} onChange={(e) => setSecondaryColor(e.target.value)} className="h-10 w-12 bg-steel border border-line cursor-pointer rounded" />
              <span className="text-xs text-muted font-mono">{secondaryColor}</span>
            </div>
          </div>
          {extraColors.map((col, i) => (
            <div key={i}>
              <label htmlFor={`maker-extra-${i}`} className={label}>Color {i + 3}</label>
              <div className="flex items-center gap-2">
                <input type="color" id={`maker-extra-${i}`} value={col} onChange={(e) => setExtraColors((a) => a.map((v, j) => (j === i ? e.target.value : v)))} className="h-10 w-12 bg-steel border border-line cursor-pointer rounded" />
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
        <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-end gap-3">
          <div>
            <label htmlFor="maker-name" className={label}>{isHat ? "Team name or front text" : "Team name"}</label>
            <input id="maker-name" value={teamName} onChange={(e) => setTeamName(e.target.value)} placeholder="e.g. Monstars" className={input} maxLength={30} />
          </div>
          <div>
            <label htmlFor="maker-number" className={label}>Back #</label>
            <input id="maker-number" value={backNumber} onChange={(e) => setBackNumber(e.target.value)} placeholder="12" className={input} maxLength={4} />
          </div>
        </div>
        <div>
          <label htmlFor="maker-idea" className={label}>Describe your idea</label>
          <textarea id="maker-idea" value={idea} onChange={(e) => setIdea(e.target.value)} rows={3} maxLength={500}
            placeholder={isHat ? "e.g. black crown, red brim, 3D puff logo, player number on the back…" : "e.g. lightning bolts down the sides, faded smoke pattern, retro 90s vibe, pinstripes…"} className={`${input} resize-y`} />
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="maker-logo" className={label}>Logo or sketch (optional)</label>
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
            <input id="maker-logo" ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
              onChange={(e) => pickImage(e.target.files?.[0], setLogo)} />
          </div>
          <div>
            <label htmlFor="maker-reference" className={label}>Inspiration (optional)</label>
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
            <input id="maker-reference" ref={refFileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
              onChange={(e) => pickImage(e.target.files?.[0], setReference)} />
          </div>
        </div>
        <button type="button" onClick={() => generate(false)} disabled={busy}
          className="w-full clip-slant bg-brand hover:bg-brand-dark text-on-brand display text-lg py-3.5 transition-colors disabled:opacity-60">
          {busy ? "Designing… (about 15 seconds)" : image ? `Generate a Fresh ${currentItem.label}` : `Generate My ${currentItem.label}`}
        </button>
        {error && <p className="text-sm text-red-400">{error}</p>}
      </fieldset>
      )}

      {reviewing ? (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="display text-2xl scroll-mt-28 outline-none" tabIndex={-1} ref={reviewHeading}>Your design proof</h2>
            <button type="button" disabled={submitting} className="text-sm font-medium text-brand underline underline-offset-4"
              onClick={() => {
                resetReview();
                requestAnimationFrame(() => proceedButton.current?.focus());
              }}>
              ← Back to concepts
            </button>
          </div>
          <CustomerProof image={image} spec={spec} notify={setProofReady} />
        </div>
      ) : (
      <div>
        <div className={css.canvasTitle}>
          <span>{image ? "Your concept" : sample ? "Example design" : "Your concept"}</span>
          <span>{currentItem.label}</span>
        </div>
        <div className={`relative aspect-[4/3] border border-line rounded overflow-hidden grid place-items-center ${image || sample ? "bg-white" : "bg-steel"}`}>
          {image ? (
            <button type="button" onClick={() => setZoomOpen(true)} className="h-full w-full cursor-zoom-in" title="Tap to zoom">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image} alt={`AI ${currentItem.label.toLowerCase()} concept`} className="h-full w-full object-contain" />
              <span className="absolute bottom-1.5 right-2 text-[11px] bg-ink/80 text-foreground px-1.5 py-0.5 rounded">🔍 tap to zoom</span>
            </button>
          ) : sample ? (
            <Image src={sample} alt={`Example Slugger ${currentItem.label.toLowerCase()} design`} fill sizes="(max-width: 960px) 90vw, (max-width: 1450px) 44vw, 640px" className="object-contain"/>
          ) : (
            <div className="text-center px-8">
              <svg className="mx-auto mb-3 opacity-30" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M16 3l5 3-2 4-2-1v11H7V9L5 10 3 6l5-3c0 1.1 1.8 2 4 2s4-.9 4-2z" strokeLinejoin="round"/></svg>
              <p className="text-muted text-sm">Your {currentItem.label.toLowerCase()} concept appears here - two production-friendly views, side by side.</p>
            </div>
          )}
          {busy && <div className="absolute inset-0 bg-black/70 grid place-items-center"><p className="display text-white" role="status">Designing…</p></div>}
        </div>
        {!image && sample && <p className={css.caption}>Generate your own concept to see your team’s colors and artwork here.</p>}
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
            {hasChanges && !details?.legacy && <p className={css.caption}>This proof uses the settings saved with the concept. Generate a fresh design to include your latest edits.</p>}
            <div className="flex items-center justify-between gap-3">
              <a href={image} download="slugger-ai-concept.png" className="text-sm text-brand underline underline-offset-2">
                Download this concept
              </a>
              {!submitted && (
                <button ref={proceedButton} type="button" disabled={busy} onClick={openProof}
                  className="clip-slant bg-brand hover:bg-brand-dark text-on-brand display text-sm px-5 py-2.5 transition-colors">
                  Proceed With This Design
                </button>
              )}
            </div>
          </div>
        )}
        {history.length > (image ? 1 : 0) && (
          <div>
            <p className="display text-xs text-muted tracking-wide mt-2">EARLIER CONCEPTS - TAP TO BRING BACK</p>
            <div className="mt-1.5 flex gap-2 overflow-x-auto pb-1">
              {history.map((h, i) => (
                <button
                  key={i}
                  type="button"
                  disabled={busy}
                  onClick={() => { resetReview(); restoreInputs(h.details); setActive(h); }}
                  className={`shrink-0 h-16 w-[5.3rem] bg-white rounded overflow-hidden border-2 ${h === active ? "border-brand" : "border-line opacity-70 hover:opacity-100"}`}
                  aria-label={`Show option ${h.details.option}, revision ${h.details.revision}`}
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
      {reviewing && (
        <div>
            {submitted && (
              <div role="status" ref={confirmation} tabIndex={-1} className="scroll-mt-28 border border-green-600/60 bg-green-600/10 p-4 rounded space-y-1">
                <p className="display text-foreground">{submitted.appearanceApproved ? "Design approved — production prep next" : "Changes sent to our designer"} - {submitted.reference}</p>
                <p className="text-sm text-muted">{submitted.appearanceApproved
                  ? <>{submitted.whiteLabel ? "We’ll remove Slugger branding from every piece. Your final roster determines the removal fee." : "We’ll prepare the print files with standard branding where applicable."} Continue to your sizes and order details. Printing waits for the completed order, required payment, and print-file checks.</>
                  : "Our designer will review your request and send a revised proof for approval."}</p>
                {submitted.statusUrl ? (
                  <a href={submitted.statusUrl} className="text-sm text-brand underline">Track your design here</a>
                ) : null}
              </div>
            )}
            {!submitted && (
              <fieldset disabled={submitting} className="border border-line bg-steel p-4 sm:p-6 rounded-lg space-y-4">
                <h2 className="display text-xl text-foreground">Review your design</h2>
                <p className="text-sm text-muted">Check the artwork, style and colors. We’ll send any substantial changes back for approval.</p>
                {(details.legacy || !details.teamName.trim()) && (
                  <label className="block text-sm font-medium">Team name
                    <input value={teamName} onChange={e => { setTeamName(e.target.value); setApprovedImage(null); }}
                      className={`${input} mt-1`} placeholder="Your team name" maxLength={30} />
                  </label>
                )}
                {!canApprove && <p className="text-sm text-brand">This saved concept needs a designer’s review. Please tell us which colors and details to confirm.</p>}
                <fieldset className="space-y-3">
                  <legend className="sr-only">Design decision</legend>
                  {canApprove && <label className="flex gap-3 items-center"><input type="radio" name="concept-decision" checked={decision === "approve"} onChange={() => { setDecision("approve"); setApprovedImage(null); }} />Approve this look</label>}
                  {canApprove && <label className="flex gap-3 items-center"><input type="radio" name="concept-decision" checked={decision === "changes"} onChange={() => { setDecision("changes"); setApprovedImage(null); }} />I want changes first</label>}
                  {showBranding && <BrandingChoice whiteLabel={whiteLabel} estimate={estimatedJerseys}
                    onEstimate={qty => { setEstimatedJerseys(qty); setApprovedImage(null); }}
                    onChange={remove => { setWhiteLabel(remove); setApprovedImage(null); }} />}
                  {decision === "changes" ? <textarea aria-label="Requested design changes" value={changeNotes} onChange={(e) => setChangeNotes(e.target.value)} maxLength={1000} className={input} placeholder="What would you like changed?" /> : <label className="flex gap-3 items-start text-sm"><input type="checkbox" disabled={!proofTeam || !proofReady || !estimateValid} checked={approvedImage === image} onChange={(e) => setApprovedImage(e.target.checked ? image : null)} className="mt-1 shrink-0" />{conceptConsent(showBranding ? whiteLabel : undefined)}</label>}
                </fieldset>
                <div className="grid sm:grid-cols-2 gap-3">
                  <input value={contactName} onChange={(e) => setContactName(e.target.value)} placeholder="Your name" className={input} maxLength={60} />
                  <input value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} type="email" placeholder="Email" className={input} maxLength={100} />
                  <input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder="Phone (optional)" className={input} maxLength={20} />
                  {!showBranding && <select aria-label="Estimated pieces" value={estimatedPieces} onChange={(e) => setEstimatedPieces(e.target.value)} className={input}>
                    {["6-9", "10-14", "15-24", "25+"].map((r) => <option key={r} value={r}>{r} pieces</option>)}
                  </select>}
                </div>
                <SmsConsentNote onChange={setSmsOptIn} />
                <button
                  type="button"
                  disabled={submitting || !contactName.trim() || !contactEmail.includes("@") || !proofTeam || (decision === "approve" ? !canApprove || !proofReady || !estimateValid || approvedImage !== image : !changeNotes.trim())}
                  onClick={async () => {
                    if (sending.current) return;
                    sending.current = true;
                    setSubmitting(true);
                    setError(null);
                    try {
                      const r = await fetch("/api/design-lab/submit", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          key: testKey, contactName, contactEmail, contactPhone, smsConsent: smsOptIn,
                          decision, consentVersion: decision === "approve" ? AI_CONCEPT_CONSENT_VERSION : undefined,
                          ...(showBranding ? { whiteLabel, brandingConsentVersion: BRANDING_CONSENT_VERSION } : {}),
                          changeNotes: decision === "changes" ? changeNotes : undefined,
                          teamName: proofTeam, product: proofProduct.product, sport: proofProduct.sport,
                          style: details.style, backNumber: details.backNumber, idea: details.idea,
                          estimatedPieces: showBranding ? String(Number(estimatedJerseys)) : estimatedPieces,
                          option: spec.option, revision: spec.revision, proofSport: spec.sport, colorHexes: spec.colors,
                          concept: image, cleanToken: active.token, logo: details.logo ?? undefined, reference: details.reference ?? undefined,
                        }),
                      });
                      const d = await r.json();
                      if (!r.ok || d?.ok !== true || typeof d.reference !== "string" || !d.reference.trim()) {
                        setError(d?.error ?? "Could not send - try again");
                        return;
                      }
                      // The AI prompt defaults to baseball for generic products. Report only the selected sport.
                      trackLead("ai_design_request", d.reference, proofProduct.sport === "baseball" ? "baseball / softball" : proofProduct.sport);
                      setSubmitted({ reference: d.reference, statusUrl: d.statusUrl, checkoutUrl: d.checkoutUrl, appearanceApproved: d.appearanceApproved, whiteLabel: d.whiteLabel });
                      requestAnimationFrame(() => {
                        confirmation.current?.focus({ preventScroll: true });
                        confirmation.current?.scrollIntoView({ block: "nearest" });
                      });
                    } catch {
                      setError("Could not send - try again");
                    } finally {
                      sending.current = false;
                      setSubmitting(false);
                    }
                  }}
                  className="w-full clip-slant bg-brand hover:bg-brand-dark text-on-brand display py-3 disabled:opacity-60"
                >
                  {submitting ? "Saving…" : decision === "approve" ? "Approve This Design & Continue" : "Send Requested Changes"}
                </button>
                {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
              </fieldset>
            )}
        </div>
      )}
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
