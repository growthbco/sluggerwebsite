import type { Metadata } from "next";
import Link from "next/link";
import { AdminPageHeader } from "@/components/admin-page-header";
import { redirect } from "next/navigation";
import { desc, inArray, isNull, and } from "drizzle-orm";
import { dbEnabled, getDb } from "@/db";
import { teamOrders } from "@/db/schema";
import { getAdminSession, adminEnabled, canAccess, canAccessApi } from "@/lib/admin-auth";
import { AdminSearch } from "@/components/admin-search";
import { AdminArchiveButton } from "@/components/admin-archive-button";
import { inboundTrackingUrlFor } from "@/lib/tracking";
import { QueueShell } from "@/components/queue-shell";
import { TeamOrderQueue } from "@/components/team-order-queue";
import { loadDesignerSchedules } from "@/lib/designer-schedule-store";
import { DesignerDeadlines, DesignerPriorityBadge } from "@/components/designer-schedule-panel";
import { loadTeamOrders } from "./data";

export const metadata: Metadata = { title: "Team Orders", robots: { index: false } };
export const dynamic = "force-dynamic";

const STATUS_TONE: Record<string, string> = {
  pending_payment: "border-amber-500/50 text-amber-400",
  submitted: "border-brand/50 text-brand",
  in_design: "border-brand/50 text-brand",
  proof_sent: "border-sky-500/50 text-sky-400",
  changes_requested: "border-amber-500/50 text-amber-400",
  approved: "border-green-500/50 text-green-400",
  ordered: "border-green-500/50 text-green-400",
  cancelled: "border-line text-muted",
  // team orders
  draft: "border-line text-muted",
  collecting: "border-brand/50 text-brand",
  quoted: "border-amber-500/50 text-amber-400",
  in_production: "border-sky-500/50 text-sky-400",
  paid: "border-green-500/50 text-green-400",
  shipped: "border-green-500/50 text-green-400",
  picked_up: "border-green-500/50 text-green-400",
};

function Badge({ label }: { label: string }) {
  return (
    <span className={`inline-block border px-2 py-0.5 text-xs display ${STATUS_TONE[label] ?? "border-line text-muted"}`}>
      {label.replace(/_/g, " ")}
    </span>
  );
}

function fmtDate(d: Date | string | null | undefined) {
  if (!d) return "-";
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });
}

