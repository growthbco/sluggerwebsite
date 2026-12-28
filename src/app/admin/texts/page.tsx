import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { adminEnabled, canAccess, getAdminSession } from "@/lib/admin-auth";
import { AdminConversations } from "@/components/admin-conversations";
import { needsTextReview } from "@/lib/customer-text-review";

export const metadata: Metadata = {
  title: "Conversations",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

export default async function AdminTextsPage({
  searchParams,
}: {
  searchParams: Promise<{
    to?: string;
    name?: string;
    email?: string;
    tab?: string;
    open?: string;
    gmailError?: string;
  }>;
}) {
  if (!adminEnabled()) redirect("/admin");
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (!canAccess(session.role, "/admin/texts")) redirect("/admin");
  const restricted = session.role === "designer";
  const { to, name, email, tab, open, gmailError } = await searchParams;
  const showGmail = session.role === "owner";
  // ?open=<designId> deep-links an email thread (from an email alert) and
  // implies the Email tab.
  const initialTab = tab === "email" || open ? "email" : tab === "gmail" && showGmail ? "gmail" : "texts";

  return (
    <div className="crm-inbox-page mx-auto w-full max-w-[100rem] px-3 py-3 sm:px-5">
      <h1 className="sr-only">Conversations</h1>
      <div>
        <AdminConversations
          initialTab={initialTab}
          showGmail={showGmail}
          gmailError={gmailError}
          initialPhone={to}
          initialName={name}
          initialEmail={email}
          initialOpen={open}
          currentUserName={session.name}
          reviewTexts={needsTextReview(session)}
          restricted={restricted}
        />
      </div>
    </div>
  );
}
