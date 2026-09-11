import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { dbEnabled, getDb } from "@/db";
import { orderIssueReports } from "@/db/order-issues-schema";
import { canAccessApi, getAdminSession } from "@/lib/admin-auth";
import { AdminPageHeader } from "@/components/admin-page-header";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Order Issue Reviews", robots: { index: false, follow: false } };

const STATUSES = [
  ["new", "New"], ["reviewing", "Reviewing"], ["needs_information", "Needs information"],
  ["resolved", "Resolved"], ["not_covered", "Not covered"],
] as const;

export default async function AdminOrderIssuesPage({ searchParams }: { searchParams: Promise<{ status?: string | string[] }> }) {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (!canAccessApi(session.role, "customer")) redirect("/admin");
  const query = await searchParams;
  const status = typeof query.status === "string" && STATUSES.some(([value]) => value === query.status) ? query.status : undefined;
  if (!dbEnabled()) return <div className="p-6 text-muted">Order issue reviews are unavailable until the database is configured.</div>;
  const reports = await getDb().select({
    id: orderIssueReports.id,
    reference: orderIssueReports.reference,
    orderReference: orderIssueReports.orderReference,
    contactName: orderIssueReports.contactName,
    email: orderIssueReports.email,
    teamName: orderIssueReports.teamName,
    status: orderIssueReports.status,
    submittedAt: orderIssueReports.submittedAt,
    reviewFlags: orderIssueReports.reviewFlags,
    discordNotifiedAt: orderIssueReports.discordNotifiedAt,
  }).from(orderIssueReports).where(status ? eq(orderIssueReports.status, status) : undefined).orderBy(desc(orderIssueReports.submittedAt)).limit(100);

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6 lg:p-8">
      <AdminPageHeader eyebrow="Customer care" title="Order issue reviews">
        <Link href="/order-issue" className="inline-flex min-h-11 items-center rounded border border-brand/50 px-4 display text-sm text-brand hover:bg-brand/10">Open customer form</Link>
      </AdminPageHeader>
      <p className="mb-5 max-w-3xl text-sm text-muted">Customer reports, photos, and acknowledgments in one place. Flags guide your review; they are not coverage decisions.</p>
      <nav aria-label="Filter reports by status" className="mb-6 flex flex-wrap gap-2">
        {[["", "All"], ...STATUSES].map(([value, label]) => (
          <Link key={value} href={value ? `/admin/order-issues?status=${value}` : "/admin/order-issues"} aria-current={(status ?? "") === value ? "page" : undefined} className={`inline-flex min-h-11 items-center rounded border px-4 text-sm ${(status ?? "") === value ? "border-brand bg-brand/10 text-brand" : "border-line text-muted hover:text-foreground"}`}>{label}</Link>
        ))}
      </nav>
      {reports.length === 0 ? (
        <div className="rounded-xl border border-line bg-steel p-8 text-center">
          <h2 className="display text-xl text-foreground">No {status ? STATUSES.find(([value]) => value === status)?.[1].toLowerCase() + " " : ""}reports</h2>
          <p className="mt-2 text-sm text-muted">Submitted order issue reviews will appear here with their supporting photos.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-steel">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted"><tr><th className="px-4 py-3 font-normal">Report / order</th><th className="px-4 py-3 font-normal">Customer</th><th className="px-4 py-3 font-normal">Status</th><th className="px-4 py-3 font-normal">Received</th></tr></thead>
            <tbody className="divide-y divide-line">
              {reports.map((report) => (
                <tr key={report.id} className="align-top hover:bg-background/30">
                  <td className="px-4 py-4"><Link href={`/admin/order-issues/${report.id}`} className="display text-brand hover:underline">{report.reference}</Link><p className="mt-1 text-foreground">{report.orderReference}</p>{report.reviewFlags.length > 0 && <p className="mt-1 text-xs text-amber-300">{report.reviewFlags.length} review {report.reviewFlags.length === 1 ? "flag" : "flags"}</p>}</td>
                  <td className="px-4 py-4"><p className="text-foreground">{report.contactName}</p>{report.teamName && <p className="mt-1 text-muted">{report.teamName}</p>}<p className="mt-1 break-all text-xs text-muted">{report.email}</p></td>
                  <td className="px-4 py-4"><span className="inline-block rounded border border-line px-2 py-1 text-foreground">{STATUSES.find(([value]) => value === report.status)?.[1] ?? report.status}</span>{!report.discordNotifiedAt && <p className="mt-2 text-xs text-amber-300">Discord pending</p>}</td>
                  <td className="px-4 py-4 whitespace-nowrap text-muted">{new Date(report.submittedAt).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {reports.length === 100 && <p className="mt-3 text-xs text-muted">Showing the 100 most recent reports for this filter.</p>}
    </div>
  );
}
