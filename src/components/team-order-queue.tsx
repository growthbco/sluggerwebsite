"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { QueueControls, useQueuePanels } from "./queue-controls";
import type { LiveTracking } from "@/lib/shippo";
import type { OrderQueueData } from "@/app/admin/team-orders/data";
import { teamInvoiceDestination } from "@/lib/team-invoice-destination";
import { DesignerPriorityBadge, DesignerSchedulePanel, designerRank } from "./designer-schedule-panel";
import { AdminAddonDetails } from "./admin-addon-details";
import { AdminArchiveButton } from "./admin-archive-button";
import { AdminCustomPrice } from "./admin-custom-price";
import { AdminDesignerNote } from "./admin-designer-note";
import { AdminFinalMockup } from "./admin-final-mockup";
import { AdminIcon } from "./admin-icons";
import { AdminInvoiceButton } from "./admin-invoice-button";
import { AdminJerseyStyle } from "./admin-jersey-style";
import { AdminLinkDesign } from "./admin-link-design";
import { AdminLocalToggle } from "./admin-local-toggle";
import { AdminQuickText } from "./admin-quick-text";
import { AdminRecordPayment } from "./admin-record-payment";
import { AdminTaxToggle } from "./admin-tax-toggle";
import { AdminTeamOrderStatus } from "./admin-team-order-status";
import { OrderShippingPanel } from "./order-shipping-panel";
import "./team-order-queue.css";

type Row = OrderQueueData["rows"][number];
type Props = OrderQueueData & { initialStatus?: string; review?: string; sort?: string };
type DetailProps = { row: Row; designs: OrderQueueData["linkableDesigns"] };
const tabs = ["Overview", "Shipping", "Messages", "History"] as const;
type Tab = typeof tabs[number];
const perPage = 7;
const stages: Record<string, string> = {
  draft: "Draft", collecting: "Collecting roster", submitted: "Needs invoice", quoted: "Awaiting payment",
  in_production: "In production", paid: "Paid", shipped: "Shipped", cancelled: "Cancelled",
};
const filters = [
  ["All", () => true],
  ["Needs action", (r: Row) => r.needsAction],
  ["Production", (r: Row) => r.o.status === "in_production" && !r.fulfilled],
  ["Ready", (r: Row) => r.ready],
  ["Shipped", (r: Row) => r.fulfilled && (!r.o.localPickup || !!r.o.deliveredAt)],
  ["Review pricing", (r: Row) => !!r.pricingIssue],
] as const;
const money = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
const date = (d: Date | string | null | undefined, utc = false) => d
  ? new Date(d).toLocaleDateString("en-US", { timeZone: utc ? "UTC" : "America/New_York", month: "short", day: "numeric" })
  : "—";
const state = (o: Row["o"]) => o.localPickup ? "Pickup" : o.shippingAddress?.state;
const qty = (n?: number) => n == null ? "Qty unavailable" : !n ? "Qty pending" : `${n} ${n === 1 ? "piece" : "pieces"}`;
const updated = (r: Row) => new Date(r.o.updatedAt).getTime();
const time = (d?: Date | null) => d ? new Date(d).getTime() : Number.MAX_SAFE_INTEGER;
const rank = (r: Row) => r.fulfilled ? 2 : r.o.status === "paid" ? 1 : 0;

function compare(a: Row, b: Row, sort: string) {
  switch (sort) {
    case "designer": return designerRank(a.schedule) - designerRank(b.schedule) || updated(b) - updated(a);
    case "priority": return Number(b.needsAction) - Number(a.needsAction) || updated(b) - updated(a);
    case "name": return a.o.teamName.localeCompare(b.o.teamName, "en-US");
    case "qty": return (b.pieces ?? -1) - (a.pieces ?? -1);
    case "date": return time(a.timeline.requestedInHandAt) - time(b.timeline.requestedInHandAt);
    case "target": return rank(a) - rank(b) || time(a.timeline.selectedTargetAt) - time(b.timeline.selectedTargetAt);
    case "deposit": return new Date(b.o.depositPaidAt ?? 0).getTime() - new Date(a.o.depositPaidAt ?? 0).getTime();
    default: return updated(b) - updated(a);
  }
}

