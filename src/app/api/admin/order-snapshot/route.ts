import { requireApiRole } from "@/lib/admin-auth";
import { workspaceOrders } from "@/lib/workspace-orders";
import { z } from "zod";

export async function GET(request: Request) {
  const auth = await requireApiRole("money");
  if (!auth.ok) return new Response(null, {status:auth.status});
  const params = new URL(request.url).searchParams;
  const key = params.has("order") ? "order" : "design";
  const id = z.string().uuid().safeParse(params.get(key));
  if (!id.success) return new Response(null, {status:400});
  const orders = await workspaceOrders(key === "order" ? {order:id.data} : {design:id.data});
  return Response.json(orders, {headers:{"Cache-Control":"private, no-store"}});
}
