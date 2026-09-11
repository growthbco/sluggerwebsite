"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CLAIM_REPORT_WINDOW_DAYS } from "@/lib/customer-policy";
import { getIssueGuidance, ISSUE_ACKNOWLEDGMENTS, ISSUE_CATEGORIES, ISSUE_POLICY_VERSION, type OrderIssueItem, type OrderIssueSubmission } from "@/lib/order-issue-policy";

const STEPS = ["What’s wrong?", "Proof & photos", "Review & submit"];
const INPUT = "mt-2 w-full border border-line bg-steel px-3 py-3 text-base text-foreground placeholder:text-muted/60 focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand";
const SECONDARY = "border border-line px-4 py-2.5 text-sm text-foreground hover:border-brand focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand disabled:opacity-50";
const ACK_KEYS = ["accuracy", "reviewProcess"] as const;
const EMPTY_ACKS = { accuracy: false, reviewProcess: false };
const NEW_ITEM = (): OrderIssueItem => ({ piece: "", quantity: 1 });
const PROOF_LABELS = { not_sure: "I am not sure", differs: "The item differs from the approved proof / final order", matches: "The item matches what was approved, but I have a concern", not_seen: "I have not seen a proof / it does not apply" };
const CONDITION_LABELS = { new: "New / unworn and unwashed", worn: "Worn, but not washed or altered", washed: "Washed", altered: "Altered, repaired, or decorated further" };
type Draft = Omit<OrderIssueSubmission, "submissionId" | "policyVersion" | "contactName">;
type LocalPhoto = { id: string; file: File; url: string; originalName: string };
type Errors = Record<string, string>;

function Field({ id, label, optional, hint, children, className = "" }: { id: string; label: string; optional?: boolean; hint?: string; children: ReactNode; className?: string }) {
  return <div className={className}>
    <label htmlFor={id} className="text-sm font-semibold text-foreground">{label}{optional ? <span className="ml-1 font-normal text-muted">(optional)</span> : <span className="ml-1 text-brand" aria-hidden="true">*</span>}</label>
    {hint && <p id={`${id}-hint`} className="mt-1 text-sm text-muted">{hint}</p>}{children}
  </div>;
}
function BulletList({ items }: { items: string[] }) {
  return <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted">{items.map((item) => <li key={item}>{item}</li>)}</ul>;
}