function Stage({ row: { o, ready, fulfilled, needsAction } }: { row: Row }) {
  const stage = o.localPickup && o.deliveredAt ? "Picked up" : ready ? (o.localPickup ? "Ready for pickup" : "Ready to ship")
    : fulfilled ? "Shipped" : stages[o.status] ?? o.status.replaceAll("_", " ");
  return <span className="sq-stage" data-action={needsAction}>{stage}</span>;
}

function OrderStatus({ row }: { row: Row }) {
  const { o, timeline, paid, pricingIssue } = row;
  const due = timeline.requestedInHandAt;
  const detail = pricingIssue || (row.needsRequote ? "Requote" : !paid && row.lastEmail?.accepted === false ? "Check email"
    : row.inHouse ? "In-house items" : due ? `In hand ${date(due, true)}` : `Updated ${date(o.updatedAt)}`);
  return <span className="min-w-0">
    <Stage row={row} />
    <span className="oq-meta" data-warning={!!pricingIssue || row.needsRequote || detail === "Check email"}>{detail}</span>
  </span>;
}

function OrderBalance({ row }: { row: Row }) {
  const { o, balanceDue, paid } = row;
  return <span className="oq-balance" title="Remaining merchandise amount before sales tax, delivery and credits">
    <strong>{paid ? "Paid" : balanceDue ? money(balanceDue) : "—"}</strong>
    <span className="oq-meta">{paid ? (row.estimate ? money(row.estimate) : "In full") : balanceDue == null
      ? "No quote" : !balanceDue ? "Check payment" : !o.quotedTotalCents ? "Estimated" : o.depositPaidAt ? "Balance" : "Unpaid"}</span>
  </span>;
}

function OrderRow({ row, selected, onSelect }: { row: Row; selected: boolean; onSelect: () => void }) {
  const { o, finalMockups, pieces } = row;
  return (
    <button type="button" className="oq-grid oq-row crm-list-row" data-order={o.id} data-status={o.status}
      aria-pressed={selected} onClick={onSelect} title={`${o.reference} · ${o.contactEmail} · ${qty(pieces)}`}>
      <span className="oq-name">
        <span className="oq-thumb">{finalMockups.length
          ? <Image unoptimized src={finalMockups[0]} alt="" width={44} height={44} />
          : <AdminIcon name="box" className="size-5" />}</span>
        <span className="min-w-0">
          <strong>{o.teamName}</strong>
          {row.schedule?.priority !== "standard" && <DesignerPriorityBadge schedule={row.schedule} />}
          <span className="oq-meta">{[o.contactName, state(o)].filter(Boolean).join(" · ")}</span>
        </span>
      </span>
      <span className="oq-qty" title={qty(pieces)}>{pieces || "—"}</span>
      <OrderStatus row={row} />
      <OrderBalance row={row} />
      <span className="oq-arrow" aria-hidden="true">›</span>
    </button>
  );
}

