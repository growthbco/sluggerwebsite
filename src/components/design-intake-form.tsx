"use client";

import { useEffect, useRef, useState } from "react";
import { isReversibleBasketball, REVERSIBLE_BASKETBALL_STYLE } from "@/lib/design-jersey";
import { layerNames, pieceRange, type LayerKey } from "@/lib/team-estimate";
import { trackLead } from "@/lib/marketing-analytics";
import { DropZone } from "@/components/drop-zone";
import { SmsConsentNote } from "@/components/sms-consent";
import { loadRememberedContact, saveRememberedContact } from "@/lib/remembered-contact";
import Image from "next/image";
import { upload } from "@vercel/blob/client";
import { DeliveryTimingAcknowledgment } from "@/components/delivery-timing-acknowledgment";

type Uploaded = { url: string; pathname: string };

import { HALLOWEEN_DESIGNS, withHalloweenContext, type HalloweenConcept } from "@/lib/halloween-designs";
import { CHRISTMAS_DESIGNS, withChristmasContext, type ChristmasConcept } from "@/lib/christmas-designs";
import { KICKBALL_BRIEF, withKickballContext } from "@/lib/lead-inquiries";

function jerseyStylesFor(sport: string) {
  if (/\bflag[ _-]*football\b/i.test(sport)) return ["Flag Football Jersey"];
  if (/\bhockey\b/i.test(sport)) return ["Hockey Jersey"];
  if (/\bfootball\b/i.test(sport)) return ["Football (Regular Fit)", "Football (Over Pads)"];
  if (/\bbowling\b/i.test(sport)) return ["Crew neck", "Bowling Shirt (Camp Collar)", "V-neck", "Two-button", "Quarter-zip"];
  const styles = ["Full-button", "Two-button", "Quarter-zip", "Crew neck", "V-neck", "Bowling Shirt (Camp Collar)", "Sleeveless / Tank"];
  return /^basketball$/i.test(sport.trim()) ? [REVERSIBLE_BASKETBALL_STYLE, ...styles] : styles;
}

