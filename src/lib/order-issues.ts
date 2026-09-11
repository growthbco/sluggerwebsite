import { createHash, createHmac, randomBytes } from "node:crypto";
import { and, count, desc, eq, gt, or } from "drizzle-orm";
import { getDb } from "@/db";
import { designRequests, orderItems, orders, teamOrderRoster, teamOrders } from "@/db/schema";
import { orderIssueReports } from "@/db/order-issues-schema";
import { getIssueAcknowledgments, ISSUE_CATEGORIES, type OrderIssueSubmission } from "@/lib/order-issue-policy";
import { issueReviewFlags, issueSubmissionSchema } from "@/lib/order-issue-validation";
import { discardUnclaimedIssuePhotos, storeIssuePhotos } from "@/lib/order-issue-photos";
import { postOrderIssueToDiscord } from "@/lib/order-issue-discord";

export class IssueInputError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

/** Private comparison snapshot only. A reference is not authentication, and
 * neither order existence nor proofs/roster are returned to the requester. */
async function orderEvidence(reference: string, email: string) {
  const db = getDb();
  const [teamOrder] = await db.select().from(teamOrders).where(eq(teamOrders.reference, reference)).limit(1);
  if (teamOrder) {
    const roster = await db.select({ playerName: teamOrderRoster.playerName, playerNumber: teamOrderRoster.playerNumber, size: teamOrderRoster.size, sizes: teamOrderRoster.sizes, design: teamOrderRoster.design, quantity: teamOrderRoster.quantity })
      .from(teamOrderRoster).where(eq(teamOrderRoster.teamOrderId, teamOrder.id)).orderBy(teamOrderRoster.position);
    const [design] = teamOrder.designRequestId
      ? await db.select().from(designRequests).where(eq(designRequests.id, teamOrder.designRequestId)).limit(1) : [];
    const urls = design?.approvedDesignUrls?.length ? design.approvedDesignUrls : [design?.approvedDesignUrl || teamOrder.approvedDesignUrl].filter((url): url is string => Boolean(url));
    return {
      snapshot: { kind: "team_order", id: teamOrder.id, reference, adminPath: `/admin/team-order/${teamOrder.id}`, deliveredAt: teamOrder.deliveredAt?.toISOString() ?? null,
        approvedDesigns: urls.map((url) => ({ label: design?.proofLabels?.[url] || "Approved design", url })),
        approvedAt: design?.approvedAt?.toISOString() ?? null, acceptedSpec: teamOrder.specSnapshot, roster },
      deliveredAt: teamOrder.deliveredAt,
      contactMatches: teamOrder.contactEmail.toLowerCase().trim() === email,
    };
  }
  const [order] = await db.select().from(orders).where(eq(orders.reference, reference)).limit(1);
  if (!order) return null;
  const items = await db.select({ title: orderItems.name, size: orderItems.size, customization: orderItems.customization, quantity: orderItems.quantity })
    .from(orderItems).where(eq(orderItems.orderId, order.id));
  return { snapshot: { kind: "store_order", id: order.id, reference, adminPath: `/admin/order/${order.id}`, deliveredAt: order.deliveredAt?.toISOString() ?? null, items },
    deliveredAt: order.deliveredAt, contactMatches: order.customerEmail?.toLowerCase().trim() === email };
}

export async function notifyOrderIssue(id: string): Promise<boolean> {
  const db = getDb();
  const [issue] = await db.select().from(orderIssueReports).where(eq(orderIssueReports.id, id)).limit(1);
  if (!issue) return false;
  if (issue.discordNotifiedAt) return true;
  const posted = await postOrderIssueToDiscord({
    reference: issue.reference, orderReference: issue.orderReference, teamName: issue.teamName,
    categoryLabel: ISSUE_CATEGORIES.find((category) => category.value === issue.submission.category)?.label || "Order issue",
    affectedItems: issue.submission.affectedItems.map(({ piece, quantity }) => ({ piece, quantity })),
    coverageFlags: issue.reviewFlags, photoCount: issue.photos.length,
    adminUrl: `${process.env.NEXT_PUBLIC_SITE_URL || "https://sluggerathletics.com"}/admin/order-issues/${issue.id}`,
  });
  if (posted) await db.update(orderIssueReports).set({ discordNotifiedAt: new Date() }).where(eq(orderIssueReports.id, id));
  return posted;
}

