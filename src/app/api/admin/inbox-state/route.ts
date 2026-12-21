import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, dbEnabled } from "@/db";
import { crmActivity, designRequests, smsMessages, teamOrders } from "@/db/schema";
import { requireApiRole } from "@/lib/admin-auth";

const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
const closed = "Inbox resolved", opened = "Inbox reopened", note = "Internal design note";
const key = sql<string>`${crmActivity.detail}->>'inboxKey'`;

// Inbox resolution is a staff action, independent of archiving artwork or
// stopping customer follow-ups. A newer message reopens the conversation.
export async function GET(request: Request) {
  const gate = await requireApiRole("money");
  if (!gate.ok) return reply({ error: "Staff access required." }, gate.status);
  if (!dbEnabled()) return reply({ error: "Inbox unavailable." },503);
  const db = getDb();
  const design = new URL(request.url).searchParams.get("notes");
  if (design !== null) {
    if (!z.uuid().safeParse(design).success) return reply({ error: "Choose a design." },400);
    const notes = await db.select({id:crmActivity.id, name:crmActivity.actor, at:crmActivity.createdAt,
      text:sql<string>`${crmActivity.detail}->>'body'`}).from(crmActivity)
      .where(and(eq(crmActivity.action,note),eq(key,"email:"+design.toLowerCase()))).orderBy(crmActivity.createdAt);
    return reply({notes});
  }

  const [states, links] = await Promise.all([
    db.selectDistinctOn([key],{key, action:crmActivity.action, lastAt:sql<string>`${crmActivity.detail}->>'lastAt'`})
      .from(crmActivity).where(inArray(crmActivity.action,[closed,opened])).orderBy(key,desc(crmActivity.createdAt)),
    db.select({ref:teamOrders.reference,team:teamOrders.teamName,design:teamOrders.designRequestId,
      phone:teamOrders.contactPhone}).from(teamOrders).orderBy(desc(teamOrders.updatedAt)).limit(2000),
  ]);
  return reply({done:Object.fromEntries(states.filter(s=>s.action===closed).map(s=>[s.key,s.lastAt])),links});
}

const change = z.union([
  z.strictObject({channel:z.literal("email"),id:z.uuid().toLowerCase(),body:z.string().trim().min(1).max(2000)}),
  z.strictObject({channel:z.literal("email"),id:z.uuid().toLowerCase(),done:z.boolean(),lastAt:z.string().min(1).max(48)}),
  z.strictObject({channel:z.literal("sms"),id:z.string().regex(/^\+?[1-9]\d{6,14}$/),done:z.boolean(),lastAt:z.string().min(1).max(48)}),
]);

export async function POST(request: Request) {
  const gate = await requireApiRole("money");
  if (!gate.ok) return reply({error:"Staff access required."},gate.status);
  if (!dbEnabled()) return reply({error:"Inbox unavailable."},503);
  const result=change.safeParse(await request.json().catch(()=>null));
  if(!result.success) return reply({error:"Invalid inbox update."},400);
  const input=result.data, db=getDb();
  // Use the same wire values as the two list endpoints. JS Date loses the
  // microseconds in Postgres SMS timestamps and can close a newer message.
  const [source]=input.channel==="email"
    ? await db.select({email:designRequests.contactEmail,at:sql<string>`${designRequests.messages} -> -1 ->> 'at'`})
        .from(designRequests).where(eq(designRequests.id,input.id)).limit(1)
    : await db.select({email:sql<string>`''`,at:sql<string | null>`max(${smsMessages.createdAt})`}).from(smsMessages)
        .where(eq(smsMessages.phone,input.id));
  if(!source?.at) return reply({error:"Conversation not found."},404);
  if("lastAt" in input && input.lastAt!==source.at)
    return reply({error:"A new message arrived. Review it before marking this done."},409);
  const inboxKey=input.channel+":"+input.id;
  // Keep internal notes out of the design messages seen by customers.
  await db.insert(crmActivity).values({
    email:source.email.trim().toLowerCase(), actor:gate.session.name,
    action:"body" in input?note:input.done?closed:opened,
    detail:"body" in input?{inboxKey,body:input.body}:{inboxKey,lastAt:source.at}
  });
  return reply({ok:true});
}
