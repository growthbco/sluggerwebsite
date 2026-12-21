import { and, desc, eq, inArray, ne, sql, type Column } from "drizzle-orm";
import { getDb } from "@/db";
import { customers, designRequests as designs, teamOrders as teams, orders, designLabVisitors as lab,
  smsMessages as messages, smsContacts as contacts, callDialResults as results } from "@/db/schema";
import { blocked, callbackState, callPhone, unsuccessful, type HistoryRow } from "./call-state";
import { getTeamOrderPaymentSummary } from "./team-order-payment-state";

export type Caller = {
  name: string | null;
  blocked: boolean;
  thread: boolean;
  state: string | null;
  next: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
  records: { reference: string; href: string; label: string }[];
  notes: { body: string; staff: string | null; time: string }[];
};

export async function callContext(rows: HistoryRow[]): Promise<Record<string, Caller>> {
  const db = getDb();
  const phones = [...new Set(rows.flatMap(row => row.phone ? [row.phone] : []))];
  if (!phones.length) return {};
  const matches = (field: Column) => inArray(
    sql<string>`right(regexp_replace(${field}, '[^0-9]', '', 'g'), 10)`, phones.map(p => p.slice(2)));
  const [saved, misses, notes, threads, people, proofs, team, shop, visitors] = await Promise.all([
    db.select().from(contacts).where(inArray(contacts.phone, phones)),
    db.select({ phone: results.phone, at: results.receivedAt }).from(results)
      .where(and(inArray(results.phone, phones), inArray(results.status, unsuccessful))).orderBy(desc(results.receivedAt)),
    db.select({ phone: messages.phone, body: messages.body, staff: messages.staff, at: messages.createdAt })
      .from(messages).where(and(inArray(messages.phone, phones), eq(messages.direction, "note"))).orderBy(desc(messages.createdAt)),
    db.selectDistinct({ phone: messages.phone }).from(messages)
      .where(and(inArray(messages.phone, phones), ne(messages.direction, "note"))),
    db.select({ name: customers.name, phone: customers.phone }).from(customers).where(matches(customers.phone)),
    db.select({ id: designs.id, name: designs.contactName, phone: designs.contactPhone, team: designs.teamName,
      reference: designs.reference, status: designs.status }).from(designs).where(matches(designs.contactPhone)).orderBy(desc(designs.createdAt)),
    db.select({ id: teams.id, name: teams.contactName, phone: teams.contactPhone, team: teams.teamName,
      reference: teams.reference, status: teams.status, totalCents: teams.quotedTotalCents, depositCents: teams.depositCents,
      invoicePaidAt: teams.invoicePaidAt, depositPaidAt: teams.depositPaidAt }).from(teams).where(matches(teams.contactPhone)).orderBy(desc(teams.createdAt)),
    db.select({ id: orders.id, name: orders.customerName, phone: orders.customerPhone,
      reference: orders.reference, status: orders.status }).from(orders).where(matches(orders.customerPhone)).orderBy(desc(orders.createdAt)),
    db.select({ first: lab.firstName, last: lab.lastName, phone: lab.phone }).from(lab).where(matches(lab.phone)),
  ]);
  const names = [...saved, ...people, ...proofs, ...team, ...shop,
    ...visitors.map(v => ({ phone: v.phone, name: [v.first, v.last].filter(Boolean).join(" ") }))];
  const byPhone: Record<string, Caller> = {};
  for (const phone of phones) {
    const c = saved.find(x => x.phone === phone);
    const lastMiss = misses.find(m => m.phone === phone)?.at;
    const state = callbackState(c, lastMiss);
    const name = names.find(n => callPhone(n.phone) === phone && n.name?.trim() && !n.name.includes(":") && callPhone(n.name) !== phone)?.name;
    const records: Caller["records"] = [];
    for (const r of proofs) if (callPhone(r.phone) === phone)
      records.push({ reference: r.reference, href: "/admin/design-requests/" + r.id, label: r.team + " · " + r.status });
    for (const r of team) if (callPhone(r.phone) === phone) {
      const { balanceCents } = getTeamOrderPaymentSummary({ ...r, depositCents: r.depositCents ?? 0 });
      const amount = balanceCents == null || r.status === "cancelled" || (r.depositPaidAt && r.depositCents == null && !r.invoicePaidAt)
        ? "" : " · $" + (balanceCents / 100).toFixed(2) + " remaining before tax and shipping";
      records.push({ reference: r.reference, href: "/admin/team-order/" + r.id, label: r.team + " · " + r.status + amount });
    }
    for (const r of shop) if (callPhone(r.phone) === phone)
      records.push({ reference: r.reference, href: "/admin/order/" + r.id, label: "Online order · " + r.status });
    byPhone[phone] = {
      name: name?.trim() || null, blocked: blocked(c), thread: threads.some(t => t.phone === phone),
      state, next: state === "Needs callback" ? null : c?.nextFollowUpAt?.toISOString() ?? null,
      updatedBy: c?.followUpUpdatedBy ?? null, updatedAt: c?.followUpUpdatedAt?.toISOString() ?? null, records,
      notes: notes.filter(n => n.phone === phone).slice(0, 8).map(n => ({ body: n.body, staff: n.staff, time: n.at.toISOString() })),
    };
  }
  return byPhone;
}
