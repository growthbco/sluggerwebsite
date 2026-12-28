import { paymentMonth, teamOrderReceipts } from "@/lib/team-order-payment-state";
import "./today.css";
import { TodayQueue, type QueueTask } from "@/components/today-queue";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { and, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { dbEnabled, getDb } from "@/db";
import { designRequests, teamOrders, teams, orders, assistantFacts, designLabVisitors, teamOrderAddons, customInvoices, operationalEvents } from "@/db/schema";
import { adminEnabled, getAdminSession, canAccess } from "@/lib/admin-auth";
import { designNeedsAction } from "@/lib/design-requests";
import { AdminLogout } from "@/components/admin-logout";
import { AdminIcon } from "@/components/admin-icons";
import { MarkStaffDevice } from "@/components/mark-staff-device";
import { resolveOperationalEvent } from "./actions";
import { DesignerDashboard } from "@/components/designer-dashboard";

export const metadata: Metadata = { title: "Admin", robots: { index: false } };
export const dynamic = "force-dynamic";

const money = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

type TodayTask = QueueTask & { priority: number; sortAt: Date };

function ageLabel(at: Date, now: Date): string {
  const hours = Math.max(0, Math.floor((now.getTime() - at.getTime()) / 3_600_000));
  if (hours < 1) return "just now";
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function dueLabel(at: Date, now: Date): string {
  const days = Math.ceil((at.getTime() - now.getTime()) / 86_400_000);
  if (days < 0) return `${Math.abs(days)}d overdue`;
  if (days === 0) return "due today";
  return `due in ${days}d`;
}

// The dashboard is a pure OVERVIEW now: money snapshot, the pipeline, and
// what needs attention. Every list lives on its own sidebar page - Design
// Requests, Team Orders, Awaiting Payment, Payments, Stores, Shop Orders.
export default async function AdminPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  if (!adminEnabled()) {
    return <div className="mx-auto max-w-lg px-4 py-24 text-center text-muted">Set ADMIN_PASSWORD to enable the dashboard.</div>;
  }
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (!dbEnabled()) {
    return <div className="mx-auto max-w-lg px-4 py-24 text-center text-muted">Database not configured.</div>;
  }

  if ((session.role as string) === "designer") {
    return <DesignerDashboard userName={session.name} />;
  }
  if (session.role === "follow_up") redirect("/admin/follow-ups");
  if ((await searchParams).view !== "today") redirect("/admin/inbox");

  const db = getDb();
  const now = new Date();
  const currentMonth = paymentMonth(now);
  const [year, month] = currentMonth.split("-").map(Number);
  // Start a few hours before Eastern midnight and trim by month key below.
  // A fixed row limit would lose receipts in busy months.
  const chartStart = new Date(Date.UTC(year, month - 6, 1));
  const eventsPromise = session.role === "designer"
    ? Promise.resolve([])
    : db
        .select({
          id: operationalEvents.id,
          title: operationalEvents.title,
          detail: operationalEvents.detail,
          href: operationalEvents.href,
          occurrences: operationalEvents.occurrences,
          lastSeenAt: operationalEvents.lastSeenAt,
        })
        .from(operationalEvents)
        .where(isNull(operationalEvents.resolvedAt))
        .orderBy(desc(operationalEvents.lastSeenAt))
        .limit(12)
        .catch((error) => {
          // Keeps the dashboard usable during the short deploy window before
          // the accompanying migration reaches the database.
          console.error("Could not load operational alerts:", error);
          return [];
        });

  const [designs, torders, stores, recentOrders, labVisitors, aiFacts, paidAddons, cInvoices, unresolvedEvents] = await Promise.all([
    db
      .select({
        id: designRequests.id,
        reference: designRequests.reference,
        teamName: designRequests.teamName,
        status: designRequests.status,
        neededBy: designRequests.neededBy,
        rush: designRequests.rush,
        createdAt: designRequests.createdAt,
        updatedAt: designRequests.updatedAt,
        // Only the LAST thread message (jsonb `-> -1`), not the whole array -
        // that's all "waiting on us" needs, and threads can be large.
        lastMessage: sql<{ from?: string; at?: string } | null>`${designRequests.messages} -> -1`,
        archivedAt: designRequests.archivedAt,
        followedUpAt: designRequests.followedUpAt,
        approvedDesignUrl: designRequests.approvedDesignUrl,
        approvedDesignUrls: designRequests.approvedDesignUrls,
      })
      .from(designRequests),
    db
      .select({
        id: teamOrders.id,
        reference: teamOrders.reference,
        promised: teamOrders.promisedInHandAt,
        requested: teamOrders.requestedInHandAt,
        shippedAt: teamOrders.shippedAt,
        teamName: teamOrders.teamName,
        contactName: teamOrders.contactName,
        status: teamOrders.status,
        designRequestId: teamOrders.designRequestId,
        approvedDesignUrl: teamOrders.approvedDesignUrl,
        quotedTotalCents: teamOrders.quotedTotalCents,
        depositCents: teamOrders.depositCents,
        depositPaidAt: teamOrders.depositPaidAt,
        invoiceUrl: teamOrders.invoiceUrl,
        invoicePaidAt: teamOrders.invoicePaidAt,
        rushShipping: teamOrders.rushShipping,
        paymentNote: teamOrders.paymentNote,
        taxExempt: teamOrders.taxExempt,
        archivedAt: teamOrders.archivedAt,
        updatedAt: teamOrders.updatedAt,
      })
      .from(teamOrders),
    db.select({ id: teams.id, storeActive: teams.storeActive }).from(teams),
    db
      .select({ status: orders.status, totalCents: orders.totalCents, createdAt: orders.createdAt })
      .from(orders)
      .where(and(gte(orders.createdAt, chartStart), inArray(orders.status, ["paid", "fulfilled"]))),
    db.select({ id: designLabVisitors.id, email: designLabVisitors.email, paidAt: designLabVisitors.paidAt }).from(designLabVisitors),
    db.select().from(assistantFacts),
    db
      .select({ paidAt: teamOrderAddons.paidAt, totalCents: teamOrderAddons.totalCents, paidTotalCents: teamOrderAddons.paidTotalCents })
      .from(teamOrderAddons)
      .where(eq(teamOrderAddons.status, "paid")),
    db.select({ status: customInvoices.status, paidAt: customInvoices.paidAt, totalCents: customInvoices.totalCents }).from(customInvoices),
    eventsPromise,
  ]);

  const activeDesigns = designs.filter((d) => !d.archivedAt);
  const activeOrders = torders.filter((o) => !o.archivedAt);
  const designById = new Map(designs.map((design) => [design.id, design]));

  const needsAction = activeDesigns.filter((d) => designNeedsAction(d));


  const todayTasks: TodayTask[] = [];
  for (const event of unresolvedEvents) {
    todayTasks.push({
      key: `failure:${event.id}`,
      priority: 0,
      sortAt: event.lastSeenAt,
      kind: "failure",
      title: event.title,
      detail: `${event.detail || "A customer-facing operation failed."} · ${ageLabel(event.lastSeenAt, now)}${event.occurrences > 1 ? ` · ${event.occurrences} times` : ""}`,
      href: event.href || "/admin/payments",
      action: "Investigate",
      eventId: event.id,
    });
  }
  for (const design of needsAction) {
    const lastActivity = design.lastMessage?.at ? new Date(design.lastMessage.at) : design.updatedAt || design.createdAt;
    const due = design.neededBy ? ` · ${dueLabel(design.neededBy, now)}` : "";
    todayTasks.push({
      key: `design:${design.id}`,
      priority: design.rush || (design.neededBy && design.neededBy.getTime() - now.getTime() < 14 * 86_400_000) ? 10 : 20,
      sortAt: lastActivity,
      kind: "design",
      title: `${design.teamName.trim()} needs a design response`,
      detail: `${design.reference} · ${design.status.replaceAll("_", " ")} · ${ageLabel(lastActivity, now)}${due}`,
      href: `/admin/design-requests/${design.id}`,
      action: "Respond",
    });
  }
  if (session.role !== "designer") {
    for (const order of activeOrders) {
      const date = order.promised ?? order.requested ?? (order.designRequestId ? designById.get(order.designRequestId)?.neededBy : null);
      if (date && !order.shippedAt && !["cancelled", "shipped", "completed"].includes(order.status) && date.getTime() - now.getTime() <= 7 * 86400000) {
        todayTasks.push({
          key: "deadline:" + order.id, priority: order.promised ? 1 : 6, sortAt: date, kind: "deadline",
          title: order.teamName,
          detail: [order.reference, order.promised ? "Promised in hand" : "Requested in hand", date.toLocaleDateString("en-US",{month:"short",day:"numeric",timeZone:"UTC"}), order.status.replaceAll("_"," ")].join(" · "),
          href: "/admin/team-order/" + order.id, action: "Check timeline",
        });
      }
      if (order.status === "submitted") {
        const linkedDesign = order.designRequestId ? designById.get(order.designRequestId) : null;
        const hasApprovedDesign = Boolean(
          order.approvedDesignUrl ||
            (linkedDesign &&
              (linkedDesign.status === "approved" || linkedDesign.status === "ordered") &&
              (linkedDesign.approvedDesignUrls?.length || linkedDesign.approvedDesignUrl)),
        );
        if (!hasApprovedDesign) {
          todayTasks.push({
            key: `order-design:${order.id}`,
            priority: 5,
            sortAt: order.updatedAt,
            kind: "order",
            title: linkedDesign
              ? `${order.teamName.trim()} is waiting for design approval`
              : `${order.teamName.trim()} is missing a design`,
            detail: `${order.reference} · do not invoice yet · submitted ${ageLabel(order.updatedAt, now)}`,
            href: linkedDesign ? `/admin/design-requests/${linkedDesign.id}` : `/admin/team-order/${order.id}`,
            action: linkedDesign ? "Open design" : "Review order",
          });
        } else {
          todayTasks.push({
            key: `order-invoice:${order.id}`,
            priority: 15,
            sortAt: order.updatedAt,
            kind: "order",
            title: `${order.teamName.trim()} needs an invoice`,
            detail: `${order.reference} · submitted ${ageLabel(order.updatedAt, now)}`,
            href: `/admin/team-order/${order.id}`,
            action: "Create invoice",
          });
        }
      } else if (order.status === "quoted" && order.invoiceUrl && !order.depositPaidAt && !order.invoicePaidAt && now.getTime() - order.updatedAt.getTime() >= 48 * 3_600_000) {
        todayTasks.push({
          key: `order-payment:${order.id}`,
          priority: 30,
          sortAt: order.updatedAt,
          kind: "payment",
          title: `${order.teamName.trim()} payment needs follow-up`,
          detail: `${order.reference} · last updated ${ageLabel(order.updatedAt, now)}`,
          href: `/admin/team-order/${order.id}`,
          action: "Follow up",
        });
      }
    }
  }
  todayTasks.sort((a, b) => a.priority - b.priority || a.sortAt.getTime() - b.sortAt.getTime());


  // One pass for the chart and current-month KPI keeps their totals in sync.
  const monthKeys = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(Date.UTC(year, month - 6 + i, 1));
    return { key: d.toISOString().slice(0, 7), label: d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }) };
  });
  const revByMonth: Record<string, number> = Object.fromEntries(monthKeys.map((m) => [m.key, 0]));
  let paidThisMonthCount = 0;
  const countPay = (at: Date | null | undefined, cents: number) => {
    if (!at || cents <= 0 || at < chartStart) return;
    const key = paymentMonth(at);
    if (key in revByMonth) revByMonth[key] += cents;
    if (key === currentMonth) paidThisMonthCount++;
  };
  for (const t of torders) {
    for (const receipt of teamOrderReceipts(t)) countPay(receipt.at, receipt.cents);
  }
  for (const a of paidAddons) countPay(a.paidAt, a.paidTotalCents ?? a.totalCents);
  for (const inv of cInvoices) if (inv.status === "paid") countPay(inv.paidAt, inv.totalCents);
  for (const o of recentOrders) countPay(o.createdAt, o.totalCents);
  const paidThisMonthCents = revByMonth[currentMonth];
  const outstanding = activeOrders
    .filter((o) => o.status !== "cancelled" && o.invoiceUrl && !o.invoicePaidAt)
    .map((o) => {
      const total = o.quotedTotalCents ?? 0;
      const deposit = o.depositCents ?? Math.round(total / 2);
      const goodsDue = o.depositPaidAt ? total - deposit : o.rushShipping ? total : deposit;
      return o.taxExempt ? goodsDue : goodsDue + Math.round(goodsDue * 0.07);
    })
    .filter((due) => due > 0);
  const outstandingTotal = outstanding.reduce((s, d) => s + d, 0);
  const inProduction = activeOrders.filter((o) => o.status === "in_production").length;
  const labLeads = labVisitors.filter((v) => v.email).length;
  const labPaid = labVisitors.filter((v) => v.paidAt).length;

  const revSeries = monthKeys.map((m) => ({ ...m, cents: revByMonth[m.key] }));
  const revMax = Math.max(1, ...revSeries.map((r) => r.cents));

  const PIPELINE_STAGES = [
    { value: "collecting", title: "Collecting rosters" },
    { value: "submitted", title: "Awaiting review" },
    { value: "quoted", title: "Awaiting payment" },
    { value: "in_production", title: "In production" },
    { value: "paid", title: "Paid, awaiting arrival" },
    { value: "shipped", title: "Shipped" },
  ];
  const stageData = PIPELINE_STAGES.map((s) => {
    const rows = activeOrders.filter((o) => o.status === s.value);
    return {
      ...s,
      count: rows.length,
      names: rows.slice(0, 2).map((o) => (o.teamName?.trim() || o.contactName?.trim() || "Order")),
      extra: Math.max(0, rows.length - 2),
    };
  });
  const pipelineTotal = stageData.reduce((s, x) => s + x.count, 0);

  const allCards = [
    { href: "/admin/design-requests", icon: "pen", title: `Design Requests (${activeDesigns.length})`, sub: needsAction.length ? `${needsAction.length} waiting on us` : "All caught up" },
    { href: "/admin/team-orders", icon: "box", title: `Team Orders (${activeOrders.length})`, sub: `${inProduction} in production` },
    { href: "/admin/awaiting-payment", icon: "clock", title: `Awaiting Payment (${outstanding.length})`, sub: `${money(outstandingTotal)} due` },
    { href: "/admin/texts", icon: "chat", title: "Conversations", sub: "Texts and WhatsApp · (352) 414-7270" },
    { href: "/admin/calls", icon: "phone", title: "Calls", sub: "History and recordings · (352) 414-7270" },
    { href: "/admin/customers", icon: "users", title: "Customers", sub: "Order history and messages" },
    { href: "/admin/design-lab", icon: "flask", title: "Design Lab Leads", sub: `${labPaid} paid · ${labLeads} leads` },
    { href: "/admin/stores", icon: "store", title: `Team Stores (${stores.filter((s) => s.storeActive).length} open)`, sub: "Storefronts and sales" },
    { href: "/admin/payments", icon: "swap", title: "Transactions", sub: "Payment history" },
    { href: "/admin/assistant", icon: "sparkle", title: "AI Assistant", sub: `${aiFacts.length} fact${aiFacts.length === 1 ? "" : "s"} taught` },
  ];
  // Designers see design work only - money tiles and customer/store cards
  // are filtered out of their overview entirely.
  const showMoney = session.role !== "designer";
  const cards = allCards.filter((c) => canAccess(session.role, c.href.split("?")[0]));

  const metrics = [
    { name: "Paid this month", value: money(paidThisMonthCents), hint: `${paidThisMonthCount} payment${paidThisMonthCount === 1 ? "" : "s"}`, href: "/admin/payments", icon: "card" },
    { name: "Est. payments due", value: money(outstandingTotal), hint: `${outstanding.length} team order${outstanding.length === 1 ? "" : "s"}`, href: "/admin/awaiting-payment", icon: "clock" },
    { name: "In production", value: inProduction, hint: "Team orders", href: "/admin/team-orders?status=in_production", icon: "box" },
    { name: "Designs to review", value: needsAction.length, hint: `${activeDesigns.length} active requests`, href: "/admin/design-requests", icon: "pen" },
  ];

  return (
    <div className="today-page">
      <MarkStaffDevice />
      <header className="today-heading">
        <div>
          <h1 className="display">Today</h1>
          <p>{now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/New_York" })}</p>
        </div>
        {showMoney && <div className="today-actions">
          <Link href="/admin/invoice/new">New invoice</Link>
          <Link href="/admin/team-order/new">+ New order</Link>
        </div>}
      </header>

      {showMoney && <nav className="today-metrics" aria-label="Business overview">
        {metrics.map(m => <Link key={m.href} href={m.href}>
          <span><AdminIcon name={m.icon} className="size-4" />{m.name}</span>
          <strong>{m.value}</strong>
          <small>{m.hint}</small>
        </Link>)}
      </nav>}

      <div className="today-columns">
        <TodayQueue tasks={todayTasks} resolve={resolveOperationalEvent} />
        {showMoney && <aside>
          <section className="today-panel">
            <header>
              <h2>Order stages</h2>
              <Link href="/admin/pipeline">Pipeline <AdminIcon name="arrow" className="size-4" /></Link>
            </header>
            {stageData.map(s => (
              <Link key={s.value} href={`/admin/team-orders?status=${s.value}`}
                className="crm-task-link today-stage"
                title={s.names.join(", ") + (s.extra ? ` +${s.extra} more` : "")}>
                <span>{s.title}</span>
                <span className="today-track" aria-hidden="true"><i style={{width: `${100*s.count/Math.max(1,pipelineTotal)}%`}} /></span>
                <b>{s.count}</b>
              </Link>
            ))}
          </section>
          <section className="today-panel">
            <header>
              <h2>Payments</h2>
              <Link href="/admin/payments">Last 6 months <AdminIcon name="arrow" className="size-4" /></Link>
            </header>
            <div className="today-chart">
              {revSeries.map((month, index) => (
                <div key={month.key} data-current={index === revSeries.length - 1}
                  title={`${month.label} · ${money(month.cents)}`} tabIndex={0}>
                  <span><i style={{height: `${month.cents / revMax * 100}%`}} /></span>
                  {month.label}
                  <small>{money(month.cents)}</small>
                </div>
              ))}
            </div>
          </section>
        </aside>}
      </div>

      <details className="today-shortcuts today-panel">
        <summary>Quick links</summary>
        <div>{cards.map(c => (
          <Link key={c.href} href={c.href} className="crm-task-link">
            <AdminIcon name={c.icon} className="size-4" />
            <span>{c.title}<small>{c.sub}</small></span>
          </Link>
        ))}</div>
      </details>
      <footer><Link href="/admin/stores">{stores.filter(s => s.storeActive).length} open team stores</Link><AdminLogout /></footer>
    </div>
  );
}
