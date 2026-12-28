import { redirect } from "next/navigation";
import { adminEnabled, canAccess, getAdminSession } from "@/lib/admin-auth";
import { dbEnabled } from "@/db";
import { listMarketing } from "@/lib/marketing-store";
import { MarketingQueue } from "@/components/marketing-queue";
import { saveMarketingPost } from "./actions";

export const metadata = { title: "Content queue", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function MarketingPage() {
  if (!adminEnabled()) redirect("/admin");
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (!canAccess(session.role, "/admin/marketing")) redirect("/admin");
  const entries = dbEnabled() ? await listMarketing().catch(() => null) : null;
  if (!entries)
    return (
      <section className="p-8">
        <h1 className="display">Content queue unavailable</h1>
        <p>Check the database connection and marketing posts migration, then reload.</p>
      </section>
    );
  return <MarketingQueue initial={entries} saveAction={saveMarketingPost} />;
}
