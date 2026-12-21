"use client";

import { useEffect, useRef, useState } from "react";

import { STANDARD_INVOICE_TERMS } from "@/lib/invoice-terms";
import { customInvoiceCredit, customInvoiceRows, parseVendorCost, reviewCustomInvoice } from "@/lib/custom-invoice-review";

type Line = { name: string; description: string; quantity: string; price: string; cost: string };
type CustomerHit = { name: string; email: string; phone: string | null; creditCents: number; zip: string | null; cityState: string | null };
type LibraryItem = { id: string; name: string; description: string | null; aliases: string | null; unitPriceCents: number; weightOz: number };

// "Full-Button" -> "full button" (plus a collapsed "fullbutton" check later)
// so hyphens/slashes and spacing never block a match.
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Every query token must appear in the item's name/aliases/description -
 *  spacing-insensitive, so "crewneck", "crew neck", and "1/4 zip" all hit.
 *  Lower score = better: name-start beats name-word beats anywhere. */
function itemMatchScore(item: LibraryItem, query: string): number | null {
  const q = norm(query);
  if (!q) return 0;
  const name = norm(item.name);
  const hay = `${name} ${norm(item.aliases ?? "")} ${norm(item.description ?? "")}`;
  const hayCollapsed = hay.replace(/ /g, "");
  for (const tok of q.split(" ")) {
    if (!hay.includes(tok) && !hayCollapsed.includes(tok)) return null;
  }
  if (name.startsWith(q)) return 0;
  if (name.split(" ").some((w) => w.startsWith(q.split(" ")[0]))) return 1;
  return 2;
}

const emptyLine = (): Line => ({ name: "", description: "", quantity: "1", price: "", cost: "" });
const money = (c: number) => `$${(c / 100).toFixed(2)}`;

/** Free-form invoice builder: items, prices, notes/terms, one send button.
 *  AI buttons draft descriptions and terms into the fields for editing. */
