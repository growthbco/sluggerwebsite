import { z } from "zod";
import { NextResponse } from "next/server";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { dbEnabled, getDb } from "@/db";
import { smsMessages, smsContacts } from "@/db/schema";
import { loadAssignments, forThreads } from "@/lib/inbox-assignments";
import { requireApiRole } from "@/lib/admin-auth";
import { sendSms, toE164 } from "@/lib/sms";
import { customerContext, namesByPhone } from "@/lib/sms-crm";
import { needsTextReview } from "@/lib/customer-text-review";

export const runtime = "nodejs";

const last10 = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "").slice(-10);

// GET -> conversation list; ?phone= -> full thread; ?phone=&context=1 -> CRM panel.
export async function GET(req: Request) {
  const gate = await requireApiRole("conversations");
  if (!gate.ok) return NextResponse.json({ error: gate.status === 403 ? "Forbidden" : "Unauthorized" }, { status: gate.status });
  if (!dbEnabled()) return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  const db = getDb();
  const url = new URL(req.url);
  const phone = url.searchParams.get("phone");

  if (phone && url.searchParams.get("context") === "1") {
    if (gate.session.role === "designer") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json(await customerContext(phone));
  }

  if (phone) {
    // Load the most recent page so a long-running conversation keeps updating.
    const before = url.searchParams.get("before");
    if (before && !z.string().uuid().safeParse(before).success) {
      return NextResponse.json({error:"Invalid message cursor"}, {status:400});
    }
    const messages = await db
      .select()
      .from(smsMessages)
      .where(and(eq(smsMessages.phone, phone), before ? sql`
        (${smsMessages.createdAt}, ${smsMessages.id}) < (
          select created_at, id from ${smsMessages} where id = ${before} and phone = ${phone}
        )` : undefined))
      .orderBy(desc(smsMessages.createdAt), desc(smsMessages.id))
      .limit(501);
    return NextResponse.json({ messages:messages.slice(0,500).reverse(), more:messages.length > 500 });
  }

  // Latest + latest-inbound per phone (inbound timestamp drives unread).
  const summary = () => db
    .select({
      phone: smsMessages.phone,
      lastAt: sql<string>`max(${smsMessages.createdAt})`,
      lastInAt: sql<string | null>`max(${smsMessages.createdAt}) filter (where ${smsMessages.direction} = 'in')`,
      count: sql<number>`count(*)`,
    })
    .from(smsMessages);
  const [rows, board] = await Promise.all([
    summary().groupBy(smsMessages.phone)
      .orderBy(desc(sql`max(${smsMessages.createdAt})`)).limit(150),
    loadAssignments("sms", gate.session),
  ]);
  // Keep older assigned or scheduled threads visible in Mine and Due even
  // when there have been 150 more recent conversations.
  if ("byThread" in board) {
    const recent = new Set(rows.map(row => row.phone));
    const older = Object.entries(board.byThread)
      .filter(([phone, item]) => !recent.has(phone) && (item.assignee || item.due))
      .map(([phone]) => phone);
    if (older.length) rows.push(...await summary()
      .where(inArray(smsMessages.phone, older))
      .groupBy(smsMessages.phone)
      .orderBy(desc(sql`max(${smsMessages.createdAt})`)));
  }
  // Only the preview fields (not media/provider metadata) for the last-message
  // snippet, and only the contact-state columns - this list route is polled
  // often, so trimming the row width matters.
  const latest = await db
    .selectDistinctOn([smsMessages.phone], { phone: smsMessages.phone, body: smsMessages.body, direction: smsMessages.direction, channel: smsMessages.channel })
    .from(smsMessages)
    .where(inArray(smsMessages.phone, rows.map(row => row.phone)))
    .orderBy(smsMessages.phone, desc(smsMessages.createdAt), desc(smsMessages.id));
  const lastBody = new Map<string, { body: string; direction: string; channel: string }>();
  for (const m of latest) if (!lastBody.has(m.phone)) lastBody.set(m.phone, { body: m.body, direction: m.direction, channel: m.channel });
  const [names, contacts] = await Promise.all([
    namesByPhone(),
    db
      .select({ phone: smsContacts.phone, starredAt: smsContacts.starredAt, archivedAt: smsContacts.archivedAt, lastReadAt: smsContacts.lastReadAt })
      .from(smsContacts),
  ]);
  const meta = new Map(contacts.map((c) => [c.phone, c]));
  const conversations = rows.map((r) => {
    const c = meta.get(r.phone);
    return {
      phone: r.phone,
      name: names.get(last10(r.phone)) ?? null,
      lastAt: r.lastAt,
      count: Number(r.count),
      last: lastBody.get(r.phone) ?? null,
      starred: Boolean(c?.starredAt),
      archived: Boolean(c?.archivedAt),
      unread: Boolean(r.lastInAt && (!c?.lastReadAt || new Date(r.lastInAt) > c.lastReadAt)),
    };
  });
  return NextResponse.json({ conversations, assignments: forThreads(board, rows.map(row => row.phone)) });
}