export async function submitOrderIssue(raw: unknown, files: File[], source: string) {
  const parsed = issueSubmissionSchema.safeParse(raw);
  if (!parsed.success) throw new IssueInputError(parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).slice(0, 4).join(" "));
  const submission = parsed.data as OrderIssueSubmission;
  if (files.length > 6 || files.some((file) => file.size > 1_500_000 || !["image/jpeg", "image/png", "image/webp"].includes(file.type))) {
    throw new IssueInputError("Use up to 6 JPG, PNG, or WebP photos, no more than 1.5 MB each.");
  }
  if (files.length < 2 && (submission.photoUnavailableReason?.trim().length ?? 0) < 20) {
    throw new IssueInputError("Add a full-item photo and a close-up, or explain why photos are unavailable (at least 20 characters).");
  }
  if (files.reduce((total, file) => total + file.size, 0) > 3_000_000) throw new IssueInputError("Please reduce the photos to 3 MB combined.", 413);
  const db = getDb();
  const hash = createHash("sha256").update(JSON.stringify(submission));
  for (const file of files) hash.update(Buffer.from(await file.arrayBuffer()));
  const submissionHash = hash.digest("hex");
  const [existing] = await db.select().from(orderIssueReports).where(eq(orderIssueReports.submissionId, submission.submissionId)).limit(1);
  if (existing) {
    if (existing.submissionHash !== submissionHash) throw new IssueInputError("This report was already submitted with different details. Start a new report for a separate issue.", 409);
    return { ok: true, reference: existing.reference, notificationPending: !existing.discordNotifiedAt };
  }
  if (files.length && (!process.env.BLOB_READ_WRITE_TOKEN || !process.env.ORDER_ISSUE_PHOTO_KEY?.trim())) {
    throw new IssueInputError("Photo uploads are temporarily unavailable. Please keep your photos and contact the shop.", 503);
  }

  const sourceHash = createHmac("sha256", process.env.ADMIN_PASSWORD || process.env.DATABASE_URL || "order-issue-rate-limit").update(source).digest("hex");
  const [recent] = await db.select({ total: count() }).from(orderIssueReports).where(and(
    or(eq(orderIssueReports.sourceHash, sourceHash), eq(orderIssueReports.email, submission.email)),
    gt(orderIssueReports.submittedAt, new Date(Date.now() - 15 * 60_000)),
  ));
  if (recent.total >= 5) throw new IssueInputError("Several reports were received recently. Please wait 15 minutes or contact the shop.", 429);

  const evidence = await orderEvidence(submission.orderReference, submission.email);
  const reviewFlags = issueReviewFlags(parsed.data, evidence?.deliveredAt);
  if (!evidence) reviewFlags.unshift("Order reference not matched automatically; staff must locate and verify the purchase.");
  else if (!evidence.contactMatches) reviewFlags.unshift("Submitted email differs from purchaser contact; verify parent/coach authorization before sharing order details.");
  else reviewFlags.unshift("Email matches the order record; identity is not independently verified by this form.");

  let photos;
  try { photos = await storeIssuePhotos(files, submission.submissionId); }
  catch (error) {
    console.error("Order issue photo storage failed:", error instanceof Error ? error.name : "unknown error");
    throw new IssueInputError("We couldn't save the photos. Check that they are valid images and try again; your report has not been submitted.", 503);
  }
  const reference = `OI-${randomBytes(6).toString("hex").toUpperCase()}`;
  let created: { id: string } | undefined;
  try {
    [created] = await db.insert(orderIssueReports).values({
      reference, submissionId: submission.submissionId, submissionHash,
      orderReference: submission.orderReference, contactName: submission.contactName, email: submission.email,
      teamName: submission.teamName || null, submission, photos, orderSnapshot: evidence?.snapshot ?? null,
      reviewFlags, policyVersion: submission.policyVersion, acknowledgmentCopy: getIssueAcknowledgments(submission.policyVersion), sourceHash,
    }).onConflictDoNothing({ target: orderIssueReports.submissionId }).returning({ id: orderIssueReports.id });
  } catch (error) {
    // A lost DB response can occur after commit. Recover the receipt if possible
    // and retain its photos; if the database remains unavailable, the customer's
    // retry uses the same submission ID to recover the same saved report.
    const [recovered] = await db.select().from(orderIssueReports)
      .where(eq(orderIssueReports.submissionId, submission.submissionId)).limit(1).catch(() => []);
    if (recovered?.submissionHash === submissionHash) {
      return { ok: true, reference: recovered.reference, notificationPending: !recovered.discordNotifiedAt };
    }
    throw error;
  }
  if (!created) {
    await discardUnclaimedIssuePhotos(photos);
    const [duplicate] = await db.select().from(orderIssueReports).where(eq(orderIssueReports.submissionId, submission.submissionId)).limit(1);
    if (!duplicate || duplicate.submissionHash !== submissionHash) throw new IssueInputError("This submission was already used. Please start a new report.", 409);
    return { ok: true, reference: duplicate.reference, notificationPending: !duplicate.discordNotifiedAt };
  }
  // Durable receipt first. Notification failures never turn a saved report
  // into a misleading error or force the customer to submit a duplicate.
  let notified = false;
  try { notified = await notifyOrderIssue(created.id); }
  catch { console.error("Order issue saved; Discord notification pending:", reference); }
  return { ok: true, reference, notificationPending: !notified };
}

export async function recentOrderIssues() {
  return getDb().select().from(orderIssueReports).orderBy(desc(orderIssueReports.submittedAt)).limit(100);
}