export function TeamOrderQueue({ rows, linkableDesigns, initialStatus, review, sort: initialSort }: Props) {
  const [filter, setFilter] = useState(review === "pricing" ? 5 : 0);
  const [status, setStatus] = useState(initialStatus ?? "");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState(initialSort || "priority");
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState("");
  const { counts, results, stageCounts } = useMemo(() => {
    const term = search.trim().toLowerCase();
    const stageCounts: Record<string, number> = {};
    const found = rows.filter(({ o, timeline }) => {
      stageCounts[o.status] = (stageCounts[o.status] || 0) + 1;
      return !term || [o.teamName, o.reference, o.contactName, o.contactEmail, o.contactPhone, o.source,
        timeline.tierLabel, timeline.riskLabel, o.trackingNumber, o.inboundTrackingNumber, o.shippingAddress?.city, state(o)]
        .join(" ").toLowerCase().includes(term);
    });
    const counts = filters.map(([, match]) => found.filter(match).length);
    const results = found.filter(r => filters[filter][1](r) && (!status || r.o.status === status))
      .sort((a, b) => compare(a, b, sort));
    return { counts, results, stageCounts };
  }, [rows, search, status, filter, sort]);

  // Keep the same order in view when an action changes its sorting position.
  const index = results.findIndex(r => r.o.id === selection);
  const currentPage = index >= 0 ? Math.floor(index / perPage) : Math.max(0, Math.min(page, Math.ceil(results.length / perPage) - 1));
  const start = currentPage * perPage;
  const visible = results.slice(start, start + perPage);
  const current = results[index] ?? visible[0];

  function reset(to = 0) {
    setPage(to);
    setSelection("");
  }
  const { list, panel, select, back } = useQueuePanels(setSelection, reset, currentPage);

  function filterButton(i: number) {
    return <button key={i} type="button" aria-pressed={filter === i && (!status || i === 5)}
      onClick={() => { setFilter(i === filter ? 0 : i); setStatus(""); reset(); }}>
      {filters[i][0]} <span>{counts[i]}</span>
    </button>;
  }
  return (
    <div id="team-orders" className="oq">
      <div className="sq-bar">
        <h1 className="sq-title grow">Team orders</h1>
        <label className="oq-search">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" />
          </svg>
          <input type="search" aria-label="Search team orders" value={search}
            onChange={event => { setSearch(event.target.value); reset(); }} placeholder="Team, name or ID" />
        </label>
        <Link className="sq-primary" href="/admin/team-order/new" title="Enter manual order"><span aria-hidden="true">+</span> New order</Link>
      </div>
      <div className="sq-split" data-picked={index >= 0} data-results={results.length} data-visible={visible.length}>
        <section className="sq-panel oq-list" ref={list} aria-label="Team orders">
          <QueueControls label="Filter team orders" filtersClass="oq-filters" toolsClass="oq-tools"
            active={filter === 5 || !!status || sort !== "priority"}
            filters={filters.slice(0, 5).map((_, i) => filterButton(i))}>
            <select aria-label="Filter by stage" value={status} onChange={e => { setStatus(e.target.value); setFilter(0); reset(); }}>
              <option value="">All stages</option>
              {Array.from(new Set([...Object.keys(stages), ...Object.keys(stageCounts)])).map(key =>
                <option key={key} value={key}>{stages[key] || key} ({stageCounts[key] ?? 0})</option>)}
            </select>
            {(counts[5] > 0 || filter === 5) && filterButton(5)}
            <Link href="/admin/pipeline">Pipeline board ↗</Link>
            <select value={sort} aria-label="Sort queue" onChange={e => { setSort(e.target.value); reset(); }}>
              <option value="priority">Action first</option>
              <option value="designer">Designer priority</option>
              <option value="recent">Recent</option>
              <option value="target">Production target</option>
              <option value="deposit">Deposit made</option>
              <option value="date">In-hand date</option>
              <option value="qty">Quantity</option>
              <option value="name">Team name</option>
            </select>
          </QueueControls>
          {results.length === 1 && (filter !== 0 || status || search) && (
            <button type="button" className="sq-clear" onClick={() => { reset(); setSearch(""); setStatus(""); setFilter(0); }}>Clear filters</button>
          )}
          <div className="oq-grid oq-head" aria-hidden="true"><span>Team / contact</span><span>Qty</span><span>Stage</span><span className="text-right">Balance</span><span /></div>
          {visible.map(row => <OrderRow key={row.o.id} row={row} selected={current?.o.id === row.o.id} onSelect={() => select(row.o.id)} />)}
          {!visible.length && <div className="p-8 text-center text-muted">No matching orders.
            <button type="button" className="ml-2 text-brand" onClick={() => { reset(); setSearch(""); setStatus(""); setFilter(0); }}>Show all orders</button>
          </div>}
          <footer className="oq-footer">
            <span aria-live="polite">{results.length > 0 && `${start + 1}–${start + visible.length} of `}{results.length} orders</span>
            <button type="button" className="sq-button" disabled={currentPage === 0} aria-label="Previous page" onClick={() => reset(currentPage - 1)}>‹</button>
            <button type="button" className="sq-button" disabled={start + perPage >= results.length} aria-label="Next page" onClick={() => reset(currentPage + 1)}>›</button>
          </footer>
        </section>
        {current && <aside className="sq-panel oq-detail" ref={panel} tabIndex={-1} aria-label="Selected team order"
          onClickCapture={() => { if (index < 0) setSelection(current.o.id); }}>
          <button type="button" className="oq-back" onClick={back}>← Back to orders</button>
          <OrderDetail key={current.o.id} row={current} designs={linkableDesigns} />
        </aside>}
      </div>
    </div>
  );
}

