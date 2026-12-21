import { redirect } from "next/navigation";
import { adminEnabled, canAccess, getAdminSession } from "@/lib/admin-auth";
import { dbEnabled } from "@/db";
import { workspaceOrders } from "@/lib/workspace-orders";
import { PipelineBoard } from "@/components/workspace-orders";

export const metadata = { title: "Order pipeline" };
export default async function PipelinePage() {
  if (!adminEnabled() || !dbEnabled()) redirect("/admin");
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (!canAccess(session.role, "/admin/pipeline")) redirect("/admin");
  return <PipelineBoard orders={await workspaceOrders()} />;
}