export function DesignIntakeForm({ initialSport = "", initialStyle = "", initialPieces, initialPlayers, initialExtras = [], initialLayer, halloweenConcept, christmasConcept, kickball = false }: {
  initialSport?: string;
  initialStyle?: string;
  initialPieces?: number;
  initialPlayers?: number;
  initialExtras?: string[];
  initialLayer?: LayerKey;
  halloweenConcept?: HalloweenConcept;
  christmasConcept?: ChristmasConcept;
  kickball?: boolean;
}) {
  const [teamName, setTeamName] = useState("");
  const [sport, setSport] = useState(initialSport);
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [selectedProducts, setProductTypes] = useState<string[]>(initialLayer ? ["Jacket"] :
    initialStyle || halloweenConcept || christmasConcept || kickball ? ["Jersey / Shirt", ...initialExtras] : []);
  const [layer, setLayer] = useState(initialLayer);
  const [players, setPlayers] = useState(initialPlayers);
  const [manualRange, setManualRange] = useState(initialPlayers ? "" : pieceRange(initialPieces ?? 0));
  const styleOptions = jerseyStylesFor(sport);
  const [jerseyStyle, setJerseyStyle] = useState(initialStyle || (styleOptions.length === 1 ? styleOptions[0] : ""));
  const reversibleSet = selectedProducts.includes("Jersey / Shirt") && isReversibleBasketball(jerseyStyle);
  const productTypes = reversibleSet && !selectedProducts.includes("Shorts") ? [...selectedProducts, "Shorts"] : selectedProducts;
  const total = players ? players * productTypes.length : 0;
  const estimatedPieces = players ? pieceRange(total) : manualRange;
  function setEstimatedPieces(range: string) {
    // Manual estimates take precedence over the calculator, even within the same range.
    setPlayers(undefined);
    setManualRange(range);
  }
  function updateSport(value: string) {
    setSport(value);
    const options = jerseyStylesFor(value);
    setJerseyStyle((previous) => options.length === 1 ? options[0] : options.includes(previous) ? previous : "");
  }
  const [otherProduct, setOtherProduct] = useState("");
  const [vision, setVision] = useState(halloweenConcept ? HALLOWEEN_DESIGNS[halloweenConcept].brief : christmasConcept ? CHRISTMAS_DESIGNS[christmasConcept].brief : kickball ? KICKBALL_BRIEF : "");
  const [colors, setColors] = useState("");
  const [colorHexes, setColorHexes] = useState<string[]>([]);
  const [pickerColor, setPickerColor] = useState("#B8A36C");
  const [neededBy, setNeededBy] = useState("");
  const [images, setImages] = useState<Uploaded[]>([]);
  const [uploading, setUploading] = useState(false);
  const sending = useRef(false);
  const [status, setStatus] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [message, setMessage] = useState("");
  const [statusUrl, setStatusUrl] = useState<string | null>(null);
  const [welcomeBack, setWelcomeBack] = useState(false);
  const [smsOptIn, setSmsOptIn] = useState(false);
  const [ackDelays, setAckDelays] = useState(false);
  const [formOpenedAt] = useState(() => Date.now());

  // Returning customer on the same device: prefill contact info so they don't
  // retype it. Saved (locally only) after each successful submit.
  useEffect(() => {
    const saved = loadRememberedContact();
    if (!saved) return;
    // Restore browser-only fields after hydration without replacing anything already typed.
    const frame = requestAnimationFrame(() => {
      setContactName((v) => v || saved.name);
      setContactEmail((v) => v || saved.email);
      setContactPhone((v) => v || saved.phone);
      setWelcomeBack(true);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const inputCls =
    "w-full bg-steel border border-line px-3 py-2.5 text-foreground placeholder:text-muted/60 focus:border-brand focus:outline-none";

  // What the customer wants us to mock up. "Jersey" reveals a cut dropdown;
  // "Other" reveals a free-text box.
  const PRODUCT_OPTIONS = ["Jersey / Shirt", "Polo - Dri-Fit", "Polo - Pin-Dot", "Shorts", "Pants", "Hoodie", "Jacket", "Hat", "Socks",
    ...(/^baseball$/i.test(sport.trim()) || productTypes.includes("Team belt") ? ["Team belt"] : []), "Bag", "Other"];
  const PIECE_RANGES = ["1-5", "6-9", "10-14", "15-24", "25+"];
  const wantsJersey = productTypes.includes("Jersey / Shirt");
  const wantsOther = productTypes.includes("Other");

  function toggleProduct(p: string) {
    setProductTypes((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  }

  function addColor() {
    const hex = pickerColor.toUpperCase();
    setColorHexes((prev) => (prev.includes(hex) ? prev : [...prev, hex]));
  }
  function removeColor(hex: string) {
    setColorHexes((prev) => prev.filter((c) => c !== hex));
  }

  async function handleFiles(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    setMessage("");
    try {
      const uploaded: Uploaded[] = [];
      for (const file of Array.from(files)) {
        if (file.size > 15 * 1024 * 1024) {
          throw new Error(`${file.name} is larger than 15MB.`);
        }
        const blob = await upload(`design-inspiration/${file.name}`, file, {
          access: "public",
          handleUploadUrl: "/api/design-request/upload",
        });
        uploaded.push({ url: blob.url, pathname: blob.pathname });
      }
      setImages((prev) => [...prev, ...uploaded]);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  function removeImage(i: number) {
    setImages((prev) => prev.filter((_, idx) => idx !== i));
  }

  async function submit() {
    if (sending.current) return;
    sending.current = true;
    setStatus("sending");
    setMessage("");
    try {
      // Send "Other" as the typed text (falls back to the literal "Other").
      const sendProducts = productTypes.map((p) =>
        p === "Jacket" && layer ? layerNames[layer] : p === "Other" ? (otherProduct.trim() || "Other") : p,
      );
      const brief = players && total
        ? [vision.trim(), `Estimated order of ${players} per selected item (${total} pieces total).`].filter(Boolean).join("\n\n")
        : vision;
      const res = await fetch("/api/design-request/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          teamName,
          sport,
          contactName,
          contactEmail,
          contactPhone,
          productTypes: sendProducts,
          jerseyStyle: wantsJersey && jerseyStyle ? jerseyStyle : undefined,
          vision: withKickballContext(kickball, withChristmasContext(christmasConcept, withHalloweenContext(halloweenConcept, brief))),
          colors,
          colorHexes,
          inspirationImages: images.map((i) => i.url),
          neededBy: neededBy || undefined,
          estimatedPieces: estimatedPieces || undefined,
          smsConsent: smsOptIn,
          delaysAck: ackDelays,
        }),
      });
      const data = await res.json();
      if (!res.ok || data?.ok === false || (!data?.reference && !data?.statusUrl)) {
        throw new Error(data?.error || "Could not submit your design request.");
      }
      if (data.ok === true && typeof data.reference === "string" && data.reference.trim()) {
        trackLead("design_request", data.reference, sport);
      }
      // Design is free: always land on the success screen with the status URL.
      setStatus("done");
      setStatusUrl(data.statusUrl);
      saveRememberedContact({ name: contactName, email: contactEmail, phone: contactPhone });
      if (data.waived) setMessage(data.waivedReason || "waived");
    } catch (e) {
      sending.current = false;
      setStatus("error");
      setMessage((e as Error).message);
    }
  }

  if (status === "done") {
    const returning = message === "returning_customer";
    return (
      <div className="bg-steel border border-line p-8 text-center">
        <div className="mx-auto h-12 w-12 grid place-items-center clip-slant bg-brand text-on-brand display text-xl">✓</div>
        <h2 className="display text-2xl text-foreground mt-4">
          {returning ? "Welcome back!" : "Design request received!"}
        </h2>
        <p className="mt-3 text-muted">
          {returning
            ? "Welcome back - our in-house designer is already on your mockup. Track its progress here:"
            : "Our in-house designer will get started on your mockup. You can track its progress here:"}
        </p>
        {!returning && (
          <p className="mt-2 text-sm text-brand">The design is on us - always free.</p>
        )}
        {statusUrl && (
          <div className="mt-4">
            <a href={statusUrl} className="text-brand hover:underline break-all text-sm">{statusUrl}</a>
            <p className="text-xs text-muted mt-2">Bookmark this link - you&apos;ll use it to approve the proof.</p>
          </div>
        )}
      </div>
    );
  }

  const canSubmit =
    teamName &&
    contactName &&
    contactEmail &&
    productTypes.length > 0 &&
    estimatedPieces &&
    (vision.trim() || images.length > 0) &&
    ackDelays &&
    !uploading;

  return (
    <form
      className="space-y-8"
      onSubmit={(event) => { event.preventDefault(); void submit(); }}
    >
      {initialStyle && <p className="border-l-2 border-brand pl-4 text-sm text-muted">
        We’ve filled in your {initialSport.toLowerCase()} shirt style{initialPieces ? " and team size range" : ""}. You can change any selection below.
      </p>}
      {halloweenConcept && <aside className="border border-brand/50 bg-brand/10 p-5"><p className="display text-xl text-brand">Halloween design · {HALLOWEEN_DESIGNS[halloweenConcept].title}</p><p className="mt-2 text-sm text-muted">Your selected starting point is attached to your design brief. Choose your sport and jersey style below, and edit the description to make it yours.</p></aside>}
      {christmasConcept && <aside className="border border-brand/50 bg-brand/10 p-5"><p className="display text-xl text-brand">Christmas design · {CHRISTMAS_DESIGNS[christmasConcept].title}</p><p className="mt-2 text-sm text-muted">Your selected starting point is attached to your design brief. Choose your sport and jersey style below, and edit the description to make it yours. Long sleeves are quoted separately.</p></aside>}
      {kickball && <aside className="border border-brand/50 bg-brand/10 p-5"><p className="display text-xl text-brand">Your kickball team design</p><p className="mt-2 text-sm text-muted">Kickball and jerseys are selected to get you started. Add your team details below; you can still change the sport, products, and style.</p></aside>}
      {total > 0 && (
        <aside className="rounded-md border border-line bg-steel p-4" aria-label="Team estimate">
          <p className="font-semibold">Your team estimate · {players} per item · {total} pieces</p>
          <p className="mt-1 text-sm">{productTypes.map(p => p === "Jacket" && layer ? layerNames[layer] :
            p === "Jersey / Shirt" && jerseyStyle ? (jerseyStyle.endsWith("Jersey") ? jerseyStyle : jerseyStyle + " jersey") : p).join(" · ")}</p>
          <a className="inline-block pt-2 text-sm font-semibold underline underline-offset-4" href="#estimate-quantity">Change quantities</a>
        </aside>
      )}
      {/* Team + contact */}
      <fieldset className="grid gap-4 border-0 p-0 sm:grid-cols-2">
        <legend className="display mb-1 text-xl text-foreground">1. Team and contact</legend>
        <div>
          <label htmlFor="design-team-name" className="display text-sm text-foreground">Team / Business Name *</label>
          <input id="design-team-name" name="teamName" autoComplete="organization" required className={`mt-2 ${inputCls}`} value={teamName} onChange={(e) => setTeamName(e.target.value)} placeholder="e.g. Sandstorm Softball" />
        </div>
        <div>
          <label htmlFor="design-sport" className="display text-sm text-foreground">Sport / Use</label>
          <input id="design-sport" name="sport" className={`mt-2 ${inputCls}`} value={sport} onChange={(e) => updateSport(e.target.value)} placeholder="Softball, baseball, business..." />
        </div>
        <div>
          <label htmlFor="design-contact-name" className="display text-sm text-foreground">Your Name *</label>
          {welcomeBack && (
            <p className="mt-1 text-xs text-brand">Welcome back! We filled in your info from last time - double-check it&apos;s still right.</p>
          )}
          <input id="design-contact-name" name="contactName" autoComplete="name" required className={`mt-2 ${inputCls}`} value={contactName} onChange={(e) => setContactName(e.target.value)} placeholder="Your name" />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="design-contact-email" className="display text-sm text-foreground">Email *</label>
            <input id="design-contact-email" name="contactEmail" autoComplete="email" required className={`mt-2 ${inputCls}`} type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="you@email.com" />
          </div>
          <div>
            <label htmlFor="design-contact-phone" className="display text-sm text-foreground">Phone</label>
            <input id="design-contact-phone" name="contactPhone" autoComplete="tel" className={`mt-2 ${inputCls}`} type="tel" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder="(000) 000-0000" />
          </div>
        </div>
        <div className="sm:col-span-2">
          <SmsConsentNote onChange={setSmsOptIn} />
        </div>
      </fieldset>

      {/* What to mock up */}
      <fieldset className="border-0 p-0">
        <legend className="display text-xl text-foreground">2. Products and quantity</legend>
        <p className="mt-2 display text-sm text-foreground">What do you want us to mock up? *</p>
        <p className="text-sm text-muted mt-1">Pick everything you&apos;d like designed. You can choose more than one.</p>
        <p className="mt-2 text-sm bg-brand/10 border border-brand/40 text-foreground p-3">
          Please only select the pieces you actually plan to buy. Each mockup takes real design
          time to create, so we&apos;d rather focus on the gear you intend to order than design things
          that won&apos;t get made.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {PRODUCT_OPTIONS.map((p) => {
            const on = productTypes.includes(p);
            return (
              <button
                key={p}
                type="button"
                disabled={reversibleSet && p === "Shorts"}
                onClick={() => toggleProduct(p)}
                aria-pressed={on}
                className={`min-h-11 display text-sm px-3.5 py-2 border transition-colors ${
                  on
                    ? "bg-brand text-on-brand border-brand"
                    : "bg-steel text-foreground border-line hover:border-brand/50"
                }`}
              >
                {on ? "✓ " : ""}
                {p}
              </button>
            );
          })}
        </div>

        {wantsJersey && (
          <div className="mt-4">
            <label htmlFor="design-jersey-style" className="display text-sm text-foreground">Jersey / shirt style</label>
            <select
              id="design-jersey-style"
              name="jerseyStyle"
              className={`mt-2 ${inputCls} max-w-xs`}
              value={jerseyStyle}
              onChange={(e) => setJerseyStyle(e.target.value)}
            >
              {styleOptions.length > 1 && <option value="">Not sure yet - recommend one</option>}
              {styleOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            {reversibleSet && <p className="mt-2 text-sm text-muted">Each $85 set includes one reversible jersey and one pair of shorts. Pick a regular V-neck for a single-layer jersey.</p>}
            {styleOptions.includes("Football (Over Pads)") && <p className="mt-2 text-sm text-muted">Choose regular fit ($35) for play without shoulder pads or over pads ($45) for extra room.</p>}
            {jerseyStyle === "Flag Football Jersey" && <p className="mt-2 text-sm text-muted">Sleeveless spandex top ($28). Select Shorts above for matching shorts ($28 more).</p>}
            {jerseyStyle === "Hockey Jersey" && <p className="mt-2 text-sm text-muted">Standard or lace-up collar ($55). Include your preference in the design notes.</p>}
          </div>
        )}

        {layer && productTypes.includes("Jacket") && (
          <div className="mt-4">
            <label htmlFor="design-jacket-cut" className="display text-sm text-foreground">Jacket style</label>
            <select className={`mt-2 ${inputCls}`} id="design-jacket-cut" value={layer}
              onChange={e => setLayer(e.target.value === "pullover" ? "pullover" : "jacket")}>
              <option value="jacket">{layerNames.jacket}</option>
              <option value="pullover">{layerNames.pullover}</option>
            </select>
          </div>
        )}
        {wantsOther && (
          <div className="mt-4">
            <label htmlFor="design-other-product" className="display text-sm text-foreground">Tell us what else</label>
            <input
              id="design-other-product"
              name="otherProduct"
              className={`mt-2 ${inputCls}`}
              value={otherProduct}
              onChange={(e) => setOtherProduct(e.target.value)}
              placeholder="e.g. bags, beanies, warmup jackets..."
            />
          </div>
        )}
      </fieldset>

      {/* Approximate order size - qualifies the request before design work
          starts. A full custom design isn't practical for a single piece. */}
      <fieldset className="border-0 p-0">
        <legend className="display text-sm text-foreground">About how many pieces total? *</legend>
        <p className="text-sm text-muted mt-1">A rough count is fine - players plus coaches, all items combined.</p>
        {players !== undefined && (
          <div id="estimate-quantity" className="mt-3 scroll-mt-32">
            <label className="text-sm font-semibold" htmlFor="estimate-players">Quantity of each item</label>
            <div className="mt-1 flex flex-wrap items-center gap-3">
              <input id="estimate-players" className="w-28 rounded-md border border-line bg-steel px-3 py-2 text-base text-foreground"
                type="number" step="1" min="1" inputMode="numeric" defaultValue={initialPlayers}
                onChange={e => {
                  const n = e.target.valueAsNumber;
                  setPlayers(n > 0 && Number.isSafeInteger(n * 12) ? n : 0);
                }} />
              <span className="text-sm" aria-live="polite">{total} pieces combined</span>
            </div>
            <p className="mt-1 text-sm text-muted">Different quantities per item? Choose a range below and include the breakdown in your notes.</p>
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {PIECE_RANGES.map((r) => {
            const on = estimatedPieces === r;
            return (
              <button
                key={r}
                type="button"
                onClick={() => setEstimatedPieces(r)}
                aria-pressed={on}
                className={`min-h-11 display text-sm px-3.5 py-2 border transition-colors ${
                  on
                    ? "bg-brand text-on-brand border-brand"
                    : "bg-steel text-foreground border-line hover:border-brand/50"
                }`}
              >
                {on ? "✓ " : ""}
                {r} pieces
              </button>
            );
          })}
        </div>
        {estimatedPieces === "1-5" && (
          <p className="mt-3 text-sm bg-brand/10 border border-brand/40 text-foreground p-3">
            Heads up: custom orders - including embroidered hats - start at 6 pieces per
            design, so we may not be able to take this on below that. Growing roster? Pick the
            range you expect to end up at.
          </p>
        )}
      </fieldset>

      {/* Brief */}
      <fieldset className="space-y-6 border-0 p-0">
        <legend className="display text-xl text-foreground">3. Your design brief</legend>
      <div>
        <label htmlFor="design-vision" className="display text-sm text-foreground">Describe your vision</label>
        <textarea
          id="design-vision"
          name="vision"
          className={`mt-2 ${inputCls} min-h-32 resize-y`}
          value={vision}
          onChange={(e) => setVision(e.target.value)}
          placeholder="What look are you going for? Theme, mood, references (e.g. 'Vice City vibe, palm trees, neon pink/teal')..."
        />
      </div>

      <div>
        <label className="display text-sm text-foreground">Colors</label>
        <p className="text-sm text-muted mt-1">Pick your exact colors from the wheel and add as many as you need.</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 cursor-pointer bg-steel border border-line px-3 py-2 hover:border-brand/50">
            <input
              type="color"
              value={pickerColor}
              onChange={(e) => setPickerColor(e.target.value)}
              className="h-8 w-8 cursor-pointer border-0 bg-transparent p-0"
              aria-label="Color wheel"
            />
            <span className="text-xs font-mono text-muted">{pickerColor.toUpperCase()}</span>
          </label>
          <button
            type="button"
            onClick={addColor}
            className="display text-sm px-4 py-2.5 border border-brand text-brand hover:bg-brand/10"
          >
            + Add color
          </button>
        </div>

        {colorHexes.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {colorHexes.map((hex) => (
              <span key={hex} className="inline-flex items-center gap-2 bg-steel border border-line pl-1.5 pr-1 py-1">
                <span className="h-5 w-5 border border-line" style={{ backgroundColor: hex }} />
                <span className="text-xs font-mono text-foreground">{hex}</span>
                <button
                  type="button"
                  onClick={() => removeColor(hex)}
                  className="grid h-5 w-5 place-items-center text-muted hover:bg-brand hover:text-on-brand text-xs"
                  aria-label={`Remove ${hex}`}
                >
                  ✕
                </button>
              </span>
            ))}
          </div>
        )}

        <label htmlFor="design-color-notes" className="sr-only">Additional color notes</label>
        <input
          id="design-color-notes"
          name="colorNotes"
          className={`mt-3 ${inputCls}`}
          value={colors}
          onChange={(e) => setColors(e.target.value)}
          placeholder="Any color notes? e.g. 'gold should be metallic', 'match our logo teal'..."
        />
      </div>
      </fieldset>

      <fieldset className="space-y-6 border-0 p-0">
        <legend className="display text-xl text-foreground">4. Timing and references</legend>
      <div>
        <label htmlFor="design-needed-by" className="display text-sm text-foreground">When do you need the uniforms in hand?</label>
        <input
          id="design-needed-by"
          name="neededBy"
          className={`mt-2 ${inputCls} max-w-xs`}
          type="date"
          value={neededBy}
          onChange={(e) => setNeededBy(e.target.value)}
          min={new Date().toISOString().split("T")[0]}
        />
        {(() => {
          if (!neededBy) return null;
          const days = (new Date(neededBy).getTime() - formOpenedAt) / (1000 * 60 * 60 * 24);
          if (days >= 21) return <p className="mt-2 text-sm text-muted">✓ Your date is outside our standard 3-week production window. Shipping time is additional.</p>;
          if (days < 0) return <p className="mt-2 text-sm text-brand">That date is in the past - please pick a future date.</p>;
          if (days >= 14) return (
            <p className="mt-2 text-sm bg-brand/10 border border-brand/40 text-foreground p-3">
              🚨 That date is inside our standard 3-week window. A <strong>2-week rush</strong> costs <strong>$100 for 1–49 pieces or $150 for 50+ pieces</strong> and must be confirmed before production.
            </p>
          );
          return (
            <p className="mt-2 text-sm bg-brand/10 border border-brand/40 text-foreground p-3">
              🚨 That deadline is inside our 2-week rush window. It requires a <strong>manual priority review and custom quote</strong>. We&apos;ll confirm availability and pricing before anyone promises the date.
            </p>
          );
        })()}
        {neededBy && (
          <p className="mt-2 text-sm font-semibold text-foreground">
            ⏱ This is a requested in-hand date, not a guarantee. The production clock begins only after final design approval, final roster submission, and deposit payment. Shipping time is additional.
          </p>
        )}
      </div>

      {/* Inspiration uploads */}
      <div>
        <label className="display text-sm text-foreground">Inspiration images (optional)</label>
        <p className="text-sm text-muted mt-1">Upload anything that inspires the look - other jerseys, logos, color palettes. JPG/PNG/WEBP/PDF up to 15MB each.</p>
        <DropZone onFiles={handleFiles} disabled={uploading} className="mt-3">
          <label className="block cursor-pointer border-2 border-dashed border-line hover:border-brand/50 transition-colors p-6 text-center bg-steel">
            <input
              id="design-inspiration-files"
              name="inspirationFiles"
              type="file"
              accept="image/*,application/pdf"
              multiple
              className="hidden"
              onChange={(e) => handleFiles(e.target.files)}
            />
            <span className="display text-foreground">{uploading ? "Uploading..." : "Click or drop files here"}</span>
            <p className="text-sm text-muted mt-1">{uploading ? "Hang tight..." : "You can add multiple"}</p>
          </label>
        </DropZone>
        {images.length > 0 && (
          <div className="mt-3 grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-2">
            {images.map((img, i) => (
              <div key={img.url} className="relative aspect-square bg-steel border border-line group overflow-hidden">
                {/\.(png|jpe?g|webp|gif)$/i.test(img.url) ? (
                  <Image src={img.url} alt="Inspiration" fill sizes="20vw" className="object-cover" unoptimized />
                ) : (
                  <div className="absolute inset-0 grid place-items-center text-xs text-muted p-2 text-center break-all">
                    {img.pathname.split("/").pop()}
                  </div>
                )}
                <button
                  onClick={() => removeImage(i)}
                  className="absolute top-1 right-1 grid place-items-center h-6 w-6 bg-ink/80 text-foreground hover:bg-brand hover:text-on-brand text-xs"
                  aria-label="Remove image"
                  type="button"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      </fieldset>

      {status === "error" && <p className="text-sm text-brand">{message}</p>}
      {message && status !== "error" && <p className="text-sm text-brand">{message}</p>}

      <DeliveryTimingAcknowledgment
        id="design-delivery-timing-ack"
        checked={ackDelays}
        onChange={setAckDelays}
      />

      <button
        type="submit"
        disabled={!canSubmit || status === "sending"}
        className="min-h-12 w-full clip-slant bg-brand hover:bg-brand-dark text-on-brand display text-lg py-3.5 transition-colors disabled:opacity-60"
      >
        {status === "sending" ? "Submitting..." : "Submit Design Request"}
      </button>
      <p className="text-xs text-muted text-center">
        No design fee &mdash; the design is on us. Our in-house designer starts as
        soon as you submit, free to see, no commitment.
      </p>
    </form>
  );
}
