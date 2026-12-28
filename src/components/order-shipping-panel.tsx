import type { teamOrders } from "@/db/schema";
import type { LiveTracking } from "@/lib/shippo";
import { defaultBoxDimensions } from "@/lib/order-shipping-parcel";
import { teamInvoiceDestination } from "@/lib/team-invoice-destination";
import { inboundTrackingUrlFor } from "@/lib/tracking";
import { AdminCustomerPickupButton } from "./admin-customer-pickup-button";
import { AdminIcon } from "./admin-icons";
import { AdminInboundTracking } from "./admin-inbound-tracking";
import { AdminLabelButton } from "./admin-label-button";
import { AdminPickupButton } from "./admin-pickup-button";
import { AdminPickupReadyText } from "./admin-pickup-ready-text";
import { AdminPickupToggle } from "./admin-pickup-toggle";
import { AdminShipButton } from "./admin-ship-button";
import { TrackingInfo } from "./tracking-info";

type ShippingOrder = Pick<typeof teamOrders.$inferSelect,
  | "id" | "reference" | "teamName" | "contactName" | "contactPhone"
  | "shippingAddress" | "localPickup" | "rushShipping" | "shippingChargedCents"
  | "shippingProtectionCents" | "shippingProtectionValueCents" | "shippingProtectionCoveredCents"
  | "depositPaidAt" | "invoicePaidAt" | "balanceInvoiceUrl" | "shippedAt" | "deliveredAt"
  | "shipCarrier" | "shipTransactionId" | "trackingNumber" | "labelUrl" | "additionalShipments"
  | "inboundCarrier" | "inboundTrackingNumber" | "inboundTrackingAddedAt"
> & { hasManageLink: boolean };

type ShippingProps = {
  order: ShippingOrder;
  paid: boolean;
  fulfilled: boolean;
  inProduction: boolean;
  canManage: boolean;
  canServe: boolean;
  pickupTextIssue?: string;
  weights?: { primaryLb: number; hatLb?: number };
  inbound?: LiveTracking;
  shippingEstimate?: number;
};

const caption = "text-[10px] font-semibold uppercase tracking-widest text-muted";
const card = "space-y-2 rounded-xl border border-line bg-ink/50 p-3";
const row = "flex flex-wrap items-center justify-between gap-2";
const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const date = (value: string | Date) => new Date(value).toLocaleDateString("en-US", {
  timeZone: "America/New_York", month: "short", day: "numeric",
});

function Destination({ order }: { order: ShippingOrder }) {
  const address = order.shippingAddress;
  const { location, complete } = teamInvoiceDestination(order);
  const recipient = address?.name?.trim();
  return (
    <div className={card}>
      <div className={row}>
        <h3 className={caption}>{order.localPickup ? "Customer pickup" : "Ship to"}</h3>
        <span className={`rounded-md px-2 py-1 text-xs font-semibold ${location === "outside"
          ? "bg-blue-500/10 text-blue-400" : "bg-amber-500/10 text-amber-400"}`}>
          {location === "florida" ? "Florida" : location === "outside" ? "Out of state" : "Check state"}
        </span>
      </div>
      {order.localPickup ? (
        <div><strong>{order.contactName}</strong><p className="text-muted">Free local pickup · Ocala, FL</p></div>
      ) : (
        <>
          <address className="not-italic leading-relaxed [overflow-wrap:anywhere]">
            <strong>{recipient || order.contactName}</strong>
            {address?.line1 && <div>{address.line1}</div>}
            {address?.line2 && <div>{address.line2}</div>}
            <div>{[address?.city, address?.state].filter(Boolean).join(", ")} {address?.postalCode} {address?.country}</div>
          </address>
          {!complete && <p className="text-xs text-amber-400">Confirm the full shipping address before buying a label.</p>}
          {recipient && recipient !== order.contactName && (
            <p className="text-xs text-amber-400">Check the recipient. The label uses {order.contactName}.</p>
          )}
        </>
      )}
    </div>
  );
}