// PUT {phone, name?, star?, archive?, markRead?} -> contact + conversation state.
export async function PUT(req: Request) {
  const gate = await requireApiRole("conversations");
  if (!gate.ok) return NextResponse.json({ error: gate.status === 403 ? "Forbidden" : "Unauthorized" }, { status: gate.status });
  if (!dbEnabled()) return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  let body: { phone?: string; name?: string; star?: boolean; archive?: boolean; markRead?: boolean } = {};
  try { body = await req.json(); } catch {}
  const phone = toE164(body.phone ?? "");
  if (!phone) return NextResponse.json({ error: "Phone required." }, { status: 400 });
  const name = (body.name ?? "").trim().slice(0, 80);

  const set: Record<string, unknown> = {};
  if (name) set.name = name;
  if (typeof body.star === "boolean") set.starredAt = body.star ? new Date() : null;
  if (typeof body.archive === "boolean") set.archivedAt = body.archive ? new Date() : null;
  if (body.markRead === true) set.lastReadAt = new Date();
  if (Object.keys(set).length === 0) return NextResponse.json({ error: "Nothing to update." }, { status: 400 });

  const db = getDb();
  // Contacts require a name; fall back to the pretty number for state-only rows.
  const d = phone.replace(/\D/g, "").slice(-10);
  const fallbackName = `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  await db
    .insert(smsContacts)
    .values({ phone, name: name || fallbackName, ...set })
    .onConflictDoUpdate({ target: smsContacts.phone, set });
  return NextResponse.json({ ok: true, phone });
}

// POST {phone, body, channel?, name?, note?} -> send + log; note=true stores an
// internal staff note in the thread WITHOUT texting the customer.
export async function POST(req: Request) {
  const gate = await requireApiRole("conversations");
  if (!gate.ok) return NextResponse.json({ error: gate.status === 403 ? "Forbidden" : "Unauthorized" }, { status: gate.status });
  if (!dbEnabled()) return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  let body: { phone?: string; body?: string; channel?: string; name?: string; note?: boolean; mediaUrls?: string[]; wordingReviewed?: boolean } = {};
  try { body = await req.json(); } catch {}
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const phone = toE164(body.phone ?? "");
  // Never silently treat a scheduling request as an immediate send.
  if ("sendAt" in body || "scheduledAt" in body || "schedule" in body) {
    return NextResponse.json({ error: "Use the scheduled SMS endpoint." }, { status: 400 });
  }
  const original = (body.body ?? "").trim();
  if (original && body.note !== true && needsTextReview(gate.session)) {
    if (body.wordingReviewed !== true) {
      return NextResponse.json({ error: "Refresh Texts and review your message before sending. Nothing was sent." }, { status: 409 });
    }
    if (original.length > 1500) {
      return NextResponse.json({ error: "Please shorten the message to 1,500 characters." }, { status: 400 });
    }
  }
  const text = original.slice(0, 1500);
  // Only our own public Blob URLs may be attached (no arbitrary MediaUrl).
  const mediaUrls = (body.mediaUrls ?? [])
    .filter((u): u is string => typeof u === "string" && /^https:\/\/[^ ]+\.public\.blob\.vercel-storage\.com\//.test(u))
    .slice(0, 10);
  const contactName = (body.name ?? "").trim().slice(0, 80);
  const channel = body.channel === "whatsapp" ? "whatsapp" : "sms";
  if (!phone) return NextResponse.json({ error: "Enter a valid US phone number." }, { status: 400 });
  if (!text && mediaUrls.length === 0) return NextResponse.json({ error: "Type a message or attach an image." }, { status: 400 });

  if (contactName) {
    await getDb().insert(smsContacts).values({ phone, name: contactName }).onConflictDoUpdate({ target: smsContacts.phone, set: { name: contactName } });
  }

  if (body.note === true) {
    const [row] = await getDb()
      .insert(smsMessages)
      .values({ phone, direction: "note", channel: "sms", body: text, staff: gate.session.name })
      .returning();
    return NextResponse.json({ ok: true, message: row });
  }

  const result = await sendSms(phone, text, channel, mediaUrls);
  if (!result.ok) return NextResponse.json({ error: "Twilio rejected the message - check the number and try again." }, { status: 502 });

  const [row] = await getDb()
    .insert(smsMessages)
    .values({ phone, direction: "out", channel, body: text, mediaCount: mediaUrls.length, mediaUrls, staff: gate.session.name, twilioSid: result.sid ?? null })
    .returning();
  return NextResponse.json({ ok: true, message: row });
}
