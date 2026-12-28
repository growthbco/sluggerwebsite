import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { and, desc, isNotNull, isNull, sql } from "drizzle-orm";
import { QueueShell } from "@/components/queue-shell";
import {
  AdminDesignRequestWorkspace,
  type AdminDesignRequestListItem,
} from "@/components/design-queue";
import { dbEnabled, getDb } from "@/db";
import { designRequests, teamOrders } from "@/db/schema";
import { adminEnabled, canAccess, getAdminSession } from "@/lib/admin-auth";
import { loadDesignerSchedules } from "@/lib/designer-schedule-store";
import { profileSubmissions, PROFILE_CAMPAIGN } from "@/lib/business-profile";
import { designNeedsAction } from "@/lib/design-requests";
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
  const [designs, linkedOrders, assignments] = await Promise.all([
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
      })
      .from(teamOrders)
      .where(and(isNotNull(teamOrders.designRequestId), isNull(teamOrders.archivedAt)))
      .orderBy(desc(teamOrders.updatedAt)),
    loadAssignments("email", session),
  ]);

  const restricted = session.role === "designer";
  const now = new Date();
  const profileOnly = !restricted && (await searchParams)?.source === PROFILE_CAMPAIGN;
  const report = profileOnly ? profileSubmissions(designs, now) : null;
  const visibleDesigns = report?.matches ?? designs;
  const schedules = await loadDesignerSchedules({ designRequestIds: visibleDesigns.map(design => design.id) }).catch(() => null);
  const orderByDesign = new Map<string, (typeof linkedOrders)[number]>();
  for (const order of linkedOrders) {
    if (order.designRequestId && !orderByDesign.has(order.designRequestId)) {
      orderByDesign.set(order.designRequestId, order);
    }
  }

  const items: AdminDesignRequestListItem[] = visibleDesigns.map((design) => {
    const linkedOrder = orderByDesign.get(design.id);
    const message = design.lastMessage;
    const change = design.lastChange;
    const changeNote = change?.generalNote?.trim() || change?.annotations?.[0]?.note;
    return {
      id: design.id,
      reference: design.reference,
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
      needsAction: designNeedsAction(design),
      linkedOrder: linkedOrder
        ? { id: linkedOrder.id, reference: linkedOrder.reference, status: linkedOrder.status }
        : null,
    };
  });

  return (
    <QueueShell page="designs">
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