function ParcelSummary({ order, weights, shippingEstimate }: Pick<ShippingProps, "order" | "weights" | "shippingEstimate">) {
  const box = weights && defaultBoxDimensions(Math.round(weights.primaryLb * 16));
  return (
    <div className="space-y-2 text-xs">
      {box && weights && !order.trackingNumber && !order.shippedAt && (
        <div className="flex items-center gap-2">
          <AdminIcon name="box" className="size-5 shrink-0 text-muted" />
          <div>
            <p>Estimated box · {weights.primaryLb} lb · {box.length} × {box.width} × {box.height} in</p>
            {weights.hatLb && <p className="mt-1 text-muted">Hats ship separately · {weights.hatLb} lb</p>}
          </div>
        </div>
      )}
      <div className={row}>
        <span className="text-muted">{order.rushShipping ? "Rush shipping" : order.shippingChargedCents != null ? "Shipping on invoice" : "Estimated shipping"}</span>
        <strong className="tabular-nums">
          {order.rushShipping ? "Included" : order.shippingChargedCents != null ? money(order.shippingChargedCents)
            : shippingEstimate != null ? money(shippingEstimate) : "—"}
        </strong>
      </div>
      {order.shippingProtectionCents > 0 && (
        <p className="text-muted">Protection · {money(order.shippingProtectionCoveredCents)} of {money(order.shippingProtectionValueCents)} assigned to labels</p>
      )}
    </div>
  );
}

function Outbound({ order: o, paid, fulfilled, inProduction, canManage, weights, shippingEstimate }: ShippingProps) {
  const extra = o.additionalShipments ?? [];
  const hasUsps = (o.shipTransactionId && (!o.shipCarrier || /usps/i.test(o.shipCarrier)))
    || extra.some((s) => s.transactionId && (!s.carrier || /usps/i.test(s.carrier)));
  const canShip = canManage && !fulfilled && (paid || !!o.depositPaidAt);
  const canLabel = canShip && !inProduction && !o.trackingNumber;
  return (
    <section className="space-y-3">
      <h3 className={caption}>Outbound · To customer</h3>
      <ParcelSummary order={o} weights={weights} shippingEstimate={shippingEstimate} />
      {o.trackingNumber && (
        <div className={card}>
          <div className={row}>
            <strong>Box 1</strong>
            <span className="text-xs text-muted">
              {o.shippedAt ? `Shipped ${date(o.shippedAt)}` : fulfilled ? "Shipped" : o.labelUrl ? "Label ready" : "Tracking saved"}
            </span>
          </div>
          <TrackingInfo panel trackingNumber={o.trackingNumber} carrier={o.shipCarrier} labelUrl={o.labelUrl} />
        </div>
      )}
      {extra.map((s, index) => (
        <div key={`${index}-${s.trackingNumber}`} className={card}>
          <div className={row}>
            <strong>Box {index + 2}{s.service ? ` · ${s.service}` : ""}</strong>
            <span className="text-xs text-muted">{date(s.at)}</span>
          </div>
          {!!s.insuredValueCents && <p className="text-xs text-muted">Protected for {money(s.insuredValueCents)}</p>}
          <TrackingInfo panel trackingNumber={s.trackingNumber} carrier={s.carrier} labelUrl={s.labelUrl} />
        </div>
      ))}
      {!fulfilled && !paid && <p className="text-xs text-brand">Confirm final payment before shipping.</p>}
      {canLabel && (
        <AdminLabelButton
          kind="team_order" id={o.id} who={o.teamName} suggestedLb={weights?.primaryLb}
          customBox className="sq-primary w-full" label="Compare rates & print label"
        />
      )}
      <div className={`flex flex-wrap gap-2 [&>button]:min-h-9 [&>button]:flex-auto [&>button]:text-[13px] ${o.trackingNumber
        ? "[&>button]:bg-brand [&>button]:text-on-brand" : ""}`}>
        {canShip && (
          <AdminShipButton
            key={o.trackingNumber} kind="team_order" id={o.id} who={o.teamName}
            existingTracking={o.trackingNumber}
            label={o.trackingNumber ? "Mark shipped + email" : "Add tracking"}
          />
        )}
        <PackingSlip id={o.id} />
      </div>
      {canShip && (
        <p className="text-xs leading-relaxed text-muted">
          {canLabel && "Printing the first label saves tracking. "}
          {o.trackingNumber ? "Confirm or edit tracking at handoff." : "Use Add tracking for an outside label."}
          {" "}Confirming shipment notifies the customer.
        </p>
      )}
      {canManage && paid && o.trackingNumber && (
        <AdminLabelButton
          kind="team_order" id={o.id} who={o.teamName} additional customBox
          suggestedLb={weights?.hatLb} className="sq-button w-full" label="Buy another label + email"
        />
      )}
      {canManage && hasUsps && (
        <div className="flex flex-wrap gap-2 [&>span]:flex-wrap [&>span]:whitespace-normal [&>button]:min-h-9">
          <AdminPickupButton kind="team_order" id={o.id} />
        </div>
      )}
    </section>
  );
}

