import { readPortalToken } from "@/lib/portal";
import { getDb } from "@/db";
import { changes, saveCustomer } from "@/lib/admin-customer-edit";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const original = readPortalToken(typeof body?.token === "string" ? body.token : "");
  if (!original) return Response.json({ error: "Request a fresh portal link." }, { status: 401 });
  if (!body.version) return Response.json({ error: "Refresh the Address page before saving." }, { status: 409 });
  // Whitelist portal fields. The signed link alone determines whose records can change.
  const parsed = changes.safeParse({
    original, version: body.version,
    ...(body.name !== undefined && { name: body.name }),
    ...(body.phone !== undefined && { phone: body.phone }),
    ...(body.shipping !== undefined && { shipping: body.shipping }),
  });
  if (!parsed.success) return Response.json({ error: "Make a change and check the phone, two-letter state and ZIP code." }, {status:400});
  const statement = saveCustomer(parsed.data, false);
  if (!statement) return Response.json({error:"Invalid change."}, {status:403});
  const {rows} = await getDb().execute<{result:string}>(statement);
  if (rows[0]?.result !== "ok") return Response.json({error:"The order changed or shipping is locked. Refresh and check your order."}, {status:409});
  return Response.json({ok:true});
}