// Look up the active shipment only. A late scan for an older selection or
// a corrected tracking number must never appear against the new shipment.
function useInboundScan({ id, inboundCarrier, inboundTrackingNumber }: Row["o"]) {
  const [result, setResult] = useState<{ carrier: string | null; number: string; scan: LiveTracking | null }>();
  useEffect(() => {
    if (!inboundTrackingNumber) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/admin/team-order/inbound-status?id=${encodeURIComponent(id)}`,
          { signal: controller.signal });
        if (!response.ok) return;
        const data = await response.json();
        if (!controller.signal.aborted) setResult(data);
      } catch {
        // The carrier link and all shipping operations remain available.
      }
    }, 150);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [id, inboundCarrier, inboundTrackingNumber]);
  return result && result.number === inboundTrackingNumber && result.carrier === inboundCarrier
    ? result.scan ?? undefined : undefined;
}

function OrderDetail({ row, designs }: DetailProps) {
  const { o, paid, stage, fulfilled, finalMockups, weights, shippingEstimate, permission, textIssue } = row;
  const inbound = useInboundScan(o);
  const [tab, setTab] = useState<Tab>(row.ready || (fulfilled && paid) ? "Shipping" : "Overview");
  const href = `/admin/team-order/${o.id}`;
  return <>
    <header className="oq-hero">
      <div className="min-w-0">
        <Link className="oq-reference" href={href}>{o.reference} ↗</Link>
        <h2><Link href={href}>{o.teamName}</Link></h2>
        <p>{[o.contactName, state(o), qty(row.pieces)].filter(Boolean).join(" · ")}</p>
      </div>
      {finalMockups.length > 0 && <AdminFinalMockup teamName={o.teamName} images={finalMockups} />}
      <dl className="oq-summary">
        <div><dt>In hand</dt><dd>{date(row.timeline.requestedInHandAt, true)}</dd></div>
        <div><dt>{o.quotedTotalCents ? "Quote" : "Estimate"}</dt><dd>{row.estimate ? money(row.estimate) : "—"}</dd></div>
        <div><dt>Payment</dt><dd><OrderBalance row={row} /></dd></div>
      </dl>
    </header>
    <nav className="oq-tabs" aria-label="Order views">
      {tabs.map(t => <button type="button" key={t} onClick={() => setTab(t)} aria-pressed={tab === t}>{t}</button>)}
    </nav>
    <div className="sq-context px-4 pt-3">
      <div className="oq-facts sq-single-only">
        {tab === "Shipping" ? (
          <div className="min-w-0">
            <span className="oq-meta">Requested in hand</span>
            <strong>{date(row.timeline.requestedInHandAt, true)}</strong>
            {(row.pricingIssue || row.needsRequote) && <span className="oq-meta" data-warning="true">{row.pricingIssue || "Requote"}</span>}
          </div>
        ) : <OrderStatus row={row} />}
        {tab === "Shipping" && paid ? (
          <div className="oq-balance">
            <span className="oq-meta">Merchandise{row.estimate && !o.quotedTotalCents ? " · est." : ""}</span>
            <strong>{row.estimate ? money(row.estimate) : "—"}</strong>
          </div>
        ) : <OrderBalance row={row} />}
      </div>
      <DesignerSchedulePanel teamOrderId={o.id} schedule={row.schedule} readOnly={false} />
    </div>
    <div className="oq-body sq-work">
      {tab === "Overview" && <Overview row={row} inbound={inbound} shipping={() => setTab("Shipping")} />}
      {tab === "Shipping" && <OrderShippingPanel order={o} paid={paid} fulfilled={fulfilled}
        inProduction={stage === "in_production"} canManage canServe weights={weights} inbound={inbound}
        shippingEstimate={shippingEstimate} pickupTextIssue={textIssue ?? (!permission ? "Use Reply to customer for a direct reply." : undefined)} />}
      {tab === "Messages" && <Messages row={row} />}
      {tab === "History" && <History row={row} />}
    </div>
    <div className="sq-resources">
      <div className="oq-links">
        <Link href={href}>Full order ↗</Link>
        {o.designRequestId && <Link href={`/admin/design-requests/${o.designRequestId}`}>Open design ↗</Link>}
        {(o.hasInvoice || o.balanceInvoiceUrl || row.estimate) && <a href={`/api/admin/team-order/invoice-view?id=${o.id}`}
          target="_blank" rel="noopener noreferrer">{paid ? "View receipt" : "View invoice"} ↗</a>}
      </div>
      <details className="oq-more">
        <summary>More actions</summary>
        <div className="oq-actions">
          <a className="sq-button" href={`/api/admin/team-order/packing-view?id=${o.id}`} target="_blank" rel="noopener noreferrer">Print order sheet</a>
          <AdminDesignerNote teamOrderId={o.id} current={o.designerNote} />
          {!o.designRequestId && <AdminLinkDesign teamOrderId={o.id} designs={designs} />}
          {!paid && !fulfilled && <AdminRecordPayment teamOrderId={o.id} teamName={o.teamName}
            depositPaid={Boolean(o.depositPaidAt)} suggestedDepositCents={row.estimate ? row.deposit : null}
            suggestedFullCents={row.estimate} rushShipping={o.rushShipping} />}
          {!o.hasInvoice && !o.depositPaidAt && !paid && !fulfilled && <>
            <AdminJerseyStyle teamOrderId={o.id} current={o.jerseyStyle} />
            <AdminCustomPrice teamOrderId={o.id} currentCents={o.customJerseyCents} />
            <AdminLocalToggle teamOrderId={o.id} local={o.localPricing} />
            <AdminTaxToggle teamOrderId={o.id} exempt={o.taxExempt} />
          </>}
          <AdminArchiveButton kind="team_order" id={o.id} archived={false} />
        </div>
      </details>
    </div>
  </>;
}

function InvoiceActions({ row }: { row: Row }) {
  const { o, paid, fulfilled, estimate, deposit, printReview, balanceDue, textIssue } = row;
  if (paid || fulfilled) return null;
  if (o.depositPaidAt) {
    if (!balanceDue) return <p className="text-amber-400">Payment needs confirmation</p>;
    return <AdminInvoiceButton teamOrderId={o.id} teamName={o.teamName} dueCents={balanceDue} stage="balance"
      prepareForText={!o.balanceInvoiceUrl && !textIssue && !o.localPickup && !o.rushShipping && !o.trackingNumber}
      resend={Boolean(o.balanceInvoiceUrl)} localPickup={o.localPickup} rushShipping={o.rushShipping} />;
  }
  if (!estimate) return <Link className="sq-primary" href={`/admin/team-order/${o.id}`}>Review roster</Link>;
  return <AdminInvoiceButton teamOrderId={o.id} teamName={o.teamName}
    dueCents={o.rushShipping ? estimate : deposit} stage="deposit" resend={o.hasInvoice}
    warnPrintFile={printReview} rushShipping={o.rushShipping} />;
}

function TextActions({ row }: { row: Row }) {
  const { o, reply, textIssue } = row;
  if (textIssue) return <span className="text-xs text-muted">{textIssue}</span>;
  const includeLink = !row.paid && !row.fulfilled && o.depositPaidAt && row.balanceDue &&
    !o.localPickup && !o.rushShipping && !o.trackingNumber;
  return <AdminQuickText teamOrderId={o.id} teamName={o.teamName} reference={o.reference} contactName={o.contactName}
    phoneLast4={o.contactPhone?.replace(/\D/g, "").slice(-4) || null} reply={reply}
    finalPaymentUrl={includeLink ? o.balanceInvoiceUrl : null} />;
}

function Overview({ row, shipping, inbound }: { row: Row; inbound?: LiveTracking; shipping: () => void }) {
  const { o, stage, paid, fulfilled, timeline, pricingIssue, needsRequote, printReview, lastEmail } = row;
  const destination = teamInvoiceDestination(o);
  const address = o.localPickup ? destination.address : destination.address.split("\n").slice(1).join(", ");
  const href = `/admin/team-order/${o.id}`;
  const atRisk = !fulfilled && !["no_date","on_track","waiting"].includes(timeline.risk);
  return <div className="oq-stack">
    <div className="oq-between">
      <Stage row={row} />
      {stage && <AdminTeamOrderStatus key={stage} id={o.id} team={o.teamName} reference={o.reference} status={stage} />}
      <span title={timeline.riskDetail} className={atRisk ? "text-amber-400" : "text-muted"}>
        In hand <b>{date(timeline.requestedInHandAt, true)}</b>
      </span>
    </div>
    {timeline.promisedInHandAt && <p className="text-sky-300">Promised {date(timeline.promisedInHandAt, true)}</p>}
    {atRisk && <p className="oq-note" title={timeline.riskDetail}>{timeline.riskLabel} · {timeline.riskDetail}</p>}
    {(pricingIssue || needsRequote) && <Link className="oq-note" href={`${href}#profit`}>
      {pricingIssue || "Check pricing"}{needsRequote && ` · Roster now ${money(row.rosterEstimate!)}. Review quote`} ↗
    </Link>}
    {printReview && !fulfilled && <Link className="oq-note" href={o.designRequestId ? `/admin/design-requests/${o.designRequestId}` : href}>
      Check personalized print file before production ↗</Link>}
    {row.inHouse && <p className="oq-note">In-house · {row.inHouse}</p>}
    {row.addons && <AdminAddonDetails addons={row.addons} teamName={o.teamName} />}
    {!paid && lastEmail && <p className={lastEmail.accepted ? "text-muted" : "oq-note"}>
      {lastEmail.stage === "balance" ? "Final" : lastEmail.stage === "full" ? "Full" : "Deposit"} invoice email {lastEmail.accepted ? "accepted" : "unconfirmed"} · {date(lastEmail.at)}
    </p>}
    {!paid && !lastEmail && o.depositPaidAt && o.balanceInvoiceUrl && (
      <p className="text-muted">Final link saved. Email delivery hasn’t been verified.</p>
    )}
    {fulfilled && !paid && <p className="oq-note">Check payment. This order was fulfilled without a recorded final payment.</p>}
    <div className="oq-actions oq-next">
      {paid || fulfilled ? <button className="sq-primary" onClick={shipping} type="button">
        <AdminIcon name="truck" className="size-4" />{o.localPickup ? "Pickup details" : "Shipping & labels"}
      </button> : <InvoiceActions row={row} />}
      <TextActions row={row} />
    </div>
    <button type="button" className="oq-destination" onClick={shipping}>
      <AdminIcon name="truck" className="size-5 shrink-0" />
      <span><b>{o.localPickup ? "Pickup" : destination.location === "outside" ? "Ship to · out of state" : "Ship to"}</b>
        <span>{address || "Address needed"}</span>
        {o.inboundTrackingNumber && <span>Inbound · {[o.inboundCarrier, inbound?.status ?? o.inboundTrackingNumber, inbound?.location].filter(Boolean).join(" · ")}</span>}
      </span><span className="oq-arrow" aria-hidden="true">›</span>
    </button>
    <Totals row={row} />
    <div className="oq-between text-muted">
      <span title={timeline.riskDetail}>{timeline.tierLabel} · Target {date(timeline.selectedTargetAt)}</span>
      <span>Updated {date(o.updatedAt)}</span>
    </div>
    {row.finalMockups.length > 1 && <div className="oq-actions">
      {row.finalMockups.map((src, i) => <a key={src} className="text-brand" href={src} target="_blank" rel="noopener noreferrer">Final {i + 1} ↗</a>)}
    </div>}
  </div>;
}

function Totals({ row }: { row: Row }) {
  const { o, estimate, paid, deposit, balanceDue, shippingEstimate, lastEmail } = row;
  const shipping = o.localPickup ? "Pickup" : o.rushShipping ? "Included" : o.shippingChargedCents != null
    ? money(o.shippingChargedCents) : shippingEstimate != null ? `~${money(shippingEstimate)} est.` : "Pending";
  const amounts = lastEmail?.amounts;
  const hasTax = !paid && amounts && Number.isFinite(amounts.tax);
  return <>
    <dl className="oq-money">
      <div><dt>Merchandise{estimate && !o.quotedTotalCents ? " · est." : ""}</dt><dd>{estimate ? money(estimate) : "Pending roster"}</dd></div>
      {o.depositPaidAt && !paid && <div><dt>Deposit paid</dt><dd>−{money(deposit)}</dd></div>}
      <div><dt>Shipping</dt><dd>{shipping}</dd></div>
      <div><dt>{hasTax ? `${lastEmail.stage === "balance" ? "Final" : lastEmail.stage === "full" ? "Full" : "Deposit"} invoice tax` : "Sales tax"}</dt>
        <dd>{hasTax ? money(amounts.tax) : o.taxExempt ? "Exempt" : paid ? "See receipt" : "See invoice"}</dd></div>
      {hasTax && amounts.credit > 0 && <div><dt>Invoice credit</dt><dd>−{money(amounts.credit)}</dd></div>}
      <div><dt>{paid ? "Paid in full" : "Merchandise balance"}</dt><dd>{balanceDue != null ? money(balanceDue) : "—"}</dd></div>
    </dl>
    {o.paymentNote && <p className="text-green-400">{o.paymentNote}</p>}
    {(o.customJerseyCents || o.localPricing || o.taxExempt || o.shippingProtectionCents > 0) ? <p className="text-brand">
      {[o.customJerseyCents ? `${money(o.customJerseyCents)} per jersey` : o.localPricing && "Ocala pricing", o.taxExempt && "Tax-exempt",
        o.shippingProtectionCents > 0 && `Protected · ${money(o.shippingProtectionCoveredCents)} of ${money(o.shippingProtectionValueCents)} assigned`].filter(Boolean).join(" · ")}
    </p> : null}
  </>;
}


function Messages({ row }: { row: Row }) {
  const { o, latestInbound } = row;
  return <div className="oq-stack">
    <div>
      <strong>{o.contactName}</strong>
      <p className="text-muted">{o.contactEmail}</p>
      {o.contactPhone && <a href={`tel:${o.contactPhone}`}>{o.contactPhone}</a>}
    </div>
    {latestInbound && <blockquote className="oq-inbound">
      <p className="text-muted mb-1">Latest incoming text · {date(latestInbound.date)}</p>
      <p className="whitespace-pre-wrap">{latestInbound.body}</p>
    </blockquote>}
    <div className="oq-actions oq-next">
      <TextActions row={row} />
      <a className="sq-button" href={`mailto:${o.contactEmail}?subject=${encodeURIComponent(o.teamName + " · " + o.reference)}`}>Draft email</a>
    </div>
    <div className="oq-actions">
      {o.contactPhone ? <Link className="sq-button" href={`/admin/texts?to=${encodeURIComponent(o.contactPhone)}&name=${encodeURIComponent(o.contactName)}`}>
        View text history</Link> : <span className="text-muted">No phone on file</span>}
      <Link className="sq-button" href={o.designRequestId
        ? `/admin/texts?tab=email&open=${encodeURIComponent(o.designRequestId)}`
        : `/admin/texts?tab=email&email=${encodeURIComponent(o.contactEmail)}`}>View email history</Link>
    </div>
  </div>;
}

function History({ row: { o, invoiceEvents } }: { row: Row }) {
  const events: { label: string; at: Date }[] = [];
  function add(label: string, at: Date | null) { if (at) events.push({ label, at }); }
  add("Order created", o.createdAt);
  add("Roster submitted", o.submittedAt);
  add("Print file verified", o.printFileVerifiedAt);
  if (o.depositPaidAt && (!o.invoicePaidAt || time(o.invoicePaidAt) > time(o.depositPaidAt))) add("Deposit paid", o.depositPaidAt);
  add("Paid in full", o.invoicePaidAt);
  add("Inbound tracking added", o.inboundTrackingAddedAt);
  if (!o.localPickup) add("Shipped", o.shippedAt);
  add(o.localPickup ? "Picked up" : "Delivered", o.deliveredAt);
  for (const e of invoiceEvents) {
    add(`${e.stage === "balance" ? "Final" : e.stage === "deposit" ? "Deposit" : "Full"} invoice email ${e.accepted ? "accepted" : "unconfirmed"}`, e.at);
  }
  return <div className="oq-stack">
    <ol className="oq-history">
      {events.sort((a,b) => time(b.at) - time(a.at)).map(({ label, at }, i) => <li key={i}>
        <strong>{label}</strong>
        <div className="text-muted">{new Date(at).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })} ET</div>
      </li>)}
    </ol>
    <p className="text-muted">Source · {o.source || "Unknown"}</p>
    <Link className="sq-button" href={`/admin/team-order/${o.id}#order-history`}>Full history &amp; email retries ↗</Link>
  </div>;
}