function PackingSlip({ id }: { id: string }) {
  return (
    <a className="sq-button grow" href={`/api/admin/team-order/packing-view?id=${id}`} target="_blank" rel="noopener noreferrer">
      <AdminIcon name="receipt" className="size-4" /> Packing slip
    </a>
  );
}

function Pickup({ order: o, paid, fulfilled, inProduction, pickupTextIssue, canManage }: ShippingProps) {
  const ready = !o.deliveredAt && (fulfilled || (paid && !inProduction));
  return (
    <div className="flex flex-wrap items-center gap-2">
      {ready && (
        <AdminPickupReadyText
          teamOrderId={o.id} teamName={o.teamName} reference={o.reference} contactName={o.contactName}
          phoneLast4={o.contactPhone?.replace(/\D/g, "").slice(-4) || null} disabledReason={pickupTextIssue}
        />
      )}
      {canManage && ready && <AdminCustomerPickupButton teamOrderId={o.id} teamName={o.teamName} />}
      <PackingSlip id={o.id} />
      {ready && pickupTextIssue && <p className="w-full text-xs text-muted">{pickupTextIssue}</p>}
    </div>
  );
}

export function OrderShippingPanel(props: ShippingProps) {
  const { order: o, paid, fulfilled, inProduction, canManage, canServe, inbound } = props;
  if (!canServe) return null;
  const stage = o.deliveredAt ? `${o.localPickup ? "Picked up" : "Delivered"} ${date(o.deliveredAt)}`
    : fulfilled ? (o.localPickup ? "Confirm pickup" : "Shipped")
    : inProduction ? "In production"
    : o.localPickup ? "Local pickup"
    : o.trackingNumber ? (o.labelUrl ? "Label ready" : "Tracking saved")
    : paid ? "Ready to ship" : "Awaiting payment";
  return (
    <div key={o.id} className="oq-shipping min-w-0 space-y-4 text-sm text-foreground">
      <div className={row}>
        <span className="rounded-md bg-brand/10 px-2 py-1 text-xs font-semibold text-brand">{stage}</span>
        <span className={`inline-flex items-center gap-1 text-xs font-semibold ${paid ? "text-green-400" : "text-muted"}`}>
          {paid && <AdminIcon name="check" className="size-4" />}
          {paid ? "Paid in full" : o.depositPaidAt ? "Deposit paid" : "Unpaid"}
        </span>
      </div>
      <Destination order={o} />
      <div className="oq-dispatch">
        {o.localPickup ? <Pickup {...props} /> : <Outbound {...props} />}
      </div>
      {canManage && !o.balanceInvoiceUrl && !paid && !fulfilled && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted [&>button]:min-h-9">
          <AdminPickupToggle teamOrderId={o.id} pickup={o.localPickup} />
          <span>{o.localPickup ? "Turn off to ship instead" : "Switch to pickup in Ocala"}</span>
        </div>
      )}
      {(o.inboundTrackingNumber || (!fulfilled && o.hasManageLink)) && (
        <section className="space-y-2 border-t border-line pt-4 text-xs">
          <h3 className={caption}>Inbound · To Slugger</h3>
          {o.inboundTrackingNumber ? (
            <>
              <a
                className="block text-foreground underline decoration-dotted underline-offset-4 [overflow-wrap:anywhere] hover:text-brand"
                href={inboundTrackingUrlFor(o.inboundTrackingNumber, o.inboundCarrier)} target="_blank" rel="noopener noreferrer"
              >
                {o.inboundCarrier} {o.inboundTrackingNumber}
              </a>
              {o.inboundTrackingAddedAt && <p className="text-muted">Added {date(o.inboundTrackingAddedAt)}</p>}
              {inbound && (
                <p className="text-muted" title={inbound.detail}>{[inbound.status, inbound.location, inbound.at && date(inbound.at)].filter(Boolean).join(" · ")}</p>
              )}
            </>
          ) : <p className="text-muted">Awaiting production tracking</p>}
          {!fulfilled && o.hasManageLink && (
            <div className="[&>div]:min-w-0 [&>div>button]:min-h-9 [&>div>button]:font-sans [&>div>button]:normal-case">
              <AdminInboundTracking
                orderKey={o.id} initialCarrier={o.inboundCarrier} initialNumber={o.inboundTrackingNumber}
                canShipDirect={Boolean(o.invoicePaidAt)}
              />
            </div>
          )}
        </section>
      )}
    </div>
  );
}
