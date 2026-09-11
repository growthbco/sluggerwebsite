import type { Metadata } from "next";
import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { dbEnabled, getDb } from "@/db";
import { orderIssueReports } from "@/db/order-issues-schema";
import { canAccessApi, getAdminSession } from "@/lib/admin-auth";
import { getIssueAcknowledgments, ISSUE_CATEGORIES } from "@/lib/order-issue-policy";
import { itemLabel } from "@/lib/order-items";
import { AdminPageHeader } from "@/components/admin-page-header";
import { AdminOrderIssueReview } from "@/components/admin-order-issue-review";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Order Issue Review", robots: { index: false, follow: false } };

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function text(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

function date(value: Date | string | null | undefined): string {
  if (!value) return "Not recorded";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "Not recorded" : parsed.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function safeImageUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt className="text-xs uppercase tracking-wide text-muted">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm text-foreground">{children || "Not provided"}</dd></div>;
}

function RecordedDetails({ value }: { value: unknown }) {
  if (Array.isArray(value)) return <div className="space-y-3">{value.map((entry, index) => <div key={index} className="border-l border-line pl-3"><RecordedDetails value={entry} /></div>)}</div>;
  if (value && typeof value === "object") return <dl className="grid gap-3 sm:grid-cols-2">{Object.entries(record(value)).map(([key, entry]) => <div key={key}><dt className="text-xs text-muted">{key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ")}</dt><dd className="mt-1 break-words text-sm text-foreground"><RecordedDetails value={entry} /></dd></div>)}</dl>;
  if (typeof value === "boolean") return <>{value ? "Yes" : "No"}</>;
  return <>{value == null || value === "" ? "Not recorded" : String(value)}</>;
}

export default async function AdminOrderIssuePage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (!canAccessApi(session.role, "customer")) redirect("/admin");
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  if (!dbEnabled()) return <div className="p-6 text-muted">Order issue reviews are unavailable until the database is configured.</div>;
  const [report] = await getDb().select().from(orderIssueReports).where(eq(orderIssueReports.id, id)).limit(1);
  if (!report) notFound();
  const submission = report.submission;
  const snapshot = record(report.orderSnapshot);
  const approvedDesigns = Array.isArray(snapshot.approvedDesigns) ? snapshot.approvedDesigns.map(record).flatMap((proof) => {
    const url = safeImageUrl(proof.url);
    return url ? [{ url, label: text(proof.label) || "Approved design" }] : [];
  }) : [];
  const roster = Array.isArray(snapshot.roster) ? snapshot.roster.map(record) : [];
  const storeItems = Array.isArray(snapshot.items) ? snapshot.items.map(record) : [];
  const orderPath = typeof snapshot.adminPath === "string" && /^\/admin\/(team-order|order)\/[0-9a-f-]+$/i.test(snapshot.adminPath) ? snapshot.adminPath : null;
  const acknowledgments = report.acknowledgmentCopy ?? getIssueAcknowledgments(report.policyVersion);
  const comparisonLabels = { matches: "Matches the approved proof / order selection", differs: "Differs from the approved proof / order selection", not_sure: "Customer is unsure", not_seen: "Customer has not seen the approved proof" };
  const conditionLabels = { new: "Unworn and unwashed", worn: "Worn", washed: "Washed", altered: "Altered or decorated further" };

  return (
    <div className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
      <Link href="/admin/order-issues" className="mb-4 inline-flex min-h-11 items-center text-sm text-brand hover:underline">‹ All order issue reviews</Link>
      <AdminPageHeader eyebrow="Customer care" title={report.reference}>
        {orderPath && <Link href={orderPath} className="inline-flex min-h-11 items-center rounded border border-brand/50 px-4 display text-sm text-brand hover:bg-brand/10">Open {report.orderReference}</Link>}
      </AdminPageHeader>
      <div className="mb-6 rounded-xl border border-brand/30 bg-brand/[0.06] p-4 text-sm text-muted">
        Received {date(report.submittedAt)} · Order <span className="text-foreground">{report.orderReference}</span>
        <p className="mt-1">This is the customer&apos;s report. Confirm the order match and compare their photos with the recorded proof and order details before deciding coverage.</p>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          {report.reviewFlags.length > 0 && (
            <section className="rounded-xl border border-amber-400/30 bg-amber-400/[0.05] p-5">
              <h2 className="display text-lg text-foreground">Items to check</h2>
              <p className="mt-1 text-sm text-muted">Preliminary review flags; these do not automatically deny a claim.</p>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-amber-200">{report.reviewFlags.map((flag, index) => <li key={index}>{flag}</li>)}</ul>
            </section>
          )}

          <section className="rounded-xl border border-line bg-steel p-5 sm:p-6">
            <h2 className="display text-xl text-foreground">Customer report</h2>
            <dl className="mt-5 grid gap-5 sm:grid-cols-2">
              <Field label="Contact">{report.contactName}</Field>
              <Field label="Team">{report.teamName}</Field>
              <Field label="Email">{report.email}</Field>
              <Field label="Phone">{submission.phone}</Field>
              <Field label="Issue">{ISSUE_CATEGORIES.find((category) => category.value === submission.category)?.label ?? submission.category}</Field>
              {submission.condition && <Field label="Condition">{conditionLabels[submission.condition]}</Field>}
              <Field label="Received date (customer reported)">{submission.deliveryNotReceived ? "Package not received; delivery date not provided" : submission.receivedDate}</Field>
              {submission.firstReportedDate && <Field label="Earlier report date">{submission.firstReportedDate}</Field>}
              <Field label="Proof comparison">{comparisonLabels[submission.proofComparison]}</Field>
              {submission.requestedResolution && <Field label="Requested resolution">{submission.requestedResolution}</Field>}
            </dl>
            <dl className="mt-5 space-y-5 border-t border-line pt-5">
              <Field label="What happened">{submission.description}</Field>
              {submission.acceptedChangeDetails && <div className="rounded-lg border border-amber-400/30 bg-amber-400/[0.05] p-4"><Field label="Later change reported by customer">{submission.acceptedChangeDetails}</Field><p className="mt-2 text-sm text-amber-200">Verify the original SMS or email and Slugger&apos;s acceptance before treating this as an approved change.</p></div>}
              {submission.priorContactDetails && <Field label="Earlier contact details">{submission.priorContactDetails}</Field>}
              {submission.photoUnavailableReason && <Field label="Why photos are unavailable">{submission.photoUnavailableReason}</Field>}
            </dl>
          </section>

          <section className="rounded-xl border border-line bg-steel p-5 sm:p-6">
            <h2 className="display text-xl text-foreground">Affected pieces</h2>
            <div className="mt-4 space-y-4">
              {submission.affectedItems.map((item, index) => (
                <article key={index} className="rounded-lg border border-line bg-background/30 p-4">
                  <h3 className="display text-lg text-foreground">{item.piece} <span className="text-sm text-muted">· {item.quantity} {item.quantity === 1 ? "piece" : "pieces"}</span></h3>
                  <p className="mt-1 text-sm text-muted">{[item.playerName, item.playerNumber ? `#${item.playerNumber}` : "", item.size ? `Size: ${item.size}` : ""].filter(Boolean).join(" · ") || "No player or size specified"}</p>
                  {(item.expected || item.received) && <dl className="mt-4 grid gap-4 sm:grid-cols-2">{item.expected && <Field label="Expected / ordered">{item.expected}</Field>}{item.received && <Field label="Received / issue">{item.received}</Field>}</dl>}
                </article>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-line bg-steel p-5 sm:p-6">
            <h2 className="display text-xl text-foreground">Submitted photos</h2>
            <p className="mt-1 text-sm text-muted">Evidence is available only to authorized staff. Open a photo to inspect it at full size.</p>
            {report.photos.length ? <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
              {report.photos.map((photo, index) => {
                const photoUrl = `/api/admin/order-issues/${report.id}/photos/${encodeURIComponent(photo.id)}`;
                return <a key={photo.id} href={photoUrl} target="_blank" rel="noopener noreferrer" className="overflow-hidden rounded-lg border border-line hover:border-brand/60">
                  {photo.contentType.startsWith("image/") ? <Image src={photoUrl} alt={`Customer evidence photo ${index + 1}`} width={640} height={640} unoptimized className="aspect-square w-full object-contain bg-background" /> : <div className="flex aspect-square items-center justify-center bg-background text-sm text-muted">View attachment</div>}
                  <span className="block px-3 py-2 text-sm text-brand">Photo {index + 1} ↗</span>
                </a>;
              })}
            </div> : <p className="mt-4 text-sm text-muted">No photos submitted. Review the customer&apos;s explanation and request evidence if needed.</p>}
          </section>

          <section className="rounded-xl border border-line bg-steel p-5 sm:p-6">
            <h2 className="display text-xl text-foreground">Order record at submission</h2>
            <p className="mt-1 text-sm text-muted">Saved for staff comparison. The customer&apos;s statements above do not change the approved order.</p>
            {report.orderSnapshot ? <>
              <dl className="mt-5 grid gap-4 sm:grid-cols-2"><Field label="Recorded final delivery / pickup">{date(text(snapshot.deliveredAt))}</Field><Field label="Proof approved">{date(text(snapshot.approvedAt))}</Field></dl>
              {approvedDesigns.length > 0 && <div className="mt-5 grid gap-4 sm:grid-cols-2">{approvedDesigns.map((proof, index) => <a key={`${proof.url}-${index}`} href={proof.url} target="_blank" rel="noopener noreferrer" className="overflow-hidden rounded-lg border border-line hover:border-brand/60"><Image src={proof.url} alt={proof.label} width={800} height={600} unoptimized className="aspect-[4/3] w-full object-contain bg-background" /><span className="block px-3 py-2 text-sm text-brand">{proof.label} ↗</span></a>)}</div>}
              {!approvedDesigns.length && <p className="mt-4 text-sm text-muted">No approved proof images were available in this snapshot.</p>}
              {roster.length > 0 && <details className="mt-5 rounded-lg border border-line"><summary className="cursor-pointer px-4 py-3 display text-sm text-foreground">Recorded roster ({roster.length} entries)</summary><div className="space-y-3 border-t border-line p-4">{roster.map((row, index) => <div key={index} className="rounded border border-line p-3"><p className="text-sm text-foreground">{[text(row.playerName), text(row.playerNumber) ? `#${text(row.playerNumber)}` : "", text(row.design)].filter(Boolean).join(" · ") || `Entry ${index + 1}`}</p><ul className="mt-2 space-y-1 text-sm text-muted">{Object.keys(record(row.sizes)).length ? Object.entries(record(row.sizes)).map(([piece, size]) => <li key={piece}>{itemLabel(piece)}: {text(size) || "Not specified"}</li>) : <li>Size: {text(row.size) || "Not specified"}</li>}{row.quantity != null && <li>Quantity: {text(row.quantity)}</li>}</ul></div>)}</div></details>}
              {storeItems.length > 0 && <details className="mt-5 rounded-lg border border-line"><summary className="cursor-pointer px-4 py-3 display text-sm text-foreground">Recorded store items ({storeItems.length})</summary><div className="space-y-4 border-t border-line p-4">{storeItems.map((item, index) => <RecordedDetails key={index} value={item} />)}</div></details>}
              {snapshot.acceptedSpec != null && <details className="mt-4 rounded-lg border border-line"><summary className="cursor-pointer px-4 py-3 display text-sm text-foreground">Accepted order specifications</summary><div className="border-t border-line p-4"><RecordedDetails value={snapshot.acceptedSpec} /></div></details>}
            </> : <p className="mt-4 text-sm text-amber-200">No order was matched automatically. Verify the order reference and customer before making a coverage decision.</p>}
          </section>

          <section className="rounded-xl border border-line bg-steel p-5 sm:p-6">
            <h2 className="display text-xl text-foreground">Customer confirmation</h2>
            <dl className="mt-5 grid gap-4 sm:grid-cols-2"><Field label="Signed name">{submission.signature}</Field><Field label="Submitted">{date(report.submittedAt)}</Field><Field label="Policy version">{report.policyVersion}</Field><Field label="Submission ID">{submission.submissionId}</Field></dl>
            <ul className="mt-5 space-y-3 border-t border-line pt-5">{Object.entries(acknowledgments).map(([key, wording]) => <li key={key} className="flex gap-3 text-sm"><span className={submission.acknowledgments[key as keyof typeof submission.acknowledgments] ? "text-emerald-300" : "text-amber-300"}>{submission.acknowledgments[key as keyof typeof submission.acknowledgments] ? "✓" : "—"}</span><span className="text-muted">{wording}</span></li>)}</ul>
          </section>
        </div>

        <aside className="space-y-4 xl:sticky xl:top-6">
          <AdminOrderIssueReview id={report.id} initialStatus={report.status} initialNotes={report.internalNotes} discordNotified={Boolean(report.discordNotifiedAt)} />
          <dl className="space-y-4 rounded-xl border border-line bg-steel p-5"><Field label="Last staff review">{date(report.reviewedAt)}</Field><Field label="Reviewed by">{report.reviewedBy}</Field><Field label="Discord notification">{report.discordNotifiedAt ? date(report.discordNotifiedAt) : "Pending"}</Field></dl>
        </aside>
      </div>
    </div>
  );
}
