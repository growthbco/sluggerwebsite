"use client";

import { BrandingChoice } from "@/components/branding-choice";
import { BRANDING_CONSENT_VERSION, brandingConsent, isBrandingProject } from "@/lib/branding-choice";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { ProofAnnotator, type Annotation } from "@/components/proof-annotator";
import { approvedDesignOptions } from "@/lib/approved-design-options";
import { jerseyCapKind, validArtworkSelection, type ArtworkReviewMode } from "@/lib/artwork-review";
import { CustomerProof } from "@/components/slugger-proof";
import type { ProofSpec } from "@/lib/slugger-proof";
import { ProofLightbox } from "@/components/proof-lightbox";

type Props = {
  token: string;
  teamName: string;
  productTypes?: string[];
  status: string;
  proofImages: string[];
  reviewMode?: ArtworkReviewMode | null;
  canApprove?: boolean;
  supersededProofImages?: string[];
  proofLabels?: Record<string, string>;
  initialApprovedUrl: string | null;
  approvedUrls?: string[];
  makerProof?: { index:number; image:string; spec:ProofSpec } | null;
  teamOrderUrl: string;
  rosterAvailable?: boolean;
  revisionsUsed: number;
  maxRevisions: number;
  whiteLabel?: boolean;
  brandingLocked?: boolean;
  estimatedPieces?: string | null;
  rush?: boolean;
};

const STATUS_COPY: Record<string, { label: string; blurb: string }> = {
  submitted: { label: "Submitted", blurb: "Your request is in. Our designer will get started shortly." },
  in_design: { label: "In Design", blurb: "Our designer is working on your mockup." },
  proof_sent: { label: "Proof Ready", blurb: "Your proof is below. Approve it, or request changes." },
  changes_requested: { label: "Changes Requested", blurb: "We're updating the proof based on your notes." },
  approved: { label: "Approved", blurb: "Your artwork is approved. Next, add your roster and review the full price." },
  ordered: { label: "Roster Confirmed", blurb: "Your roster is submitted. The deposit is the next step." },
  cancelled: { label: "Cancelled", blurb: "" },
};

