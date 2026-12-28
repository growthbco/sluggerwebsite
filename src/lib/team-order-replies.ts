import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { toE164 } from "@/lib/sms";
import { smsMessages } from "@/db/schema";

// The optional design form checkbox explicitly covers the linked order's
// invoices and shipping updates. Never transfer it to a different number.
export function hasOrderTextPermission(order: {
  contactPhone: string | null; smsOptInAt: Date | null;
  designPhone: string | null; designOptIn: Date | null;
}) {
  const phone = toE164(order.contactPhone);
  return !!phone && !!(order.smsOptInAt || (order.designOptIn && toE164(order.designPhone) === phone));
}

export type OrderReply = { id: string; body: string; date: string; phone: string };
type Thread = { blocked: boolean; reply?: OrderReply };

// An inbound SMS establishes a thread for staff to reply to. It never
// changes the order's opt-in, reminder settings or automated messaging.
export async function orderReplyThreads(phones: string[]) {
  const threads = new Map<string, Thread>();
  if (!phones.length) return threads;
  const db = getDb();
  const m = smsMessages;
  const inbound = and(inArray(m.phone, [...new Set(phones)]), eq(m.direction,"in"), eq(m.channel,"sms"));
  const keyword = sql<string>`upper(trim(regexp_replace(${m.body}, '[.![:space:]]+$', '')))`;
  const [latest, controls] = await Promise.all([
    db.selectDistinctOn([m.phone], {phone:m.phone, id:m.id, body:m.body, date:m.createdAt})
      .from(m).where(inbound).orderBy(m.phone, desc(m.createdAt),desc(m.id)),
    db.selectDistinctOn([m.phone], {phone:m.phone, command:keyword, date:m.createdAt})
      .from(m).where(and(inbound,sql`${keyword} in ('STOP','STOPALL','UNSUBSCRIBE','CANCEL','END','QUIT','REVOKE','OPTOUT','OPT OUT','DO NOT TEXT','START','UNSTOP')`))
      .orderBy(m.phone, desc(m.createdAt),desc(m.id)),
  ]);
  const byPhone = new Map(controls.map(c=>[c.phone,c]));
  for (const row of latest) {
    const command = byPhone.get(row.phone);
    const blocked = !!command && !["START","UNSTOP"].includes(command.command);
    const reply = blocked || (command && command.date >= row.date) ? undefined :
      {id:row.id, phone:row.phone, body:row.body.slice(0,350), date:row.date.toISOString()};
    threads.set(row.phone,{blocked,reply});
  }
  return threads;
}
