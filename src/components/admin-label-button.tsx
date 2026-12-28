"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { boxSides, defaultBoxDimensions, isBoxDimensions, type BoxDimensions } from "@/lib/order-shipping-parcel";

type Rate = { rateId: string; provider: string; service: string; costCents: number; estimatedDays: number | null; insuranceCostCents: number };
type Protection = { selected: boolean; paidCents: number; valueCents: number; coveredCents: number; remainingCents: number };

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

/** Local YYYY-MM-DD for the ship-date input default. */
function isoToday(): string {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
}

/** Estimated arrival = the chosen ship date + N business days (carriers quote
 *  business days), so the ETA reflects when it actually goes out - not today. */
function arrivalLabel(days: number | null, shipDateIso: string): string {
  if (days == null) return "delivery estimate varies";
  const d = new Date(`${shipDateIso}T12:00:00`);
  let added = 0;
  while (added < days) {
    d.setDate(d.getDate() + 1);
    const dow = d.getDay();
    if (dow !== 0 && dow !== 6) added += 1;
  }
  const date = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  return `Arrives ~${date} (${days} ${days === 1 ? "day" : "days"})`;
}

/** Buy a real USPS/UPS label via Shippo, fully in-modal (no browser prompts):
 *  enter dimensions → pick a rate → confirm. Team orders retain a separate
 *  shipping confirmation for the primary label. */
