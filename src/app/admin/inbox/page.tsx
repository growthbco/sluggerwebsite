import { redirect } from "next/navigation";
import { getAdminSession, canAccessApi } from "@/lib/admin-auth";
import { MarkStaffDevice } from "@/components/mark-staff-device";
import { TeamInbox } from "@/components/team-inbox";
import { dbEnabled } from "@/db";

export const metadata = { title: "Inbox", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function InboxPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (!canAccessApi(session.role, "money")) redirect("/admin");
  if (!dbEnabled()) return <p className="p-5">The order database is unavailable.</p>;
  return <><MarkStaffDevice /><TeamInbox sender={session.name} showGmail={session.role === "owner"} /></>;
}