export default async function AdminTeamOrdersPage({ searchParams }: { searchParams: Promise<{ status?: string; sort?: string; review?: string }> }) {
  if (!adminEnabled()) {
    return <div className="mx-auto max-w-lg px-4 py-24 text-center text-muted">Set ADMIN_PASSWORD to enable the dashboard.</div>;
  }
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (!dbEnabled()) {
    return <div className="mx-auto max-w-lg px-4 py-24 text-center text-muted">Database not configured.</div>;
  }

  if (!canAccess(session.role, "/admin/team-orders")) redirect("/admin");
  const { status: initialStatus, sort, review } = await searchParams;
  if (session.role === "designer") {
    const productionOrders = await getDb().select({
      id: teamOrders.id, reference: teamOrders.reference, teamName: teamOrders.teamName, status: teamOrders.status,
      designRequestId: teamOrders.designRequestId, printFileUrl: teamOrders.printFileUrl,
      printFileVerifiedAt: teamOrders.printFileVerifiedAt, inboundTrackingNumber: teamOrders.inboundTrackingNumber,
      inboundCarrier: teamOrders.inboundCarrier, updatedAt: teamOrders.updatedAt,
    }).from(teamOrders).where(and(isNull(teamOrders.archivedAt), inArray(teamOrders.status, ["in_production", "paid", "shipped"])))
      .orderBy(desc(teamOrders.updatedAt));
    const schedules = await loadDesignerSchedules({ teamOrderIds: productionOrders.map(order => order.id) }).catch(() => null);
    const needsQa = productionOrders.filter((order) => Boolean(order.printFileUrl) && !order.printFileVerifiedAt).length;
    const needsTracking = productionOrders.filter((order) => order.status !== "shipped" && !order.inboundTrackingNumber).length;
    return (
      <QueueShell page="orders">
        <AdminPageHeader eyebrow="Designer portal" title={`Production Orders (${productionOrders.length})`}>
          <Link href="/admin/designer-tracking" className="clip-slant bg-brand px-4 py-2 display text-sm text-on-brand hover:bg-brand-dark">
            Tracking workspace
          </Link>
        </AdminPageHeader>
        <p className="-mt-3 text-sm text-muted">Production readiness only — customer billing and Slugger financial controls stay in the staff workspace.</p>

        <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-line bg-steel p-4"><p className="text-xs text-muted">Active production</p><p className="display text-3xl text-brand mt-1">{productionOrders.filter((order) => order.status !== "shipped").length}</p></div>
          <div className="rounded-xl border border-line bg-steel p-4"><p className="text-xs text-muted">Print QA needed</p><p className="display text-3xl text-sky-300 mt-1">{needsQa}</p></div>
          <div className="rounded-xl border border-line bg-steel p-4 col-span-2 sm:col-span-1"><p className="text-xs text-muted">Tracking needed</p><p className="display text-3xl text-violet-300 mt-1">{needsTracking}</p></div>
        </div>

        <AdminSearch statuses={Array.from(new Set(productionOrders.map((order) => order.status)))} initialStatus={initialStatus} />
        <section id="team-orders" className="mt-4 rounded-xl border border-line bg-steel overflow-hidden scroll-mt-16">
          <div className="hidden md:grid grid-cols-[minmax(0,1.3fr)_8rem_minmax(0,1.2fr)_7rem] gap-4 px-4 py-2.5 border-b border-line text-[10px] uppercase tracking-wider text-muted">
            <span>Team / order</span><span>Stage</span><span>Production handoff</span><span>Updated</span>
          </div>
          <div className="divide-y divide-line">
            {productionOrders.map((order) => {
              const schedule = schedules?.get(order.id);
              return (
              <article
                key={order.id}
                className="grid md:grid-cols-[minmax(0,1.3fr)_8rem_minmax(0,1.2fr)_7rem] gap-3 md:gap-4 px-4 py-4 items-center"
                data-section="orders"
                data-status={order.status}
                data-search={`${order.teamName} ${order.reference}`.toLowerCase()}
              >
                <div className="min-w-0">
                  <p className="text-sm text-foreground truncate">{order.teamName}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono text-muted">{order.reference}</span>
                    {order.designRequestId ? (
                      <Link href={`/admin/design-requests/${order.designRequestId}`} className="text-brand hover:underline">Open design</Link>
                    ) : (
                      <span className="text-amber-300">No linked design</span>
                    )}
                  </div>
                </div>
                <div className="flex flex-col items-start gap-2">
                  <Badge label={order.status === "paid" ? "ready_to_ship" : order.status} />
                  <DesignerPriorityBadge schedule={schedule} />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {schedule ? <div className="w-full"><DesignerDeadlines schedule={schedule} /></div>
                    : <p className="text-muted">Designer schedule unavailable</p>}
                  {order.printFileUrl ? (
                    order.printFileVerifiedAt ? <span className="text-green-300">Print file verified</span> : <span className="text-amber-300">Print QA needed</span>
                  ) : <span className="text-muted">Print file not uploaded</span>}
                  {order.inboundTrackingNumber ? (
                    <a href={inboundTrackingUrlFor(order.inboundTrackingNumber, order.inboundCarrier)} target="_blank" rel="noopener noreferrer" className="text-violet-300 underline decoration-dotted underline-offset-2">
                      {order.inboundCarrier ?? "Inbound"} · {order.inboundTrackingNumber}
                    </a>
                  ) : order.status !== "shipped" ? (
                    <span className="text-violet-300">Tracking not entered</span>
                  ) : null}
                </div>
                <p className="text-xs text-muted">{fmtDate(order.updatedAt)}</p>
              </article>
              );
            })}
            <p data-empty-for="orders" className="hidden px-5 py-10 text-center text-sm text-muted">No production orders match those filters.</p>
          </div>
        </section>
      </QueueShell>
    );
  }

  if (!canAccessApi(session.role, "money")) redirect("/admin");
  const { rows, linkableDesigns, archivedOrders } = await loadTeamOrders();
  return (
    <QueueShell page="orders">
      <TeamOrderQueue key={JSON.stringify([initialStatus, sort, review])}
        rows={rows} linkableDesigns={linkableDesigns} initialStatus={initialStatus} sort={sort} review={review} />
      {archivedOrders.length > 0 && (
        <details className="mt-6 border border-line bg-steel/50 group">
          <summary className="flex cursor-pointer items-center justify-between px-4 py-3 list-none">
            <span className="display text-sm text-muted">Archived team orders ({archivedOrders.length})</span>
            <span className="text-brand transition-transform group-open:rotate-45">+</span>
          </summary>
          <div className="divide-y divide-[color:var(--line)] border-t border-line">
            {archivedOrders.map((o) => (
              <div key={o.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <div>
                  <Link href={`/team-order/manage/${o.manageToken}`} className="font-mono text-xs text-brand hover:underline">
                    {o.reference}
                  </Link>
                  <span className="ml-2 text-foreground">{o.teamName}</span>
                  <span className="ml-2 text-muted">{o.contactEmail}</span>
                  {o.archivedNote && <span className="ml-2 text-xs text-amber-400/90">&ldquo;{o.archivedNote}&rdquo;</span>}
                  <span className="ml-2 text-xs text-muted">archived {fmtDate(o.archivedAt)}</span>
                </div>
                <AdminArchiveButton kind="team_order" id={o.id} archived={true} />
              </div>
            ))}
          </div>
        </details>
      )}

    </QueueShell>
  );
}
