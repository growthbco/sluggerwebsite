import { sql } from "drizzle-orm";
import { activity, command, conversations, ledger, mergeCustomers, paused, saveCost, setPaused, type LedgerRow, type Activity, type Conversation } from "@/lib/customer-crm";
import { dbEnabled, getDb } from "@/db";
import { requireApiRole } from "@/lib/admin-auth";
import { changes, lookup, readCustomer, saveCustomer, type CustomerSnapshot } from "@/lib/admin-customer-edit";

export const runtime = "nodejs";

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function handle(req: Request, save: boolean) {
  const gate = await requireApiRole("customer");
  if (!gate.ok) return reply({ error: "Sign in with a staff or owner account." }, gate.status);
  if (!dbEnabled()) return reply({ error: "Customer records are unavailable." }, 503);
  if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json" ||
      (req.headers.has("origin") && req.headers.get("origin") !== new URL(req.url).origin)) {
    return reply({ error: "Invalid request." }, 403);
  }
  const body = await req.json().catch(() => null);
  const owner = gate.session.role === "owner";
  try {
    if (!save) {
      const parsed = lookup.safeParse(body);
      if (!parsed.success) return reply({ error: "Invalid customer." }, 400);
      const { rows } = await getDb().execute<CustomerSnapshot>(readCustomer(parsed.data.original));
      if (!rows.length) return reply({ error: "Customer unavailable. Refresh the page." }, 404);
      return reply({ ...rows[0], owner });
    }
    const parsed = changes.safeParse(body);
    if (!parsed.success) return reply({ error: "Check your contact and shipping fields." }, 400);
    const p = parsed.data;
    const statement = saveCustomer(p, owner, gate.session.name);
    if (!statement) return reply({ error: "Only the owner can confirm a change of login email." }, 403);
    const { rows } = await getDb().execute<{ result: string }>(statement);
    if (rows[0]?.result === "duplicate") return reply({ error: "That email already has records. No customers were merged." }, 409);
    if (rows[0]?.result !== "ok") return reply({ error: "The customer or order changed. Reopen the editor to review the latest details." }, 409);
    console.info("customer.edit", { actor: gate.session.name, fields: ["name","phone","email","shipping"].filter(k => k in p), order: p.shipping?.id });
    return reply({ ok: true });
  } catch (error) {
    const cause = error instanceof Error ? error.cause : error;
    if (cause && typeof cause === "object" && "code" in cause && cause.code === "23505") {
      return reply({ error: "A record already exists. Refresh and check the email." }, 409);
    }
    return reply({ error: "Could not access this customer. Refresh and try again." }, 500);
  }
}

// Look up by POST to keep contact details out of URLs and access logs.
export function POST(req: Request) { return handle(req, false); }
export function PATCH(req: Request) { return handle(req, true); }

export async function PUT(req:Request) {
  const gate = await requireApiRole("customer");
  if (!gate.ok) return reply({error:"Staff access required."},gate.status);
  if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json" ||
      (req.headers.has("origin") && req.headers.get("origin") !== new URL(req.url).origin)) {
    return reply({error:"Invalid request."},403);
  }
  const parsed=command.safeParse(await req.json().catch(()=>null));
  if (!parsed.success) return reply({error:"Check the email and required fields."},400);
  const p=parsed.data;
  const actor=gate.session.name;
  const owner=gate.session.role==="owner";
  try {
    const db=getDb();
    if (p.action==="profile") {
      const {rows:[record]}=await db.execute<CustomerSnapshot>(readCustomer(p.email));
      if (!record) return reply({error:"Customer not found. Refresh and check the email."},404);
      const [jobs,events,messages,settings]=await Promise.all([
        db.execute<LedgerRow>(ledger(p.email)), db.execute<Activity>(activity(p.email)),
        db.execute<Conversation>(conversations(p.email)),
        db.execute(sql`SELECT ${paused(p.email)} AS paused,
          coalesce((SELECT referral_credit_cents FROM customers WHERE lower(trim(email))=${p.email}),0) AS credit`),
      ]);
      return reply({...record,owner,ledger:jobs.rows,history:events.rows,messages:messages.rows,...settings.rows[0]});
    }
    if (p.action==="merge" && !owner) return reply({error:"Only the owner can merge accounts."},403);
    if (p.action==="merge" && p.email===p.source) return reply({error:"Choose two different accounts."},400);
    const q=p.action==="merge"?mergeCustomers(p,actor):p.action==="cost"?saveCost(p,actor):setPaused(p.email,p.paused,actor);
    const saved=await db.execute(q);
    if (!saved.rows.length) return reply({error:"Records changed or referrals conflict. Refresh both profiles and review."},409);
    return reply({ok:true});
  } catch {
    return reply({error:"Could not complete the request. Refresh to check the latest details."},500);
  }
}