export function DesignStatusPanel({
  token,
  teamName,
  productTypes = [],
  status,
  proofImages,
  reviewMode = null,
  supersededProofImages = [],
  canApprove = true,
  proofLabels = {},
  initialApprovedUrl,
  approvedUrls = [],
  makerProof,
  teamOrderUrl,
  rosterAvailable = true,
  revisionsUsed,
  maxRevisions,
  whiteLabel = false,
  brandingLocked = false,
  estimatedPieces,
  rush = false,
}: Props) {
  const [currentStatus, setCurrentStatus] = useState(status);
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const approvedShown = approvedUrls.length ? approvedUrls : initialApprovedUrl ? [initialApprovedUrl] : [];
  const jerseyCaps = reviewMode === "jersey-caps";
  const isCap = (url: string) => jerseyCapKind(proofLabels[url]) === "cap";
  const isJersey = (url: string) => jerseyCapKind(proofLabels[url]) === "jersey";
  const capApproved = jerseyCaps && approvedShown.some(isCap);
  const choices = proofImages.filter(url => !approvedShown.includes(url) &&
    (!jerseyCaps || isJersey(url) || (!capApproved && isCap(url))));
  const [selected, setSelected] = useState<string[]>([]);
  const validSelection = selected.length > 0 && (!jerseyCaps ||
    validArtworkSelection(reviewMode, [...approvedShown, ...selected], proofLabels));
  const bulkChoices = jerseyCaps ? choices.filter(isJersey) : choices;
  const allChecked = bulkChoices.every(url => selected.includes(url));
  // The proof the change-request editor / lightbox act on (last one tapped).
  const [activeProof, setActiveProof] = useState<string>(
    choices[choices.length - 1] ?? "",
  );
  const [busy, setBusy] = useState<"" | "approving" | "requesting">("");
  const [message, setMessage] = useState("");
  // Final-approval gate: opening a confirm modal + requiring an explicit
  // acknowledgment checkbox before we send the design to production, so there's
  // a clear record the client understood approval is final.
  const [confirming, setConfirming] = useState(false);
  const [ack, setAck] = useState(false);
  const [removeBranding, setRemoveBranding] = useState(whiteLabel);
  const [estimate, setEstimate] = useState(() => reviewMode ? "" : /^[1-9]\d{0,4}$/.test(estimatedPieces ?? "") ? estimatedPieces! : "12");
  const [showChanges, setShowChanges] = useState(false);
  const [generalNote, setGeneralNote] = useState("");
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [used, setUsed] = useState(revisionsUsed);
  const [expanded, setExpanded] = useState<string | null>(null);

  const store = reviewMode === "store";
  const approved = approvedShown.length > 0 && (
    store || currentStatus === "approved" || currentStatus === "ordered" ||
    (!choices.length && ["proof_sent", "changes_requested"].includes(currentStatus))
  );
  const isApproved = approved && !adding;
  const followUp = store
    ? "We’ll confirm hat availability and pricing with you separately."
    : jerseyCaps ? "We’ll confirm sizes, cap availability and pricing with you separately."
    : "We’ll confirm your roster, sizes and pricing with you separately.";
  const baseCopy = STATUS_COPY[currentStatus] ?? { label: currentStatus, blurb: "" };
  const copy = reviewMode && ["approved", "ordered", "proof_sent"].includes(currentStatus)
    ? jerseyCaps ? { label: isApproved ? "Artwork approved" : "Jersey and cap artwork", blurb: "This review is for artwork only. " + followUp }
    : approvedShown.length && (store || currentStatus !== "proof_sent")
      ? { label: "Artwork approved", blurb: followUp }
      : { label: store ? "Parent store hats" : "Jersey artwork", blurb: "This review is for artwork only. " + followUp }
    : !canApprove && ["approved", "ordered", "proof_sent", "changes_requested"].includes(currentStatus)
    ? { label: "Order details", blurb: "" }
    : rush && currentStatus === "ordered"
    ? { ...baseCopy, blurb: "Your roster is submitted. Full payment is the next step for Rush." }
    : baseCopy;
  // When the roster lives on this same page (the unified hub passes a "#roster"
  // anchor), the post-approval CTA scrolls down instead of sending them to a
  // separate team-order form.
  const rosterInline = teamOrderUrl.startsWith("#");
  const rosterLabels = new Map(approvedDesignOptions([...approvedShown, ...selected], proofLabels)
    .map(({image, label}) => [image, label]));
  const hasProof = proofImages.length > 0;
  const canChoose = canApprove && !isApproved;
  const showRoster = !reviewMode && rosterAvailable;
  const cuts = reviewMode === "mixed" ? proofImages.map(url => proofLabels[url] ?? "") : [];
  const threeJerseySet = cuts.length === 3 && cuts.filter(name => /\bfull[ -]button\b/i.test(name)).length === 2
    && cuts.filter(name => /\bv[ -]neck\b/i.test(name)).length === 1;
  const label = (url: string) => rosterLabels.get(url) || proofLabels[url] || (proofImages.includes(url)
    ? `Proof ${proofImages.indexOf(url) + 1}` : `Earlier proof ${supersededProofImages.indexOf(url) + 1}`);
  const isJerseyProject = !store && isBrandingProject(productTypes);
  const estimateValid = !isJerseyProject || brandingLocked || (reviewMode && !removeBranding) || Number(estimate) > 0;
  const revisionsLeft = Math.max(0, maxRevisions - used);
  const maxedOut = revisionsLeft === 0;

  function toggleSelect(u: string) {
    if (!canChoose || !choices.includes(u) || busy) return;
    if (!showChanges) setActiveProof(u);
    setSelected(s => {
      if (store) return [u];
      if (s.includes(u)) return s.filter(x => x !== u);
      if (jerseyCaps && isCap(u)) return [...s.filter(x => !isCap(x)), u];
      return [...s, u];
    });
  }

  function toggleGroup() {
    const optional = jerseyCaps ? selected.filter(isCap) : [];
    setSelected(allChecked ? optional : [...bulkChoices, ...optional]);
  }

  function editProof(u: string) {
    if (busy !== "") return;
    if (activeProof !== u) {
      setActiveProof(u);
      setAnnotations([]);
      setGeneralNote("");
    }
    setMessage("");
    setExpanded(null);
    setShowChanges(true);
    window.setTimeout(() => {
      document.getElementById("change-request-editor")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
  }

  async function approve() {
    if (!ack || !estimateValid || busy || !validSelection) return;
    if (store && (selected.length !== 1 || approvedShown.length)) return;
    setBusy("approving");
    setMessage("");
    try {
      const res = await fetch(`/api/design-request/${token}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          approvedUrls: selected,
          ...(reviewMode ? { reviewMode } : {}),
          ...(isJerseyProject ? { whiteLabel: removeBranding, expectedWhiteLabel: whiteLabel, brandingConsentVersion: BRANDING_CONSENT_VERSION } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not approve");
      setConfirming(false);
      setAdding(false);
      if (reviewMode || rosterInline) {
        // Preserve the local roster preview across the server component refresh.
        router.refresh();
        return;
      }
      setCurrentStatus("approved");
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function submitChanges() {
    const hasNote = generalNote.trim().length > 0;
    const hasPins = annotations.some((a) => a.note.trim().length > 0);
    if (!hasNote && !hasPins) {
      setMessage("Add at least one pin with a note, or write a general note.");
      return;
    }
    setBusy("requesting");
    setMessage("");
    try {
      const res = await fetch(`/api/design-request/${token}/request-changes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          generalNote: generalNote.trim() || undefined,
          proofImageUrl: activeProof || undefined,
          annotations: annotations.filter((a) => a.note.trim().length > 0),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save");
      setCurrentStatus("changes_requested");
      setShowChanges(false);
      setGeneralNote("");
      setAnnotations([]);
      if (typeof data.used === "number") setUsed(data.used);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-8">
      <header>
        <span className="display text-brand text-sm">Your project</span>
        <h1 className="display text-3xl sm:text-4xl text-foreground mt-1">{teamName}</h1>
        <div className="mt-4 inline-block clip-slant bg-brand text-on-brand display text-sm px-4 py-2">{copy.label}</div>
        {copy.blurb && <p className="mt-3 text-muted">{copy.blurb}</p>}
        {hasProof && !isApproved && (
          <p className="mt-2 text-xs text-muted">
            Revisions used: <strong className="text-foreground">{used}</strong> of {maxRevisions}
          </p>
        )}
      </header>

      {hasProof && (
        <section>
          <h2 className="display text-xl text-foreground">Your proof{proofImages.length > 1 ? "s" : ""}</h2>
          {!store && approved && canApprove && choices.length > 0 && (
            <button type="button" className="my-3 border border-brand px-4 py-3 text-brand"
              onClick={() => { setSelected([]); setAdding(!adding); }}>
              {adding ? "Cancel selection" : "Approve additional designs"}
            </button>
          )}
          {canChoose && approvedShown.length > 0 && showRoster && (
            <Link href={teamOrderUrl} className="my-2 inline-block text-sm font-semibold text-brand underline">
              Continue with approved designs ↓
            </Link>
          )}
          {canChoose && (
            <p className="mt-2 text-sm text-foreground">
              {store ? "Choose one hat design for the parent store. Select the other hat to switch your choice."
                : jerseyCaps ? (
                  <>
                    {bulkChoices.length > 1 ? "Select one or both full-button jerseys. "
                      : bulkChoices.length === 1 ? "Select the other jersey if you’d like to add it. " : ""}
                    {capApproved ? "You’ve already approved a cap style."
                      : "Caps are optional. Choose one cap style for both colorways. Select the other style to switch, or tap your choice again to clear it."}
                  </>
                )
                : reviewMode === "mixed" ? (
                  <>
                    {threeJerseySet && "This set includes two full-button jerseys and one V-neck. "}
                    {choices.length > 1 ? "Select individual designs or use “Select all designs” to approve them together." : "Select the jersey you want to approve."}
                  </>
                ) : "Select every design you want to order. You can choose more than one."}
              {approvedShown.length > 0 && " Your previous approvals stay in place."}
            </p>
          )}
          {!store && canChoose && bulkChoices.length > 1 && <div className="flex flex-wrap items-center justify-between gap-2 mt-4 mb-3">
            <span className="font-medium" aria-live="polite">
              {jerseyCaps ? `${selected.filter(isJersey).length} of ${bulkChoices.length} jerseys selected` : `${selected.length} of ${choices.length} selected`}
            </span>
            <button type="button" disabled={!!busy} className="text-brand rounded-lg border border-line bg-steel px-4 py-2" onClick={toggleGroup}>
              {jerseyCaps ? allChecked ? "Clear jerseys" : "Select both jerseys"
                : allChecked ? "Clear selection" : "Select all designs"}
            </button>
          </div>}
          {isJerseyProject && (
            <p className={`text-xs mt-1 ${whiteLabel ? "text-amber-300" : "text-muted"}`}>
              {whiteLabel ? (
                <>White-label upgrade recorded: the finished gear will not include Slugger branding. The final charge is $2.50 per roster piece with a $50 order minimum.</>
              ) : (
                <>Standard jerseys include an SA back logo, a Slugger Athletics neck label and a lower-right front size tag. {canChoose && !brandingLocked ? "Review your branding options before approving." : "These marks may be absent from the proof."}</>
              )}
            </p>
          )}
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {proofImages.map((u) => {
              const isSel = selected.includes(u) || approvedShown.includes(u);
              return (
                <div
                  key={u}
                  className={`group bg-white border-2 overflow-hidden ${
                    isSel ? "border-brand ring-2 ring-brand/40" : "border-line hover:border-brand/50"
                  }`}
                >
                  <div className="relative aspect-[4/3]">
                    <Image src={u} alt={proofLabels[u] || "Proof"} fill sizes="(max-width: 640px) 100vw, 50vw" className="object-contain p-2" unoptimized />
                    {canChoose && choices.includes(u) && (
                      <button
                        type="button"
                        onClick={() => toggleSelect(u)}
                        aria-pressed={isSel}
                        aria-label={`${isSel ? store ? "Selected" : "Deselect" : "Select"} ${label(u)} for approval`}
                        className="absolute inset-0 z-10 focus:outline-none focus-visible:ring-4 focus-visible:ring-brand/70"
                      >
                        <span className="sr-only">{isSel ? "Selected" : "Not selected"}</span>
                      </button>
                    )}
                    {canChoose && choices.includes(u) && (
                      <span className={`absolute top-2 right-2 grid place-items-center h-7 w-7 display text-sm rounded-full border-2 ${isSel ? "bg-brand text-on-brand border-brand" : "bg-white/90 text-muted border-line"}`}>
                        {isSel ? "✓" : ""}
                      </span>
                    )}
                    {proofLabels[u] && (
                      <span className="absolute top-2 left-2 bg-black/75 text-white text-[11px] display px-2 py-1 pointer-events-none">{proofLabels[u]}</span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); setExpanded(u); }}
                      className="absolute bottom-2 right-2 z-20 grid place-items-center h-11 w-11 bg-black/70 text-white rounded hover:bg-black/85"
                      title="Enlarge"
                      aria-label={jerseyCaps ? `Enlarge ${label(u)}` : "Enlarge proof"}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" strokeLinecap="round" /></svg>
                    </button>
                  </div>
                  {jerseyCaps && !choices.includes(u) && !approvedShown.includes(u) ? (
                    <p className="bg-steel text-muted px-3 py-3 text-sm">For reference only · {label(u)}</p>
                  ) : (canChoose || approvedShown.includes(u)) && (
                    <label className="flex items-center gap-2 cursor-pointer bg-steel text-foreground px-3 py-3 text-sm">
                      <input type={store ? "radio" : "checkbox"} name={store ? "parent-store-hat" : undefined} className="accent-brand h-5 w-5" checked={isSel}
                        disabled={!choices.includes(u) || !!busy} onChange={() => toggleSelect(u)} />
                      {approvedShown.includes(u) ? "Approved" : isSel ? "Selected" : "Select"} · {label(u)}
                    </label>
                  )}
                  {canChoose && choices.includes(u) && !adding && !maxedOut && (
                    <button
                      type="button"
                      onClick={() => editProof(u)}
                      className="w-full border-t border-line bg-ink px-3 py-2.5 text-left text-xs display text-brand hover:bg-brand/10"
                    >
                      Request edits and add pins
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {supersededProofImages.length > 0 && (
        <details className="border border-line bg-foreground/[0.02]">
          <summary className="min-h-11 cursor-pointer px-4 py-3 text-sm font-medium text-foreground">
            Proof history ({supersededProofImages.length})
          </summary>
          <div className="border-t border-line p-4">
            <p className="mb-3 text-xs text-muted">
              These proofs are for reference only. Contact us to restore an option.
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              {supersededProofImages.map((url) => (
                <div key={url} className="overflow-hidden border border-line bg-white">
                  <button type="button" onClick={() => setExpanded(url)} className="relative block aspect-[4/3] w-full opacity-80 hover:opacity-100">
                    <Image src={url} alt={`${proofLabels[url] || "Earlier proof"}`} fill sizes="(max-width: 640px) 100vw, 33vw" className="object-contain p-2" unoptimized />
                    <span className="absolute bottom-2 left-2 right-2 bg-black/80 px-2 py-1 text-left text-[11px] text-white">
                      {label(url)} · {approvedShown.includes(url) ? "Approved" : "Reference only"}
                    </span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        </details>
      )}

      {hasProof && canChoose && (
        <p className="text-sm text-foreground bg-brand/10 border border-brand/40 px-4 py-3">
          <strong>Check your team artwork before approving.</strong> Request changes if anything looks off.
          {isJerseyProject && " Your branding choice determines which Slugger marks appear on the finished gear."}
          {!reviewMode && <> Production starts after roster confirmation and {rush ? "full payment" : "the deposit"}.</>}
        </p>
      )}

      {message && <p className="text-sm text-brand">{message}</p>}

      {isApproved ? (
        <section className="bg-steel border border-line p-6 text-center">
          <div className="mx-auto h-12 w-12 grid place-items-center clip-slant bg-brand text-on-brand display text-xl">✓</div>
          <h2 className="display text-2xl text-foreground mt-4">Design approved!</h2>
          {approvedShown.length > 0 && (
            <>
              <p className="mt-4 text-xs display uppercase tracking-wide text-muted">
                {approvedShown.length === 1 ? "Your approved design" : `Your ${approvedShown.length} approved designs`}
              </p>
              <div className={`mt-2 grid gap-3 ${approvedShown.length === 1 ? "grid-cols-1 max-w-md mx-auto" : "grid-cols-1 sm:grid-cols-2"}`}>
                {approvedShown.map((u, index) => makerProof?.index === index ? (
                  <CustomerProof key={u} image={makerProof.image} spec={makerProof.spec} approved />
                ) : (
                  <button key={u} type="button" onClick={() => setExpanded(u)} className="relative block aspect-[4/3] bg-white border-2 border-brand rounded overflow-hidden cursor-zoom-in">
                    <Image src={u} alt="Approved design" fill unoptimized className="object-contain" />
                  </button>
                ))}
              </div>
            </>
          )}
          {showRoster && <>
          <p className="mt-4 text-muted">
            {rosterInline
              ? "Next step: fill out your roster and sizes below. Your design and contact details are already attached."
              : "Next step: submit your team order. Your approved design and contact details are already attached."}
          </p>
          <Link
            href={teamOrderUrl}
            className="inline-block mt-6 clip-slant bg-brand text-on-brand display text-lg px-8 py-4 hover:bg-brand-dark transition-colors"
          >
            {rosterInline ? "Fill out your roster ↓" : "Submit Your Team Order →"}
          </Link>
          </>}
        </section>
      ) : !canApprove ? (
        <p>{jerseyCaps ? "This artwork review is closed." : "Artwork changes are closed for this order."} Please contact us for help.</p>
      ) : hasProof ? (
        <section className="flex flex-wrap gap-3">
          {!reviewMode && <p className="w-full text-sm text-muted">
            Need it faster? After artwork approval, choose <strong className="text-foreground">2-week Rush + shipping included</strong> under Production speed on this same order page. The total adds $100 for 1–49 pieces or $150 for 50+ pieces, with no additional shipping charge. Carrier transit follows production; availability must be confirmed.
          </p>}
          <p className="w-full text-foreground" aria-live="polite">
            {selected.length} selected{selected.length ? " · " + selected.map(label).join(", ") : ""}
            {jerseyCaps && selected.length > 0 && !validSelection && (
              <span className="block mt-1 text-brand">Select a jersey to approve this cap style with it.</span>
            )}
          </p>
          <button
            onClick={() => { setAck(false); setMessage(""); setConfirming(true); }}
            disabled={!validSelection || busy !== ""}
            className="clip-slant bg-brand hover:bg-brand-dark text-on-brand display text-lg px-8 py-4 transition-colors disabled:opacity-60"
          >
            {selected.length > 1 ? `✓ Approve ${selected.length} Selected` : "✓ Approve This Proof"}
          </button>
          <button
            onClick={() => setShowChanges((v) => !v)}
            hidden={adding}
            disabled={maxedOut}
            className="clip-slant border border-line text-foreground hover:bg-foreground/5 display text-lg px-8 py-4 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            title={maxedOut ? `You've used all ${maxRevisions} free revisions` : undefined}
          >
            Request Changes{maxedOut ? " (locked)" : ""}
          </button>

          {confirming && (
            <div
              className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="approve-confirm-title"
              onClick={(e) => { if (e.target === e.currentTarget && busy === "") setConfirming(false); }}
            >
              <div className="w-full max-w-lg max-h-[90dvh] overflow-y-auto bg-steel border border-amber-500/50 rounded-lg p-4 sm:p-6 text-left">
                <h2 id="approve-confirm-title" className="display text-2xl text-foreground">Review your selection</h2>
                {selected.map((url) => (
                  <div key={url} className="flex gap-3 items-center mt-3 text-sm text-foreground">
                    <Image src={url} alt={label(url)} width={104} height={78} unoptimized className="object-contain bg-white" />
                    <span>{label(url)}</span>
                  </div>
                ))}
                <p className="mt-3 text-sm text-foreground/90">
                  Approving locks {selected.length > 1 ? "these designs" : "this design"} as your final artwork. Check team logos, spelling and colors carefully.
                </p>
                <p className="mt-2 text-sm text-foreground/90">
                  <strong>This does not start production or charge you.</strong>{" "}
                  {reviewMode ? followUp : <>Next you&apos;ll confirm your roster, review the full price, and receive {rush ? "the required Rush pay-in-full invoice" : "the deposit invoice"}.</>}
                </p>
                {isJerseyProject && (brandingLocked ? (
                  <p className="mt-3 text-sm text-brand">Your branding choice is locked with the current price. Please contact us for changes.</p>
                ) : (
                  <BrandingChoice whiteLabel={removeBranding} disabled={!!busy} estimate={estimate}
                    onEstimate={reviewMode && !removeBranding ? undefined : value=>{setEstimate(value);setAck(false);}}
                    onChange={value=>{setRemoveBranding(value);setAck(false);}} />
                ))}
                <label className="mt-4 flex items-start gap-2.5 text-sm text-foreground cursor-pointer select-none">
                  <input
                    type="checkbox"
                    disabled={!!busy || !estimateValid}
                    checked={ack}
                    onChange={(e) => setAck(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-brand"
                  />
                  <span>{reviewMode ? "I’ve checked and approve the selected artwork." : "I've checked the artwork and approve it as the final design for this order."}{isJerseyProject && " " + brandingConsent(removeBranding)}</span>
                </label>
                <p className="mt-2 text-xs text-muted">
                  By approving you agree to our{" "}
                  <a href="/terms" target="_blank" rel="noopener noreferrer" className="text-brand hover:underline">Terms &amp; Conditions</a>.
                </p>
                {message && <p className="mt-3 text-sm text-brand">{message}</p>}
                <div className="mt-5 flex flex-wrap gap-3">
                  <button
                    onClick={approve}
                    disabled={!ack || !estimateValid || !validSelection || busy !== ""}
                    className="clip-slant bg-brand hover:bg-brand-dark text-on-brand display px-6 py-3 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {busy === "approving" ? "Approving…" : reviewMode ? "Approve artwork" : "Approve & continue"}
                  </button>
                  <button
                    onClick={() => setConfirming(false)}
                    disabled={busy !== ""}
                    className="clip-slant border border-line text-foreground hover:bg-foreground/5 display px-6 py-3 transition-colors disabled:opacity-50"
                  >
                    Go back
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      ) : (
        <p className="text-muted">No proof yet. We&apos;ll email you when it&apos;s ready.</p>
      )}

      {maxedOut && !isApproved && hasProof && (
        <section className="bg-steel border border-line p-5">
          <p className="text-sm text-foreground">
            You&apos;ve used all <strong>{maxRevisions} free revisions</strong>. For additional changes,
            email <a href="mailto:apparel@sluggerathletics.com" className="text-brand hover:underline">apparel@sluggerathletics.com</a>.
          </p>
        </section>
      )}

      {showChanges && canChoose && !adding && !maxedOut && (
        <section id="change-request-editor" className="scroll-mt-6 bg-steel border border-line p-5 space-y-4">
          <div>
            <h3 className="display text-foreground">Tell us what to change</h3>
            <p className="text-sm text-muted mt-1">
              Click pins on the proof to mark exactly what to change. You have{" "}
              <strong className="text-foreground">{revisionsLeft}</strong> revision{revisionsLeft === 1 ? "" : "s"} left.
            </p>
            {proofImages.length + supersededProofImages.length > 1 && (
              <p className="text-xs text-muted mt-1">
                Editing: <strong className="text-foreground">{proofLabels[activeProof] || "the selected proof"}</strong>. Choose another item&apos;s edit button to switch.
              </p>
            )}
          </div>

          {activeProof && (
            <ProofAnnotator
              proofUrl={activeProof}
              generalNote={generalNote}
              setGeneralNote={setGeneralNote}
              annotations={annotations}
              setAnnotations={setAnnotations}
              disabled={busy !== ""}
            />
          )}

          <button
            onClick={submitChanges}
            disabled={busy !== ""}
            className="clip-slant bg-brand text-on-brand display px-6 py-3 hover:bg-brand-dark disabled:opacity-60"
          >
            {busy === "requesting" ? "Sending..." : "Send Changes"}
          </button>
        </section>
      )}

      {expanded && <ProofLightbox src={expanded} onClose={() => setExpanded(null)} />}
    </div>
  );
}