/** Canvas re-encoding strips metadata; files remain local until final submit. */
async function preparePhoto(source: File): Promise<LocalPhoto> {
  if (!/\.(jpe?g|png|webp|heic|heif)$/i.test(source.name)) throw new Error(`${source.name}: choose a JPG, PNG, WebP, or HEIC photo.`);
  if (source.size > 25_000_000) throw new Error(`${source.name}: choose a photo smaller than 25 MB.`);
  const sourceUrl = URL.createObjectURL(source);
  const picture = new Image();
  try { picture.src = sourceUrl; await picture.decode(); if (!picture.naturalWidth || !picture.naturalHeight) throw new Error("Invalid dimensions"); }
  catch { URL.revokeObjectURL(sourceUrl); throw new Error(`${source.name}: this browser cannot open that photo. Please export it as JPG or PNG, or choose a screenshot.`); }
  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Your browser could not prepare photos. Try another browser or device.");
    let blob: Blob | null = null;
    for (const maxEdge of [1600, 1280, 960]) {
      const ratio = Math.min(1, maxEdge / Math.max(picture.naturalWidth, picture.naturalHeight));
      canvas.width = Math.max(1, Math.round(picture.naturalWidth * ratio)); canvas.height = Math.max(1, Math.round(picture.naturalHeight * ratio));
      context.fillStyle = "#ffffff"; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(picture, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.84, 0.7, 0.56, 0.42]) {
        blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
        if (blob && blob.size <= 450_000) break;
      }
      if (blob && blob.size <= 450_000) break;
    }
    if (!blob || blob.size > 450_000) throw new Error(`${source.name}: could not prepare this image. Please try a smaller photo.`);
    const id = crypto.randomUUID(); const file = new File([blob], `issue-${id}.jpg`, { type: "image/jpeg" });
    return { id, file, url: URL.createObjectURL(file), originalName: source.name };
  } finally { URL.revokeObjectURL(sourceUrl); }
}
function readableDate(value?: string): string {
  return value ? new Date(`${value}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "Not provided";
}

export function OrderIssueForm({ initialReference = "" }: { initialReference?: string }) {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft>({ email: "", orderReference: initialReference, category: "other", description: "", affectedItems: [NEW_ITEM()], proofComparison: "not_sure", signature: "", acknowledgments: { ...EMPTY_ACKS } });
  const [photos, setPhotos] = useState<LocalPhoto[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showPhotoExplanation, setShowPhotoExplanation] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [success, setSuccess] = useState<{ reference: string } | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const photosRef = useRef<LocalPhoto[]>([]);
  const submissionId = useRef<string | null>(null);
  const submitLock = useRef(false);
  const prepareLock = useRef(false);
  const guidance = getIssueGuidance(draft.category);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const conditionRelevant = draft.category === "manufacturing" || draft.category === "sizing";
  useEffect(() => () => { photosRef.current.forEach((photo) => URL.revokeObjectURL(photo.url)); }, []);

  function update<K extends keyof Draft>(key: K, value: Draft[K]) { setDraft((current) => ({ ...current, [key]: value, acknowledgments: { ...EMPTY_ACKS } })); }
  function updateItem(index: number, key: keyof OrderIssueItem, value: string | number) { update("affectedItems", draft.affectedItems.map((item, position) => position === index ? { ...item, [key]: value } : item)); }
  function goTo(next: number) { setErrors({}); setStep(next); window.requestAnimationFrame(() => { headingRef.current?.focus(); headingRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }); }
  function showErrors(nextErrors: Errors) { setErrors(nextErrors); window.requestAnimationFrame(() => { errorRef.current?.focus(); errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }); }
  function validateStep(index: number): Errors {
    const result: Errors = {};
    if (index === 0) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim())) result.email = "Enter a valid email so we can follow up.";
      if (draft.orderReference.trim().length < 3) result.orderReference = "Enter the order reference from your confirmation or invoice.";
      if (draft.description.trim().length < 20) result.description = "Describe the difference or issue in at least 20 characters.";
      draft.affectedItems.forEach((item, position) => {
        if (item.piece.trim().length < 2) result[`item-${position}-piece`] = `Piece ${position + 1}: enter the type of item using at least two characters.`;
        if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 999) result[`item-${position}-quantity`] = `Piece ${position + 1}: enter a quantity from 1 to 999.`;
        if (item.expected?.trim() && item.expected.trim().length < 2) result[`item-${position}-expected`] = `Piece ${position + 1}: add more detail about what you expected, or leave it blank.`;
        if (item.received?.trim() && item.received.trim().length < 2) result[`item-${position}-received`] = `Piece ${position + 1}: add more detail about what you received, or leave it blank.`;
      });
      if (draft.receivedDate && draft.receivedDate > today) result.receivedDate = "The delivery or pickup date cannot be in the future.";
      if (draft.firstReportedDate && draft.firstReportedDate > today) result.firstReportedDate = "The first reported date cannot be in the future.";
      if (draft.firstReportedDate && (draft.priorContactDetails || "").trim().length < 10) result.priorContactDetails = "Tell us how you first reported this, so we can find that conversation.";
    }
    if (index === 1 && photos.length < 2 && (draft.photoUnavailableReason || "").trim().length < 20) result.photos = "Add at least two photos, or explain in at least 20 characters why the requested photos are unavailable.";
    if (index === 2) {
      ACK_KEYS.forEach((key) => { if (!draft.acknowledgments[key]) result[`ack-${key}`] = "Review and check both acknowledgments before sending."; });
      if (draft.signature.trim().length < 2) result.signature = "Enter your full name to confirm this report.";
    }
    return result;
  }
  async function addPhotos(files: FileList | null) {
    if (!files?.length || prepareLock.current) return;
    if (photos.length + files.length > 6) { showErrors({ photos: "You can attach up to six photos. Remove a photo before adding more." }); return; }
    prepareLock.current = true; setPreparing(true); setErrors({});
    const added: LocalPhoto[] = []; const failures: string[] = [];
    for (const file of Array.from(files)) { try { added.push(await preparePhoto(file)); } catch (error) { failures.push(error instanceof Error ? error.message : "A photo could not be prepared."); } }
    const next = [...photosRef.current, ...added];
    if (next.reduce((total, photo) => total + photo.file.size, 0) > 3_000_000) { added.forEach((photo) => URL.revokeObjectURL(photo.url)); failures.push("These photos exceed the combined size limit. Try fewer photos."); }
    else { photosRef.current = next; setPhotos(next); setDraft((current) => ({ ...current, acknowledgments: { ...EMPTY_ACKS } })); }
    setPreparing(false); prepareLock.current = false;
    if (failures.length) showErrors({ photos: failures.join(" ") });
  }
  function removePhoto(id: string) {
    const removed = photos.find((photo) => photo.id === id); if (removed) URL.revokeObjectURL(removed.url);
    const next = photos.filter((photo) => photo.id !== id); photosRef.current = next; setPhotos(next); setDraft((current) => ({ ...current, acknowledgments: { ...EMPTY_ACKS } }));
  }
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (submitLock.current || preparing) return;
    const stepErrors = validateStep(step);
    if (Object.keys(stepErrors).length) { if (stepErrors.photos) setShowPhotoExplanation(true); showErrors(stepErrors); return; }
    if (step < 2) { goTo(step + 1); return; }
    for (let index = 0; index < 3; index++) { const found = validateStep(index); if (Object.keys(found).length) { setStep(index); if (found.photos) setShowPhotoExplanation(true); showErrors(found); return; } }
    submitLock.current = true; setSubmitting(true); setErrors({});
    try {
      submissionId.current ||= crypto.randomUUID();
      const details: OrderIssueSubmission = {
        ...draft, contactName: draft.signature.trim(), signature: draft.signature.trim(), email: draft.email.trim(), orderReference: draft.orderReference.trim(),
        description: draft.description.trim(), phone: draft.phone?.trim() || undefined, teamName: draft.teamName?.trim() || undefined,
        receivedDate: draft.receivedDate || undefined, firstReportedDate: draft.firstReportedDate || undefined, priorContactDetails: draft.priorContactDetails?.trim() || undefined,
        acceptedChangeDetails: draft.acceptedChangeDetails?.trim() || undefined, condition: conditionRelevant ? draft.condition : undefined, photoUnavailableReason: draft.photoUnavailableReason?.trim() || undefined,
        affectedItems: draft.affectedItems.map((item) => ({ ...item, piece: item.piece.trim(), expected: item.expected?.trim() || undefined, received: item.received?.trim() || undefined, playerName: item.playerName?.trim() || undefined, playerNumber: item.playerNumber?.trim() || undefined, size: item.size?.trim() || undefined })),
        submissionId: submissionId.current, policyVersion: ISSUE_POLICY_VERSION,
      };
      const payload = new FormData(); payload.append("details", JSON.stringify(details)); photos.forEach((photo) => payload.append("photos", photo.file));
      const response = await fetch("/api/order-issues", { method: "POST", body: payload });
      const body = await response.json().catch(() => null) as { ok?: boolean; reference?: string; error?: string; fieldErrors?: Record<string, string | string[]> } | null;
      if (!response.ok || !body?.ok || !body.reference) {
        const serverErrors: Errors = {}; if (body?.fieldErrors) Object.entries(body.fieldErrors).forEach(([field, value]) => { serverErrors[field] = Array.isArray(value) ? value.join(" ") : value; });
        showErrors({ submit: body?.error || "We could not confirm your report was saved. Please try again; your details and photos are still here.", ...serverErrors }); return;
      }
      setSuccess({ reference: body.reference }); window.requestAnimationFrame(() => { headingRef.current?.focus(); headingRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); });
    } catch { showErrors({ submit: "We could not confirm your report was saved. Check your connection and try again; your details and photos are still here." }); }
    finally { setSubmitting(false); submitLock.current = false; }
  }
  function inputA11y(id: string, hint = false) { return { id, "aria-invalid": Boolean(errors[id]), "aria-describedby": hint ? `${id}-hint` : undefined }; }

  if (success) return <section className="border border-brand/50 bg-brand/[0.06] p-6 sm:p-9" aria-live="polite">
    <p className="display text-sm text-brand">Report received</p><h2 ref={headingRef} tabIndex={-1} className="display mt-2 text-3xl text-foreground focus:outline-none">We have your order issue report.</h2>
    <p className="mt-4 text-lg text-foreground">Your reference: <strong className="break-all">{success.reference}</strong></p>
    <p className="mt-3 text-muted">Save this reference. Our team will review the order, proof, any confirmed changes, and your photos. We will contact you at {draft.email} about the next step.</p>
    <p className="mt-4 text-muted">Keep the affected pieces, tags, and packaging. Please wait for our instructions before returning, altering, or discarding anything.</p>
    <p className="mt-4 text-sm text-muted">Submitting a report does not automatically approve a remake or refund.</p><Link href="/returns" className="mt-6 inline-block text-brand underline underline-offset-4">Read the full order issue policy</Link>
  </section>;

  return <form onSubmit={handleSubmit} noValidate>
    <nav aria-label="Order issue progress"><ol className="grid grid-cols-3 gap-3">{STEPS.map((label, index) => <li key={label} aria-current={step === index ? "step" : undefined} className={`border-t-2 pt-3 ${index <= step ? "border-brand" : "border-line"}`}>
      <button type="button" disabled={index > step || submitting || preparing} onClick={() => goTo(index)} className="w-full text-left focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-default"><span className={`display text-sm ${index === step ? "text-brand" : "text-muted"}`}>{index < step ? "✓" : `0${index + 1}`}</span><span className={`mt-1 block text-xs sm:text-sm ${index === step ? "text-foreground" : "text-muted"}`}>{label}</span></button>
    </li>)}</ol></nav>
    <div className="mt-7 border border-line bg-steel/30 p-5 sm:p-7">
      <p className="text-xs text-muted">Step {step + 1} of 3 · Required fields are marked *</p><h2 ref={headingRef} tabIndex={-1} className="display mt-2 scroll-mt-24 text-2xl text-foreground focus:outline-none sm:text-3xl">{STEPS[step]}</h2>
      {Object.keys(errors).length > 0 && <div ref={errorRef} role="alert" tabIndex={-1} className="mt-5 border border-brand bg-brand/[0.08] p-4 text-sm text-foreground focus:outline-none"><p className="font-semibold">Please check the following:</p><ul className="mt-2 list-disc space-y-1 pl-5">{Array.from(new Set(Object.values(errors))).map((error) => <li key={error}>{error}</li>)}</ul></div>}
      <fieldset disabled={submitting} className="mt-6 min-w-0 space-y-5 disabled:opacity-70"><legend className="sr-only">{STEPS[step]}</legend>
        {step === 0 && <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="orderReference" label="Order reference"><input {...inputA11y("orderReference")} required maxLength={80} placeholder="For example, TO-ABC123" className={INPUT} value={draft.orderReference} onChange={(e) => update("orderReference", e.target.value)} /></Field>
            <Field id="email" label="Email for this report"><input {...inputA11y("email")} required type="email" autoComplete="email" maxLength={254} className={INPUT} value={draft.email} onChange={(e) => update("email", e.target.value)} /></Field>
          </div>
          <Field id="category" label="Main concern"><select {...inputA11y("category")} className={INPUT} value={draft.category} onChange={(e) => { const category = e.target.value as Draft["category"]; setDraft((current) => ({ ...current, category, deliveryNotReceived: category === "shipping" ? current.deliveryNotReceived : undefined, condition: category === "manufacturing" || category === "sizing" ? current.condition : undefined, acknowledgments: { ...EMPTY_ACKS } })); }}>{ISSUE_CATEGORIES.map((category) => <option key={category.value} value={category.value}>{category.label}</option>)}</select></Field>
          {draft.category === "shipping" && <label htmlFor="deliveryNotReceived" className="flex cursor-pointer items-start gap-3 text-sm text-foreground"><input id="deliveryNotReceived" type="checkbox" checked={Boolean(draft.deliveryNotReceived)} onChange={(e) => setDraft((current) => ({ ...current, deliveryNotReceived: e.target.checked, receivedDate: e.target.checked ? undefined : current.receivedDate, acknowledgments: { ...EMPTY_ACKS } }))} className="mt-0.5 h-5 w-5 shrink-0 accent-brand" /><span>My package has not been delivered / I have not received it</span></label>}
          <Field id="description" label={draft.category === "shipping" ? "What happened to the package?" : "How does what you received differ from the approved design or a later change we agreed to?"} hint={draft.category === "shipping" ? "Tell us what tracking shows and what is missing or damaged." : "Describe the issue once here. For placement, use the wearer's left or right."}><textarea {...inputA11y("description", true)} required minLength={20} maxLength={5000} rows={4} className={INPUT} value={draft.description} onChange={(e) => update("description", e.target.value)} /></Field>
          <div><h3 className="display text-lg text-foreground">Affected pieces</h3><p className="mt-1 text-sm text-muted">List only the pieces that need attention. Group identical pieces by quantity.</p>
            <datalist id="issue-piece-options">{["Jersey", "Long pants", "Shorts", "Hat", "1/4-zip pullover", "Jacket", "Socks", "Cheer top", "Cheer skirt", "Other"].map((piece) => <option key={piece} value={piece} />)}</datalist>
            <div className="mt-3 space-y-3">{draft.affectedItems.map((item, index) => <fieldset key={index} className="min-w-0 border border-line p-4"><legend className="px-2 text-xs font-semibold text-brand">Piece {index + 1}</legend>
              <div className="grid grid-cols-[minmax(0,1fr)_90px] gap-3">
                <Field id={`item-${index}-piece`} label="Piece"><input {...inputA11y(`item-${index}-piece`)} required list="issue-piece-options" minLength={2} maxLength={100} className={INPUT} value={item.piece} onChange={(e) => updateItem(index, "piece", e.target.value)} /></Field>
                <Field id={`item-${index}-quantity`} label="Quantity"><input {...inputA11y(`item-${index}-quantity`)} required type="number" inputMode="numeric" min={1} max={999} className={INPUT} value={item.quantity || ""} onChange={(e) => updateItem(index, "quantity", Number(e.target.value))} /></Field>
              </div>
              <details className="mt-3" open={Boolean(errors[`item-${index}-expected`] || errors[`item-${index}-received`]) || undefined}><summary className="cursor-pointer py-1 text-sm text-muted hover:text-foreground">Add player, size, or a different issue for this piece <span className="text-xs">(optional)</span></summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <Field id={`item-${index}-playerName`} label="Player name" optional><input id={`item-${index}-playerName`} maxLength={120} className={INPUT} value={item.playerName || ""} onChange={(e) => updateItem(index, "playerName", e.target.value)} /></Field>
                  <Field id={`item-${index}-playerNumber`} label="Number" optional><input id={`item-${index}-playerNumber`} maxLength={20} className={INPUT} value={item.playerNumber || ""} onChange={(e) => updateItem(index, "playerNumber", e.target.value)} /></Field>
                  <Field id={`item-${index}-size`} label="Size" optional><input id={`item-${index}-size`} maxLength={50} className={INPUT} value={item.size || ""} onChange={(e) => updateItem(index, "size", e.target.value)} /></Field>
                </div><p className="mt-4 text-xs text-muted">Only add details below if this piece has a different issue from the description above.</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <Field id={`item-${index}-expected`} label="Expected" optional><textarea {...inputA11y(`item-${index}-expected`)} maxLength={1000} rows={2} className={INPUT} value={item.expected || ""} onChange={(e) => updateItem(index, "expected", e.target.value)} /></Field>
                  <Field id={`item-${index}-received`} label="Received" optional><textarea {...inputA11y(`item-${index}-received`)} maxLength={1000} rows={2} className={INPUT} value={item.received || ""} onChange={(e) => updateItem(index, "received", e.target.value)} /></Field>
                </div>
              </details>{draft.affectedItems.length > 1 && <button type="button" className="mt-3 py-1 text-sm text-muted underline underline-offset-4 hover:text-foreground" onClick={() => update("affectedItems", draft.affectedItems.filter((_, position) => position !== index))}>Remove piece {index + 1}</button>}
            </fieldset>)}</div><button type="button" className={`mt-3 ${SECONDARY}`} disabled={draft.affectedItems.length >= 30} onClick={() => update("affectedItems", [...draft.affectedItems, NEW_ITEM()])}>+ Add another piece</button>
          </div>
          <details className="border-t border-line pt-4" open={Boolean(errors.receivedDate || errors.firstReportedDate || errors.priorContactDetails) || undefined}><summary className="cursor-pointer py-1 text-sm text-muted hover:text-foreground">Team, phone, delivery date, or earlier contact <span className="text-xs">(optional)</span></summary>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field id="teamName" label="Team or organization" optional><input {...inputA11y("teamName")} autoComplete="organization" maxLength={160} className={INPUT} value={draft.teamName || ""} onChange={(e) => update("teamName", e.target.value)} /></Field>
              <Field id="phone" label="Phone" optional><input {...inputA11y("phone")} type="tel" autoComplete="tel" maxLength={40} className={INPUT} value={draft.phone || ""} onChange={(e) => update("phone", e.target.value)} /></Field>
              {!draft.deliveryNotReceived && <Field id="receivedDate" label="Final delivery or pickup date" optional hint="Leave blank if unsure. For multiple packages, use the final delivery date."><input {...inputA11y("receivedDate", true)} type="date" max={today} className={INPUT} value={draft.receivedDate || ""} onChange={(e) => update("receivedDate", e.target.value)} /></Field>}
              <Field id="firstReportedDate" label="Date you first told us" optional><input {...inputA11y("firstReportedDate")} type="date" max={today} className={INPUT} value={draft.firstReportedDate || ""} onChange={(e) => update("firstReportedDate", e.target.value)} /></Field>
              <Field id="priorContactDetails" label="Earlier conversation" optional={!draft.firstReportedDate} hint="How did you contact us, and who did you speak with?" className="sm:col-span-2"><textarea {...inputA11y("priorContactDetails", true)} required={Boolean(draft.firstReportedDate)} maxLength={2000} rows={2} className={INPUT} value={draft.priorContactDetails || ""} onChange={(e) => update("priorContactDetails", e.target.value)} /></Field>
            </div>
          </details>
        </>}
        {step === 1 && <>
          <Field id="proofComparison" label="How does the item compare with the approved proof or final order?"><select {...inputA11y("proofComparison")} className={INPUT} value={draft.proofComparison} onChange={(e) => update("proofComparison", e.target.value as Draft["proofComparison"])}>{Object.entries(PROOF_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
          <details><summary className="cursor-pointer py-1 text-sm text-muted hover:text-foreground">Did we agree to a later change by text or email? <span className="text-xs">(optional)</span></summary><div className="mt-3"><Field id="acceptedChangeDetails" label="The change Slugger confirmed" optional hint="Tell us what we agreed to, when, and who confirmed it. A requested change is different from one we accepted. You can attach a screenshot below."><textarea {...inputA11y("acceptedChangeDetails", true)} maxLength={2000} rows={3} className={INPUT} value={draft.acceptedChangeDetails || ""} onChange={(e) => update("acceptedChangeDetails", e.target.value)} /></Field></div></details>
          <div className="grid gap-4 border-y border-line py-4 sm:grid-cols-2"><section><h3 className="text-sm font-semibold text-foreground">May be covered</h3><BulletList items={guidance.covered} /></section><section><h3 className="text-sm font-semibold text-foreground">Generally not covered</h3><BulletList items={guidance.notCovered} /></section></div>
          <section><h3 className="display text-lg text-foreground">Show us the difference</h3><BulletList items={guidance.photos} /></section>
          <div className="border border-dashed border-line p-4"><label htmlFor="photos" className="block text-sm font-semibold text-foreground">Add 2–6 photos</label>
            <input {...inputA11y("photos", true)} type="file" multiple accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" disabled={preparing || photos.length >= 6} onChange={(e) => { void addPhotos(e.target.files); e.target.value = ""; }} className="mt-3 block w-full min-w-0 text-sm text-muted file:mr-3 file:border-0 file:bg-brand file:px-4 file:py-2.5 file:font-semibold file:text-on-brand file:hover:bg-brand-dark" />
            <p id="photos-hint" className="mt-3 text-xs leading-relaxed text-muted">JPG, PNG, WebP, or supported HEIC. Photos are resized here and stay on this device until you submit.</p><p role="status" className="mt-2 text-sm text-foreground">{preparing ? "Preparing your photos…" : `${photos.length} of 6 photos added`}</p>
          </div>
          {photos.length > 0 && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{photos.map((photo, index) => <figure key={photo.id} className="min-w-0 border border-line p-2">
            {/* Local object URLs cannot be served by the Next image optimizer. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo.url} alt={`Attached photo ${index + 1}: ${photo.originalName}`} className="aspect-square w-full bg-steel object-contain" /><figcaption className="mt-2 truncate text-xs text-muted">{index + 1}. {photo.originalName}</figcaption><button type="button" disabled={preparing} className="mt-1 px-1 py-2 text-sm text-brand underline underline-offset-4" onClick={() => removePhoto(photo.id)}>Remove photo {index + 1}</button>
          </figure>)}</div>}
          <div><button type="button" aria-expanded={showPhotoExplanation || Boolean(draft.photoUnavailableReason)} aria-controls="photo-explanation" onClick={() => setShowPhotoExplanation(!showPhotoExplanation)} className="py-1 text-sm text-muted underline underline-offset-4 hover:text-foreground">I cannot provide the requested photos</button>
            {(showPhotoExplanation || draft.photoUnavailableReason) && <div id="photo-explanation" className="mt-3"><Field id="photoUnavailableReason" label="Explain what is unavailable" optional={photos.length >= 2} hint="For missing items or a missing package, tell us what evidence you do have."><textarea {...inputA11y("photoUnavailableReason", true)} required={photos.length < 2} maxLength={2000} rows={3} className={INPUT} value={draft.photoUnavailableReason || ""} onChange={(e) => update("photoUnavailableReason", e.target.value)} /></Field></div>}
          </div>
          {conditionRelevant && <details><summary className="cursor-pointer py-1 text-sm text-muted hover:text-foreground">Wear, washing, or alterations <span className="text-xs">(optional)</span></summary><div className="mt-3"><Field id="condition" label="Condition of the affected pieces" optional><select {...inputA11y("condition")} className={INPUT} value={draft.condition || ""} onChange={(e) => update("condition", (e.target.value || undefined) as Draft["condition"])}><option value="">Choose if relevant</option>{Object.entries(CONDITION_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field></div></details>}
          <p className="text-xs leading-relaxed text-muted">Please report issues within {CLAIM_REPORT_WINDOW_DAYS} calendar days of final delivery or pickup. Earlier contact or uncertain dates can be reviewed. <Link href="/returns" target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-4">Full policy (opens a new tab)</Link></p>
        </>}
        {step === 2 && <>
          <div className="flex items-start justify-between gap-3"><div><h3 className="display text-lg text-foreground">{draft.orderReference}</h3><p className="mt-1 break-all text-sm text-muted">{draft.email}</p></div><button type="button" className="shrink-0 py-1 text-sm text-brand underline underline-offset-4" onClick={() => goTo(0)}>Edit report</button></div>
          <section className="border-y border-line py-4"><h3 className="text-sm font-semibold text-foreground">{ISSUE_CATEGORIES.find((category) => category.value === draft.category)?.label}</h3><p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted">{draft.description}</p>
            <div className="mt-4 space-y-3">{draft.affectedItems.map((item, index) => <div key={index} className="border-l-2 border-brand pl-3 text-sm"><h4 className="font-semibold text-foreground">{item.quantity} × {item.piece}</h4>
              {(item.playerName || item.playerNumber || item.size) && <p className="mt-1 text-muted">{[item.playerName, item.playerNumber ? `#${item.playerNumber}` : "", item.size ? `Size: ${item.size}` : ""].filter(Boolean).join(" · ")}</p>}
              {item.expected && <p className="mt-1 whitespace-pre-wrap break-words text-muted"><span className="text-foreground">Expected: </span>{item.expected}</p>}{item.received && <p className="mt-1 whitespace-pre-wrap break-words text-muted"><span className="text-foreground">Received: </span>{item.received}</p>}
            </div>)}</div>
            {(draft.teamName || draft.phone || draft.receivedDate || draft.firstReportedDate || draft.priorContactDetails || draft.deliveryNotReceived) && <dl className="mt-4 space-y-2 text-sm">
              {draft.teamName && <div><dt className="inline text-muted">Team: </dt><dd className="inline text-foreground">{draft.teamName}</dd></div>}{draft.phone && <div><dt className="inline text-muted">Phone: </dt><dd className="inline text-foreground">{draft.phone}</dd></div>}
              {draft.deliveryNotReceived ? <div><dt className="inline text-muted">Delivery: </dt><dd className="inline text-foreground">Package not delivered / not received</dd></div> : draft.receivedDate && <div><dt className="inline text-muted">Final delivery / pickup: </dt><dd className="inline text-foreground">{readableDate(draft.receivedDate)}</dd></div>}
              {draft.firstReportedDate && <div><dt className="inline text-muted">First reported: </dt><dd className="inline text-foreground">{readableDate(draft.firstReportedDate)}</dd></div>}{draft.priorContactDetails && <div><dt className="text-muted">Earlier contact:</dt><dd className="mt-1 whitespace-pre-wrap break-words text-foreground">{draft.priorContactDetails}</dd></div>}
            </dl>}
          </section>
          <section><div className="flex items-center justify-between gap-3"><h3 className="display text-lg text-foreground">Proof &amp; photos</h3><button type="button" className="py-1 text-sm text-brand underline underline-offset-4" onClick={() => goTo(1)}>Edit evidence</button></div><p className="mt-2 text-sm text-muted">{PROOF_LABELS[draft.proofComparison]}</p>
            {draft.acceptedChangeDetails && <div className="mt-3 text-sm"><p className="font-semibold text-foreground">Later change you say Slugger agreed to</p><p className="mt-1 whitespace-pre-wrap break-words text-muted">{draft.acceptedChangeDetails}</p></div>}{conditionRelevant && draft.condition && <p className="mt-2 text-sm text-muted">Condition: {CONDITION_LABELS[draft.condition]}</p>}
            {photos.length > 0 && <div className="mt-3 grid grid-cols-3 gap-2">{photos.map((photo, index) => (
              // Local previews are intentionally not sent to the image optimizer.
              // eslint-disable-next-line @next/next/no-img-element
              <img key={photo.id} src={photo.url} alt={`Report photo ${index + 1}: ${photo.originalName}`} className="aspect-square w-full border border-line bg-steel object-contain" />
            ))}</div>}<p className="mt-2 text-xs text-muted">{photos.length} {photos.length === 1 ? "photo" : "photos"} attached</p>{draft.photoUnavailableReason && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted">Photo explanation: {draft.photoUnavailableReason}</p>}
          </section>
          <div className="border-t border-line pt-5"><Field id="signature" label="Your full name" hint="Enter your name to confirm this report."><input {...inputA11y("signature", true)} required autoComplete="name" maxLength={120} className={INPUT} value={draft.signature} onChange={(e) => update("signature", e.target.value)} /></Field>
            <div className="mt-5 space-y-4">{ACK_KEYS.map((key) => <label key={key} htmlFor={`ack-${key}`} className="flex cursor-pointer items-start gap-3 text-sm leading-relaxed text-muted"><input {...inputA11y(`ack-${key}`)} required type="checkbox" checked={draft.acknowledgments[key]} onChange={(e) => setDraft((current) => ({ ...current, acknowledgments: { ...current.acknowledgments, [key]: e.target.checked } }))} className="mt-1 h-5 w-5 shrink-0 accent-brand" /><span>{ISSUE_ACKNOWLEDGMENTS[key]}</span></label>)}</div>
            <p className="mt-4 text-xs leading-relaxed text-muted">These confirmations do not waive rights or remedies that cannot be excluded by law. <Link href="/returns" target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-4">Full policy</Link> · <Link href="/privacy" target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-4">Privacy</Link></p>
          </div>
        </>}
      </fieldset>
      <div className="mt-7 flex flex-col-reverse gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
        {step > 0 ? <button type="button" disabled={submitting || preparing} onClick={() => goTo(step - 1)} className={SECONDARY}>Back</button> : <p className="text-center text-xs text-muted sm:text-left">Nothing is sent until you submit.</p>}
        <button type="submit" disabled={submitting || preparing} className="display clip-slant bg-brand px-6 py-3.5 text-center text-base text-on-brand transition-colors hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand disabled:opacity-60">{submitting ? "Submitting your report…" : step === 2 ? "Submit for review" : step === 0 ? "Continue to proof & photos" : "Review my report"}</button>
      </div>
    </div>
  </form>;
}