export function AdminLabelButton({
  kind,
  id,
  who,
  suggestedLb,
  additional = false,
  autoShipOnBuy = false,
  label,
  customBox = false,
  className,
}: {
  kind: "team_order" | "order";
  id: string;
  who: string;
  suggestedLb?: number;
  /** Buy a SECOND parcel on an already-labeled order and email the customer
   *  this tracking immediately (vs the primary label, which waits for
   *  "Mark shipped"). */
  additional?: boolean;
  /** Team-store checkout orders ship as soon as their outbound label is
   * bought, so the API marks fulfilled and sends tracking in the same step. */
  autoShipOnBuy?: boolean;
  label?: string;
  customBox?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [destination, setDestination] = useState<{ name: string; street1: string; street2?: string; city: string; state: string; zip: string } | null>(null);
  const [step, setStep] = useState<"weight" | "rates" | "warning">("weight");
  const [weightLb, setWeightLb] = useState(String(suggestedLb ?? 2));
  const [box, setBox] = useState<Record<keyof BoxDimensions, string> | null>(null);
  const weightOz = Math.round(Number(weightLb) * 16);
  const preset = defaultBoxDimensions(weightOz);
  const dimensions = box
    ? { length: Number(box.length), width: Number(box.width), height: Number(box.height) }
    : preset;
  const boxSummary = customBox ? ` · ${dimensions.length} × ${dimensions.width} × ${dimensions.height} in` : "";
  const [shipDate, setShipDate] = useState(isoToday());
  const [rates, setRates] = useState<Rate[]>([]);
  const [confirming, setConfirming] = useState<Rate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [protection, setProtection] = useState<Protection | null>(null);
  const [insuredValue, setInsuredValue] = useState("");

  async function openModal() {
    setOpen(true);
    setError("");
    try {
      const res = await fetch("/api/admin/label", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "details", kind, id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load order details");
      setDestination(data.to);
      setProtection(data.protection);
      setInsuredValue(data.protection.selected ? (data.protection.remainingCents / 100).toFixed(2) : "");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function reset() {
    if (step === "warning") router.refresh();
    setOpen(false);
    setStep("weight");
    setDestination(null);
    setRates([]);
    setConfirming(null);
    setError("");
    setProtection(null);
    setInsuredValue("");
    setBox(null);
  }

  async function getRates() {
    if (!Number.isFinite(weightOz) || weightOz < 1 || Number(weightLb) > 70) {
      setError("Enter a weight of 1 oz to 70 lb in pounds. Split heavier orders into multiple boxes.");
      return;
    }
    if (customBox && !isBoxDimensions(dimensions)) {
      setError("Enter all three box dimensions in inches (0.1 to 96).");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/label", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "quote",
          kind,
          id,
          weightOz,
          dimensions: customBox ? dimensions : undefined,
          insuredValueCents: Math.max(0, Math.round((parseFloat(insuredValue) || 0) * 100)),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not get rates");
      setRates(data.rates);
      setDestination(data.to);
      setProtection(data.protection);
      setInsuredValue(data.insuredValueCents > 0 ? (data.insuredValueCents / 100).toFixed(2) : "0.00");
      setStep("rates");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function buy(rate: Rate) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/label", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "buy",
          kind,
          id,
          rateId: rate.rateId,
          additional,
          insuredValueCents: Math.max(0, Math.round((parseFloat(insuredValue) || 0) * 100)),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Purchase failed");
      window.open(data.labelUrl, "_blank", "noopener,noreferrer");
      if (data.warning || (data.additional && data.emailed === false)) {
        setConfirming(null);
        setStep("warning");
        setBusy(false);
        setError(data.warning || "The extra label was purchased, but the tracking email failed. Do not buy another label.");
        return;
      }
      reset();
      setBusy(false);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        className={className ?? "text-xs display text-foreground border border-brand/50 px-2.5 py-1 hover:bg-brand/10 whitespace-nowrap"}
      >
        {label ?? "Buy label"}
      </button>

      {open && (
        <div className="fixed inset-0 z-[110] grid h-dvh grid-cols-1 grid-rows-1 place-items-center bg-black/60 p-2 sm:p-4" onClick={() => !busy && reset()}>
          <div
            key={confirming ? "confirm" : step}
            role="dialog"
            aria-modal="true"
            aria-label={`Shipping label for ${who}`}
            className="max-h-full min-w-0 w-full max-w-md overflow-y-auto overscroll-contain rounded-xl bg-ink border border-line text-left whitespace-normal [overflow-wrap:anywhere]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pl-4 pr-1 py-1 border-b border-line sticky top-0 z-10 bg-ink">
              <p className="display text-foreground">🏷 {additional ? "Buy another label" : "Buy label"} - {who}</p>
              <button type="button" aria-label="Close label" onClick={reset} disabled={busy} className="size-11 shrink-0 text-muted hover:text-foreground text-xl leading-none">✕</button>
            </div>

            <div className="p-3 sm:p-4 space-y-3">
              <section className="rounded-lg border border-line p-3 text-sm text-foreground whitespace-normal">
                <strong>Ship to</strong>
                {destination ? <address className="not-italic break-words">
                  {destination.name}<br />{destination.street1}<br />
                  {destination.street2 && <>{destination.street2}<br /></>}
                  {destination.city}, <strong>{destination.state}</strong> {destination.zip}
                </address> : <p>{protection || error ? "No complete shipping address available." : "Loading address…"}</p>}
              </section>
              {/* Step 1: weight */}
              {step === "weight" && (
                <>
                  {protection?.selected ? (
                    <div className="border border-green-500/40 bg-green-500/5 p-3">
                      <p className="display text-sm text-green-400">PACKAGE PROTECTION PURCHASED</p>
                      <p className="mt-1 text-xs text-muted">
                        Customer paid {money(protection.paidCents)} to protect {money(protection.valueCents)} of merchandise.
                        {protection.coveredCents > 0 ? ` ${money(protection.coveredCents)} is already assigned to an earlier label.` : ""}
                      </p>
                      {protection.remainingCents > 0 ? (
                        <label className="mt-3 block">
                          <span className="text-xs text-foreground">Merchandise value inside this box</span>
                          <div className="mt-1 flex items-center border border-line bg-steel focus-within:border-brand">
                            <span className="pl-3 text-muted">$</span>
                            <input
                              value={insuredValue}
                              onChange={(e) => setInsuredValue(e.target.value.replace(/[^0-9.]/g, ""))}
                              inputMode="decimal"
                              className="w-full bg-transparent px-2 py-2 text-foreground focus:outline-none"
                            />
                          </div>
                          <span className="mt-1 block text-[11px] text-muted">
                            Up to {money(protection.remainingCents)} remains. For two boxes, enter only this box&apos;s contents and leave the rest for the next label.
                          </span>
                        </label>
                      ) : (
                        <p className="mt-2 text-xs text-green-400">All purchased coverage is already assigned.</p>
                      )}
                    </div>
                  ) : protection ? (
                    <p className="border border-line px-3 py-2 text-xs text-muted">Customer did not add optional package protection.</p>
                  ) : null}
                  <label className="block">
                    <span className="text-sm text-foreground">Package weight (pounds)</span>
                    <input
                      value={weightLb}
                      disabled={busy}
                      onChange={(e) => setWeightLb(e.target.value.replace(/[^0-9.]/g, ""))}
                      inputMode="decimal"
                      autoFocus={window.matchMedia("(pointer: fine)").matches}
                      className="mt-1 w-full bg-steel border border-line px-3 py-3 text-lg text-foreground focus:border-brand focus:outline-none"
                      placeholder="e.g. 2.5"
                    />
                    <span className="mt-1 block text-xs text-muted">Weigh the actual box. We quote live USPS & UPS rates to the address on file.</span>
                  </label>
                  {customBox && (
                    <fieldset disabled={busy}>
                      <legend className="text-sm text-foreground">Box dimensions (inches)</legend>
                      <div className="mt-1 grid grid-cols-3 gap-2">
                        {boxSides.map((side) => (
                          <label key={side} className="text-xs capitalize text-muted">
                            {side}
                            <input
                              type="number" min="0.1" max="96" step="any" inputMode="decimal"
                              className="mt-1 block w-full min-w-0 border border-line bg-steel px-2 py-2 text-base text-foreground focus:border-brand"
                              value={box?.[side] ?? preset[side]}
                              onChange={(event) => setBox({
                                length: String(preset.length), width: String(preset.width), height: String(preset.height),
                                ...box, [side]: event.target.value,
                              })}
                            />
                          </label>
                        ))}
                      </div>
                      {box && <button type="button" onClick={() => setBox(null)} className="min-h-11 text-sm text-brand underline">Use suggested dimensions</button>}
                    </fieldset>
                  )}
                  <button
                    type="button"
                    onClick={getRates}
                    disabled={busy || !destination}
                    className="w-full clip-slant bg-brand text-on-brand display px-6 py-3 hover:bg-brand-dark disabled:opacity-50"
                  >
                    {busy ? "Getting rates…" : customBox ? "Compare rates" : "Get rates"}
                  </button>
                </>
              )}

              {/* Step 2: rates + inline confirm */}
              {step === "rates" && !confirming && (
                <>
                  <p className="text-xs text-muted">
                    {weightLb} lb{boxSummary}. Choose a service. These are carrier costs.
                  </p>
                  <label className="flex flex-wrap items-center justify-between gap-2 border border-line px-3 py-2">
                    <span className="text-sm text-foreground">Shipping out on</span>
                    <input
                      type="date"
                      value={shipDate}
                      min={isoToday()}
                      onChange={(e) => setShipDate(e.target.value || isoToday())}
                      className="min-h-11 max-w-full bg-steel border border-line px-2 py-1 text-sm text-foreground"
                    />
                  </label>
                  <p className="text-[11px] text-muted -mt-1">Arrival dates below are estimated from this ship date.</p>
                  {rates.map((r) => (
                    <button
                      key={r.rateId}
                      type="button"
                      onClick={() => setConfirming(r)}
                      className="w-full flex items-center justify-between gap-3 border border-line hover:border-brand/60 hover:bg-brand/5 px-4 py-3 text-left"
                    >
                      <span>
                        <span className="display text-sm text-foreground">{r.provider} {r.service}</span>
                        <span className="block text-xs text-muted mt-0.5">{arrivalLabel(r.estimatedDays, shipDate)}</span>
                        {r.insuranceCostCents > 0 && <span className="block text-[11px] text-green-400 mt-0.5">Includes {money(r.insuranceCostCents)} XCover protection</span>}
                      </span>
                      <span className="display text-base text-foreground shrink-0">{money(r.costCents)}</span>
                    </button>
                  ))}
                  <button type="button" onClick={() => setStep("weight")} className="w-full min-h-11 text-sm display text-muted border border-line py-2 hover:border-brand/50">
                    ← {customBox ? "Change package" : "Change weight"}
                  </button>
                </>
              )}

              {/* Step 3: confirm the purchase */}
              {confirming && (
                <>
                  <div className="border border-brand/40 bg-brand/5 p-4">
                    <p className="display text-foreground">{confirming.provider} {confirming.service}</p>
                    {customBox && <p className="mt-1 text-xs text-muted">{weightLb} lb{boxSummary}</p>}
                    <p className="text-xs text-muted mt-0.5">{arrivalLabel(confirming.estimatedDays, shipDate)}</p>
                    <p className="display text-2xl text-foreground mt-2">{money(confirming.costCents)}</p>
                    {confirming.insuranceCostCents > 0 && (
                      <p className="text-xs text-green-400 mt-1">XCover attached for {money(Math.round((parseFloat(insuredValue) || 0) * 100))} of merchandise.</p>
                    )}
                    <p className="text-xs text-muted mt-1">
                      {additional
                        ? "Charges your Shippo account and emails the customer this tracking right away as a second package."
                        : autoShipOnBuy
                          ? "Charges your Shippo account, marks this store order shipped, and immediately sends the customer their tracking."
                          : "Charges your Shippo account and saves the label + tracking. The customer isn’t emailed until you hit “Mark shipped.”"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => buy(confirming)}
                    disabled={busy || !destination}
                    className="w-full clip-slant bg-brand text-on-brand display px-6 py-3 hover:bg-brand-dark disabled:opacity-50"
                  >
                    {busy ? "Buying label…" : `Buy this label - ${money(confirming.costCents)}`}
                  </button>
                  <button type="button" onClick={() => setConfirming(null)} disabled={busy} className="w-full min-h-11 text-sm display text-muted border border-line py-2 hover:border-brand/50">
                    ← Back to rates
                  </button>
                </>
              )}

              {error && <p className="text-sm text-brand">{error}</p>}
              {step === "warning" && <button type="button" onClick={reset} className="w-full bg-brand py-3 text-on-brand">Close and refresh</button>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
