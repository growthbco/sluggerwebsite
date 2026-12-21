import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { designRequests } from "@/db/schema";
import { requireApiRole } from "@/lib/admin-auth";
import { createManualTeamOrder } from "@/lib/manual-team-orders";
import { DepositForm } from "./deposit-form";
import { z } from "zod";
import { notFound } from "next/navigation";
import { getById, getRoster } from "@/lib/team-orders";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AdminManualOrderForm } from "@/components/admin-manual-order-form";
import { canAccess, getAdminSession } from "@/lib/admin-auth";

export const metadata: Metadata = { title: "New Manual Order", robots: { index: false } };

export default async function NewManualTeamOrderPage({searchParams}:{searchParams:Promise<{reorder?:string; deposit?:string}>}) {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (!canAccess(session.role, "/admin/team-order/new")) redirect("/admin");

  const {reorder, deposit}=await searchParams;
  if (deposit && !reorder) {
    const gate = await requireApiRole("money");
    if (!gate.ok) redirect("/admin");
    const [request] = await getDb().select({
      id: designRequests.id, team: designRequests.teamName, email: designRequests.contactEmail,
      ref: designRequests.reference, name: designRequests.contactName, revision: sql<string>`xmin::text`,
    }).from(designRequests).where(eq(designRequests.reference, deposit.trim().toUpperCase())).limit(1);
    if (!request) return <Link href="/admin/team-order/new">Design request not found. Return to manual orders.</Link>;
    async function saveDraft(payload: unknown) {
      "use server";
      const staff = await requireApiRole("money");
      if (!staff.ok) return { error: "Sign in with invoicing access." };
      if (!payload || typeof payload !== "object" || !("mode" in payload) || payload.mode !== "deposit") {
        return { error: "Choose the deposit workflow." };
      }
      let result;
      try {
        result = await createManualTeamOrder(payload, staff.session.name);
      } catch {
        return { error: "Check the current order and reload the design before retrying. The request may have changed." };
      }
      if (!result.ok) return { error: result.error };
      redirect("/admin/team-order/" + result.id);
    }
    return <DepositForm request={request} saveDraft={saveDraft}/>;
  }
  if(reorder && !z.uuid().safeParse(reorder).success) notFound();
  const source=reorder?await getById(reorder):null;
  if(reorder && (!source || source.status==="cancelled")) notFound();
  const roster=source?await getRoster(source.id):[];
  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10">
      <Link href="/admin/team-orders" className="text-sm text-brand hover:underline">← Team orders</Link>
      <header className="mt-3 mb-7">
        <p className="text-xs display uppercase tracking-[0.18em] text-brand">Operations</p>
        <h1 className="display text-3xl sm:text-4xl text-foreground mt-1">{source ? "Reorder "+source.reference : "Enter a manual order"}</h1>
        <p className="mt-2 max-w-2xl text-muted">Use this only when the order came through text, phone, email, or another path that bypassed the normal website workflow.</p>
      </header>
      {!source && <form className="mb-6 rounded-xl border border-line bg-steel p-5 space-y-3" action="/admin/team-order/new">
        <h2 className="display text-xl">Save a jersey draft before deposit</h2>
        <p>Standard baseball jerseys with a roster and current proofs. No email or production on save.</p>
        <input name="deposit" placeholder="DR reference" aria-label="Design reference" required className="bg-ink p-2 mr-3"/>
        <button className="text-brand">Open deposit draft</button>
      </form>}
      <AdminManualOrderForm source={source?{
        id:source.id, reference:source.reference, teamName:source.teamName, contactName:source.contactName,
        contactEmail:source.contactEmail, contactPhone:source.contactPhone??"", sport:source.sport??"",
        items:source.items??[], localPickup:source.localPickup, players:roster.length,
        hasArt:!!(source.designRequestId||source.approvedDesignUrl)
      }:undefined}/>
    </div>
  );
}