export function AdminCustomInvoiceForm() {
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  // Existing-customer type-ahead: typing a name or email searches everyone
  // who has ever ordered; picking one fills both fields.
  const [hits, setHits] = useState<CustomerHit[]>([]);
  const [hitsOpen, setHitsOpen] = useState(false);
  const [picked, setPicked] = useState<CustomerHit | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Item library: everything ever invoiced, so items are picked, not retyped.
  // The library learns automatically - sending an invoice saves its items.
  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [itemDropdown, setItemDropdown] = useState<number | null>(null);

  useEffect(() => {
    fetch("/api/admin/invoice-items")
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => setLibrary(d.items ?? []))
      .catch(() => {});
  }, []);
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [notes, setNotes] = useState(STANDARD_INVOICE_TERMS);
  const [taxExempt, setTaxExempt] = useState(false);
  // Shipping: quoted live from ZIP + estimated weight; off = pickup/no charge.
  const [shipOn, setShipOn] = useState(false);
  const [shipZip, setShipZip] = useState("");
  const [weightOverride, setWeightOverride] = useState("");
  const [shipQuote, setShipQuote] = useState<{ zip: string; weightOz: number; cents?: number; carrier?: string; error?: string } | null>(null);
  const [busy, setBusy] = useState<"" | "sending" | `ai-${number}` | "ai-terms">("");
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ reference: string; totalCents: number; payUrl: string; emailed: boolean } | null>(null);
  const [copied, setCopied] = useState(false);

  const inputCls =
    "w-full bg-steel border border-line px-3 py-2.5 text-foreground placeholder:text-muted/60 focus:border-brand focus:outline-none";

  function update(i: number, key: keyof Line, value: string) {
    setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, [key]: value } : l)));
  }

  function searchCustomers(q: string) {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    if (q.trim().length < 2) { setHits([]); setHitsOpen(false); return; }
    searchTimer.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/admin/customers/search?q=${encodeURIComponent(q.trim())}`);
        const data = await res.json();
        const results: CustomerHit[] = res.ok ? data.results ?? [] : [];
        setHits(results);
        setHitsOpen(results.length > 0);
      } catch { /* type-ahead only - typing manually still works */ }
    }, 250);
  }

  function pickCustomer(h: CustomerHit) {
    setCustomerName(h.name || customerName);
    setCustomerEmail(h.email);
    setPicked(h);
    setHitsOpen(false);
    // Address on file -> shipping turns on with their ZIP prefilled (uncheck
    // for pickup). No address -> leave shipping off.
    if (h.zip) {
      setShipZip(h.zip);
      setShipOn(true);
    }
  }

  function libraryMatches(i: number): LibraryItem[] {
    const q = lines[i]?.name ?? "";
    return library
      .map((it) => ({ it, score: itemMatchScore(it, q) }))
      .filter((x): x is { it: LibraryItem; score: number } => x.score !== null)
      .sort((a, b) => a.score - b.score)
      .map((x) => x.it)
      .slice(0, 8);
  }

  function pickItem(i: number, it: LibraryItem) {
    setLines((ls) =>
      ls.map((l, idx) =>
        idx === i ? { ...l, name: it.name, description: it.description ?? "", price: (it.unitPriceCents / 100).toFixed(2), cost: "" } : l,
      ),
    );
    setItemDropdown(null);
  }

  // Cost stays in browser state, outside every API payload including AI drafts.
  const invoiceRows = customInvoiceRows(lines.map((l) => ({
    name: l.name,
    description: l.description,
    quantity: Number(l.quantity),
    unitPriceCents: (parseFloat(l.price) || 0) * 100,
  })));
  const parsedLines = invoiceRows.map(({ line }) => line);
  const subtotal = parsedLines.reduce((s, l) => s + l.unitPriceCents * l.quantity, 0);
  const credit = customInvoiceCredit(subtotal, picked?.creditCents ?? 0);
  const review = reviewCustomInvoice(invoiceRows, lines.map((l) => l.cost), credit);
  const tax = taxExempt ? 0 : Math.round((subtotal - credit) * 0.07);
  // Package weight: per-item weights from the library (16 oz for unknowns),
  // overridable by hand.
  const estWeightOz =
    lines.reduce((s, l) => {
      const name = l.name.trim().toLowerCase();
      if (!name) return s;
      const qty = Math.max(1, Math.round(Number(l.quantity) || 1));
      const it = library.find((x) => x.name.toLowerCase() === name);
      return s + (it?.weightOz ?? 16) * qty;
    }, 0) || 16;
  const weightOz = Math.max(1, Math.round(Number(weightOverride) || estWeightOz));
  const zipValid = /^\d{5}$/.test(shipZip.trim());
  const currentQuote = shipOn && shipQuote?.zip === shipZip && shipQuote.weightOz === weightOz ? shipQuote : null;
  const { cents: shipCents, carrier: shipCarrier, error: shipError } = currentQuote ?? {};
  const ship = shipCents ?? 0;
  const total = subtotal - credit + tax + ship;

  // Live shipping quote whenever shipping is on and the inputs settle.
  useEffect(() => {
    if (!shipOn || !zipValid) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/admin/ship-quote", {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ zip: shipZip.trim(), weightOz }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Quote failed");
        setShipQuote({ zip: shipZip, weightOz, cents: data.chargedCents, carrier: data.carrier });
      } catch (e) {
        if (!controller.signal.aborted) setShipQuote({ zip: shipZip, weightOz, error: e instanceof Error ? e.message : "Quote failed" });
      }
    }, 400);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [shipOn, shipZip, weightOz, zipValid]);

  async function aiDraft(kind: "description" | "terms", lineIndex?: number) {
    setBusy(kind === "terms" ? "ai-terms" : `ai-${lineIndex!}`);
    setError("");
    try {
      const res = await fetch("/api/admin/custom-invoice/ai-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          customerName: customerName.trim() || undefined,
          itemName: lineIndex != null ? lines[lineIndex].name.trim() : undefined,
          hint: kind === "terms" ? notes.trim() || undefined : lines[lineIndex!].description.trim() || undefined,
          lines: parsedLines.map((l) => ({ name: l.name, quantity: l.quantity })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "AI draft failed");
      if (kind === "terms") setNotes(data.text);
      else update(lineIndex!, "description", data.text);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function send() {
    setBusy("sending");
    setError("");
    try {
      const res = await fetch("/api/admin/custom-invoice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName,
          customerEmail,
          lines: parsedLines,
          notes: notes.trim() || undefined,
          taxExempt,
          ship: shipOn && zipValid ? { zip: shipZip.trim(), weightOz } : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not create the invoice");
      setDone(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  if (done) {
    return (
      <div className="bg-steel border border-line p-8 text-center">
        <div className="mx-auto h-12 w-12 grid place-items-center clip-slant bg-brand text-on-brand display text-xl">✓</div>
        <h2 className="display text-2xl text-foreground mt-4">Invoice {done.reference} sent</h2>
        <p className="mt-2 text-muted">
          {money(done.totalCents)} · {done.emailed ? `emailed to ${customerEmail}` : "email failed - share the link below directly"}
        </p>
        <div className="mt-5 flex gap-2 max-w-lg mx-auto">
          <input readOnly value={done.payUrl} className="flex-1 bg-ink border border-line px-3 py-2 text-xs text-foreground/80" />
          <button
            type="button"
            onClick={async () => { await navigator.clipboard.writeText(done.payUrl); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
            className="clip-slant bg-brand text-on-brand display text-sm px-4 py-2 hover:bg-brand-dark"
          >
            {copied ? "Copied ✓" : "Copy pay link"}
          </button>
        </div>
        <button
          type="button"
          onClick={() => { setDone(null); setLines([emptyLine()]); setNotes(STANDARD_INVOICE_TERMS); setCustomerName(""); setCustomerEmail(""); setPicked(null); setHits([]); setShipOn(false); setShipZip(""); setWeightOverride(""); setShipQuote(null); }}
          className="mt-6 text-sm text-muted border border-line px-4 py-2 hover:border-brand/50 hover:text-foreground"
        >
          Create another invoice
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="relative">
            <label className="display text-sm text-foreground">Customer name *</label>
            <input
              className={`mt-2 ${inputCls}`}
              value={customerName}
              onChange={(e) => { setCustomerName(e.target.value); setPicked(null); searchCustomers(e.target.value); }}
              onBlur={() => setTimeout(() => setHitsOpen(false), 150)}
              placeholder="Start typing to find an existing customer"
              autoComplete="off"
            />
            {hitsOpen && (
              <ul className="absolute z-20 left-0 right-0 mt-1 bg-ink border border-line shadow-lg max-h-64 overflow-y-auto">
                {hits.map((h) => (
                  <li key={h.email}>
                    <button
                      type="button"
                      onMouseDown={(e) => { e.preventDefault(); pickCustomer(h); }}
                      className="w-full text-left px-3 py-2 hover:bg-steel"
                    >
                      <span className="text-sm text-foreground">{h.name || h.email}</span>
                      <span className="block text-xs text-muted">
                        {h.email}
                        {h.creditCents > 0 ? ` · ${money(h.creditCents)} referral credit` : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <label className="display text-sm text-foreground">Customer email *</label>
            <input
              className={`mt-2 ${inputCls}`}
              type="email"
              value={customerEmail}
              onChange={(e) => { setCustomerEmail(e.target.value); setPicked(null); }}
              placeholder="name@example.com"
            />
          </div>
        </div>
        {picked && (
          <p className="mt-2 text-xs text-green-400">
            ✓ Existing customer on file
            {picked.phone ? ` · ${picked.phone}` : ""}
            {picked.creditCents > 0 ? ` · has ${money(picked.creditCents)} referral credit (auto-applied to this invoice)` : ""}
          </p>
        )}
      </div>

      <div>
        <label className="display text-sm text-foreground">Items *</label>
        <div className="mt-3 space-y-4">
          {lines.map((l, i) => (
            <div key={i} className="bg-steel border border-line p-4 space-y-3">
              <div className="grid grid-cols-[4rem_1fr_1fr_auto] gap-2 sm:grid-cols-[1fr_4rem_6rem_7.5rem_auto] items-end">
                <div className="relative col-span-full sm:col-span-1">
                  <label className="text-xs text-muted">Item name</label>
                  <input
                    className={`mt-1 ${inputCls}`}
                    value={l.name}
                    onChange={(e) => { update(i, "name", e.target.value); setItemDropdown(i); }}
                    onFocus={() => { if (library.length > 0) setItemDropdown(i); }}
                    onBlur={() => setTimeout(() => setItemDropdown((d) => (d === i ? null : d)), 150)}
                    placeholder={library.length > 0 ? "Pick a saved item or type a new one" : "e.g. Custom 3D Hype Chain"}
                    autoComplete="off"
                  />
                  {itemDropdown === i && libraryMatches(i).length > 0 && (
                    <ul className="absolute z-20 left-0 right-0 mt-1 bg-ink border border-line shadow-lg max-h-64 overflow-y-auto">
                      {libraryMatches(i).map((it) => (
                        <li key={it.id}>
                          <button
                            type="button"
                            onMouseDown={(e) => { e.preventDefault(); pickItem(i, it); }}
                            className="w-full text-left px-3 py-2 hover:bg-steel"
                          >
                            <span className="text-sm text-foreground">{it.name}</span>
                            <span className="text-sm text-muted"> · {money(it.unitPriceCents)}</span>
                            {it.description && <span className="block text-xs text-muted truncate">{it.description}</span>}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <label className="text-xs text-muted">Qty</label>
                  <input className={`mt-1 ${inputCls}`} inputMode="numeric" value={l.quantity} onChange={(e) => update(i, "quantity", e.target.value)} />
                </div>
                <div>
                  <label className="text-xs text-muted">Price each ($)</label>
                  <input className={`mt-1 ${inputCls}`} inputMode="decimal" value={l.price} onChange={(e) => update(i, "price", e.target.value)} placeholder="40.00" />
                </div>
                <label className="text-xs text-muted">
                  Cost each ($)
                  <input
                    className={`mt-1 text-base ${inputCls}`}
                    inputMode="decimal"
                    autoComplete="off"
                    value={l.cost}
                    aria-label={`Vendor cost per piece for item ${i + 1}, staff only`}
                    aria-invalid={Boolean(l.cost.trim()) && parseVendorCost(l.cost) == null}
                    onChange={(e) => update(i, "cost", e.target.value)}
                    placeholder="Optional"
                  />
                </label>
                {lines.length > 1 && (
                  <button type="button" onClick={() => setLines((ls) => ls.filter((_, idx) => idx !== i))} className="text-muted hover:text-red-400 text-sm pb-2.5" aria-label="Remove item">
                    ✕
                  </button>
                )}
              </div>
              {l.cost.trim() && parseVendorCost(l.cost) == null && (
                <p className="text-xs text-amber-600 dark:text-amber-300">Use a nonnegative cost with up to two decimal places. This cost is currently unknown.</p>
              )}
              {Number(l.quantity) > 999 && <p className="text-sm text-foreground">Only 999 units fit on one line. Add a separate line for the rest.</p>}
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs text-muted">Description (optional - shown under the item)</label>
                  <button
                    type="button"
                    onClick={() => aiDraft("description", i)}
                    disabled={busy !== "" || !l.name.trim()}
                    className="text-xs display text-brand border border-brand/50 px-2 py-0.5 hover:bg-brand/10 disabled:opacity-50"
                    title="AI writes a short description for this item - edit before sending"
                  >
                    {busy === `ai-${i}` ? "Drafting..." : "✨ AI write it"}
                  </button>
                </div>
                <textarea
                  className={`mt-1 ${inputCls} min-h-20 resize-y`}
                  rows={3}
                  value={l.description}
                  onChange={(e) => update(i, "description", e.target.value)}
                  placeholder="What the customer is getting"
                />
              </div>
            </div>
          ))}
        </div>
        <button type="button" onClick={() => setLines((ls) => [...ls, emptyLine()])} className="mt-3 text-sm display text-muted border border-line px-3 py-1.5 hover:border-brand/50 hover:text-foreground">
          + Add item
        </button>
      </div>

      <div>
        <div className="flex items-center justify-between">
          <label className="display text-sm text-foreground">Terms &amp; conditions <span className="text-xs text-muted">(standard terms pre-filled - edit as needed)</span></label>
          <button
            type="button"
            onClick={() => aiDraft("terms")}
            disabled={busy !== ""}
            className="text-xs display text-brand border border-brand/50 px-2 py-0.5 hover:bg-brand/10 disabled:opacity-50"
            title="AI drafts a standard terms block - edit before sending. Type a hint first to steer it."
          >
            {busy === "ai-terms" ? "Drafting..." : "✨ AI draft terms"}
          </button>
        </div>
        <textarea className={`mt-2 ${inputCls} min-h-28 resize-y`} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Shown at the bottom of the invoice. Type a rough idea and hit AI draft, or write your own." />
      </div>

      <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer">
        <input type="checkbox" checked={taxExempt} onChange={(e) => setTaxExempt(e.target.checked)} className="accent-[#b8a36c]" />
        Tax exempt (skip the 7% FL sales tax)
      </label>

      <div className="bg-steel border border-line p-4">
        <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer">
          <input type="checkbox" checked={shipOn} onChange={(e) => { setShipOn(e.target.checked); setShipQuote(null); }} className="accent-[#b8a36c]" />
          <span className="display">Charge shipping</span>
          <span className="text-xs text-muted">(off = local pickup / no shipping)</span>
        </label>
        {shipOn && (
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <div>
              <label className="text-xs text-muted">Ship-to ZIP</label>
              <input
                className={`mt-1 ${inputCls} w-28 font-mono`}
                inputMode="numeric"
                value={shipZip}
                onChange={(e) => setShipZip(e.target.value)}
                placeholder="34471"
              />
            </div>
            <div>
              <label className="text-xs text-muted">Weight (oz)</label>
              <input
                className={`mt-1 ${inputCls} w-24`}
                inputMode="numeric"
                value={weightOverride}
                onChange={(e) => setWeightOverride(e.target.value)}
                placeholder={String(estWeightOz)}
              />
            </div>
            <div className="pb-2.5 text-sm">
              {!zipValid ? (
                <span className="text-muted">Enter the 5-digit ZIP to quote</span>
              ) : shipError ? (
                <span className="text-red-400">{shipError}</span>
              ) : shipCents == null ? (
                <span className="text-muted">Quoting...</span>
              ) : (
                <span className="text-foreground">
                  {money(shipCents)}{shipCarrier ? <span className="text-muted"> · {shipCarrier}</span> : null}
                </span>
              )}
            </div>
          </div>
        )}
        {shipOn && picked?.zip && shipZip === picked.zip && (
          <p className="mt-2 text-xs text-muted">ZIP from the address on file{picked.cityState ? ` (${picked.cityState})` : ""}. Weight is estimated from the items - override it if the box will weigh more.</p>
        )}
      </div>

      <div className="bg-steel border border-line p-4 text-sm">
        <div className="flex justify-between"><span className="text-muted">Subtotal</span><span className="text-foreground">{money(subtotal)}</span></div>
        {credit > 0 && (
          <div className="flex justify-between mt-1"><span className="text-green-400">Referral credit (auto-applied)</span><span className="text-green-400">-{money(credit)}</span></div>
        )}
        <div className="flex justify-between mt-1"><span className="text-muted">FL sales tax (7%)</span><span className="text-foreground">{taxExempt ? "Exempt" : money(tax)}</span></div>
        {shipOn && (
          <div className="flex justify-between mt-1"><span className="text-muted">Shipping</span><span className="text-foreground">{shipCents != null ? money(shipCents) : "..."}</span></div>
        )}
        <div className="flex justify-between mt-2 pt-2 border-t border-line display text-foreground"><span>Total</span><span>{money(total)}</span></div>
      </div>

      {parsedLines.length > 0 && (
        <section aria-label="Profit review" aria-live="polite" className="border border-line bg-steel p-4 text-sm text-foreground space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold">Profit review</h2>
            <span className="text-xs text-muted">Staff only</span>
          </div>
          <dl className="grid grid-cols-3 gap-2 tabular-nums">
            <div><dt className="text-xs text-muted">Net sales</dt><dd>{money(review.netCents)}</dd></div>
            <div><dt className="text-xs text-muted">Known costs</dt><dd>{review.missing === parsedLines.length ? "—" : money(review.knownCostCents)}</dd></div>
            <div><dt className="text-xs text-muted">Est. margin</dt><dd>
              {review.marginCents == null ? "—" : `${money(review.marginCents)} (${review.marginPct?.toFixed(1)}%)`}
            </dd></div>
          </dl>
          {review.minimumLossCents > 0 && (
            <p className="font-semibold">Estimated loss of {review.missing ? "at least " : ""}{money(review.minimumLossCents)} after any displayed credit.</p>
          )}
          {review.checks.map((check) => check.belowListCents || check.lossCents ? (
            <p key={check.index} className="border-l-2 border-brand pl-3">
              <strong>{check.name}</strong>
              {check.belowListCents > 0 && check.listCents != null && <span className="block">{money(check.belowListCents)} below list across this line. List price is {money(check.listCents)} each.</span>}
              {check.lossCents > 0 && <span className="block">This line loses {money(check.lossCents)} before any credit.</span>}
            </p>
          ) : null)}
          {review.missing > 0 && (
            <p>Missing costs on {review.missing} of {parsedLines.length} lines. Enter each cost to see the margin. Use $0 for a known zero cost.</p>
          )}
          <p className="text-xs text-muted">Cost per piece stays in this window. Margin excludes sales tax and separate shipping charges.{!picked && " Select an existing customer to preview referral credit."}</p>
        </section>
      )}
      {lines.length > 20 && <p className="text-sm text-foreground">Only the first 20 priced items will be included in this invoice.</p>}
      {error && <p className="text-sm text-red-400">{error}</p>}

      <button
        type="button"
        onClick={send}
        disabled={busy !== "" || parsedLines.length === 0 || !customerName.trim() || !customerEmail.trim() || (shipOn && (!zipValid || shipCents == null))}
        className="w-full clip-slant bg-brand hover:bg-brand-dark text-on-brand display text-lg py-3.5 transition-colors disabled:opacity-60"
      >
        {busy === "sending" ? "Creating & sending..." : `Send invoice (${money(total)})`}
      </button>
    </div>
  );
}
