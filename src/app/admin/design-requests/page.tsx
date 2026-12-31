import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { desc, eq, exists, isNotNull, sql } from "drizzle-orm";
import { DesignCleanupStatus } from "@/components/design-cleanup-status";
import { QueueShell } from "@/components/queue-shell";
import {
  AdminDesignRequestWorkspace,
  type AdminDesignRequestListItem,
} from "@/components/design-queue";
import { dbEnabled, getDb } from "@/db";
import { designRequests, teamOrderRoster, teamOrders } from "@/db/schema";
import { adminEnabled, canAccess, getAdminSession } from "@/lib/admin-auth";
import { loadDesignGroups } from "@/lib/design-cleanup";
import { loadDesignerSchedules } from "@/lib/designer-schedule-store";
import { profileSubmissions, PROFILE_CAMPAIGN } from "@/lib/business-profile";
import { designNeedsAction } from "@/lib/design-requests";
import { queueOrders, queueReview, reviewPending } from "@/lib/design-queue-state";
import { protectedProofIds } from "@/lib/proof-contact";
import { getDesignRevisionLimit } from "@/lib/design-revision-limits";
import { forThreads, loadAssignments } from "@/lib/inbox-assignments";

export const metadata: Metadata = { title: "Design Requests", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function AdminDesignRequestsPage({ searchParams }: {
  searchParams: Promise<{ source?: string | string[] }>;
}) {
  if (!adminEnabled()) {
    return <div className="mx-auto max-w-lg px-4 py-24 text-center text-muted">Set ADMIN_PASSWORD to enable the dashboard.</div>;
  }
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (!canAccess(session.role, "/admin/design-requests")) redirect("/admin");
  if (!dbEnabled()) {
    return <div className="mx-auto max-w-lg px-4 py-24 text-center text-muted">Database not configured.</div>;
  }

  const db = getDb();
  const [designs, linkedOrders, assignments, groups] = await Promise.all([
    db
      .select({
        id: designRequests.id,
        reference: designRequests.reference,
        teamName: designRequests.teamName,
        sport: designRequests.sport,
        estimatedPieces: designRequests.estimatedPieces,
        status: designRequests.status,
        contactName: designRequests.contactName,
        contactEmail: designRequests.contactEmail,
        contactPhone: designRequests.contactPhone,
        approvedAt: designRequests.approvedAt,
        proofSentAt: designRequests.proofSentAt,
        followUpsSent: designRequests.followUpsSent,
        lastFollowUpAt: designRequests.lastFollowUpAt,
        followUpSnoozedUntil: designRequests.followUpSnoozedUntil,
        revisionsUsed: designRequests.revisionsUsed,
        maxRevisions: designRequests.maxRevisions,
        neededBy: designRequests.neededBy,
        // Keep the list small. Only load the full proof set and thread on selection.
        thumbnail: sql<string | null>`coalesce(
          ${designRequests.proofReviewUrls} ->> -1,
          ${designRequests.approvedDesignUrl},
          case when coalesce(jsonb_array_length(${designRequests.supersededProofUrls}), 0) = 0
            then ${designRequests.proofImages} ->> -1 end)`,
        brief: sql<string | null>`left(${designRequests.vision}, 120)`,
        lastMessage: sql<{ from?: string; name?: string; at?: string; text?: string } | null>`${designRequests.messages} -> -1`,
        lastChange: sql<{ at?: string; generalNote?: string; annotations?: { note?: string }[] } | null>`${designRequests.changeRequests} -> -1`,
        source: designRequests.source,
        createdAt: designRequests.createdAt,
        designFeeWaivedReason: designRequests.designFeeWaivedReason,
        archivedAt: designRequests.archivedAt,
        archivedNote: designRequests.archivedNote,
        approvedDesignUrl: designRequests.approvedDesignUrl,
        galleryHidden: designRequests.galleryHidden,
        followedUpAt: designRequests.followedUpAt,
        updatedAt: designRequests.updatedAt,
      })
      .from(designRequests)
      .orderBy(desc(designRequests.updatedAt)),
    db
      .select({
        id: teamOrders.id,
        reference: teamOrders.reference,
        status: teamOrders.status,
        designRequestId: teamOrders.designRequestId,
        archivedAt: teamOrders.archivedAt,
        funded: sql<boolean>`${teamOrders.depositPaidAt} is not null or ${teamOrders.invoicePaidAt} is not null`,
        hasRoster: sql<boolean>`${exists(db.select({ id: teamOrderRoster.id }).from(teamOrderRoster)
          .where(eq(teamOrderRoster.teamOrderId, teamOrders.id)))}`,
      })
      .from(teamOrders)
      .where(isNotNull(teamOrders.designRequestId))
      .orderBy(desc(teamOrders.updatedAt)),
    loadAssignments("email", session),
    loadDesignGroups().catch(() => {
      console.error("Design cleanup checks unavailable. Keeping all requests visible.");
      return null;
    }),
  ]);

  const restricted = session.role === "designer";
  const now = new Date();
  const profileOnly = !restricted && (await searchParams)?.source === PROFILE_CAMPAIGN;
  const report = profileOnly ? profileSubmissions(designs, now) : null;
  const visibleDesigns = report?.matches ?? designs;
  const proofs = restricted ? [] : visibleDesigns.filter(design => !design.archivedAt && design.status === "proof_sent");
  // A staff mark clears the task, not the hold. Check only marked proofs for
  // a newer reply so the next inbound text or email reopens the task.
  const marked = proofs.flatMap(row => row.followedUpAt && row.proofSentAt && row.followedUpAt >= row.proofSentAt
    ? [{ ...row, proofSentAt: row.followedUpAt }] : []);
  const [schedules, protectedIds, newReplies] = await Promise.all([
    loadDesignerSchedules({ designRequestIds: visibleDesigns.map(design => design.id) }).catch(() => null),
    protectedProofIds(proofs).catch(() => null),
    protectedProofIds(marked).catch(() => null),
  ]);
  const orderByDesign = queueOrders(linkedOrders);

  const items: AdminDesignRequestListItem[] = visibleDesigns.map((design) => {
    const linkedOrder = orderByDesign.get(design.id);
    const review = restricted ? null : queueReview(design, linkedOrder, protectedIds, now);
    const message = design.lastMessage;
    const change = design.lastChange;
    const changeNote = change?.generalNote?.trim() || change?.annotations?.[0]?.note;
    return {
      id: design.id,
      reference: design.reference,
      queueGroup: groups?.get(design.id)?.group ?? "active",
      teamName: design.teamName,
      sport: design.sport,
      estimatedPieces: design.estimatedPieces,
      schedule: schedules?.get(design.id),
      thumbnail: design.thumbnail,
      preview: (changeNote && (change?.at ?? "") >= (message?.at ?? "")
        ? changeNote : message?.text?.trim() || (message ? "Attachment" : design.brief))?.slice(0, 120) || "",
      status: design.status,
      contactName: restricted ? "" : design.contactName,
      contactEmail: restricted ? "" : design.contactEmail,
      revisionsUsed: design.revisionsUsed ?? 0,
      maxRevisions: getDesignRevisionLimit(design.maxRevisions),
      neededBy: design.neededBy?.toISOString() ?? null,
      lastMessage: message
        ? { from: message.from, at: message.at, name: restricted && message.from === "client" ? "Customer" : message.name }
        : null,
      source: restricted ? null : design.source,
      archivedAt: design.archivedAt?.toISOString() ?? null,
      archivedNote: restricted ? null : design.archivedNote,
      hasApprovedDesign: Boolean(design.approvedDesignUrl),
      galleryHidden: design.galleryHidden,
      followedUpAt: design.followedUpAt?.toISOString() ?? null,
      updatedAt: design.updatedAt.toISOString(),
      review,
      needsAction: designNeedsAction(design) || reviewPending(design, review) || (review === "reply_hold" && !!newReplies?.has(design.id)),
      linkedOrder: linkedOrder && !linkedOrder.archivedAt
        ? { id: linkedOrder.id, reference: linkedOrder.reference, status: linkedOrder.status }
        : null,
    };
  });

  return (
    <QueueShell page="designs">
      {!groups && <p role="status" className="mb-3 text-sm text-muted">Activity checks are unavailable. All open requests are in Active.</p>}
      {session.role === "owner" && !profileOnly && groups &&
        [...groups.values()].some(entry => entry.ready) && <DesignCleanupStatus />}
      <AdminDesignRequestWorkspace
        items={items}
        key={profileOnly ? "google" : "all"}
        now={now.toISOString()}
        profileLast28={report?.last28}
        restricted={restricted}
        assignments={forThreads(assignments, items.map(item => item.id))}
      />
    </QueueShell>
  );
}
