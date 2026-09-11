import { z } from "zod";
import { CLAIM_REPORT_WINDOW_DAYS } from "@/lib/customer-policy";
import { ISSUE_POLICY_VERSION, LEGACY_ISSUE_POLICY_VERSION, type OrderIssueSubmission } from "@/lib/order-issue-policy";

const short = z.string().trim().max(160);
const optionalText = (max: number) => z.string().trim().max(max).optional().transform((value) => value || undefined);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid calendar date.")
  .refine((value) => !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value, "Use a valid calendar date.");

// Keep the legacy field order and normalization stable: its serialized output
// is part of the idempotency hash for forms already open or already submitted.
const legacyFields = {
  submissionId: z.uuid(),
  contactName: short.min(2),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  phone: optionalText(40),
  orderReference: z.string().trim().min(3).max(80).toUpperCase(),
  teamName: optionalText(160),
  receivedDate: z.union([date, z.literal("")]),
  deliveryNotReceived: z.boolean().optional().default(false),
  firstReportedDate: z.union([date, z.literal("")]).optional().transform((value) => value || undefined),
  priorContactDetails: optionalText(2000),
  category: z.enum(["manufacturing", "proof_mismatch", "color", "sizing", "missing", "shipping", "other"]),
  description: z.string().trim().min(20, "Please describe what happened in at least 20 characters.").max(5000),
  affectedItems: z.array(z.object({
    piece: short.min(2), playerName: optionalText(120), playerNumber: optionalText(30), size: optionalText(60),
    quantity: z.number().int().min(1).max(1000), expected: z.string().trim().min(2).max(1000), received: z.string().trim().min(2).max(1000),
  })).min(1).max(40),
  proofComparison: z.enum(["matches", "differs", "not_sure", "not_seen"]),
  condition: z.enum(["new", "worn", "washed", "altered"]),
  photoUnavailableReason: optionalText(2000),
  requestedResolution: z.string().trim().min(2).max(1500),
  signature: short.min(2),
  acknowledgments: z.object({ accuracy: z.literal(true), proofPolicy: z.literal(true), reportingWindow: z.literal(true), reviewProcess: z.literal(true) }),
  policyVersion: z.literal(LEGACY_ISSUE_POLICY_VERSION),
};

const conciseFields = {
  ...legacyFields,
  receivedDate: z.union([date, z.literal("")]).optional().transform((value) => value || undefined),
  deliveryNotReceived: z.boolean().optional(),
  affectedItems: z.array(z.object({
    piece: short.min(2), playerName: optionalText(120), playerNumber: optionalText(30), size: optionalText(60),
    quantity: z.number().int().min(1).max(1000), expected: optionalText(1000), received: optionalText(1000),
  })).min(1).max(40),
  condition: z.union([z.enum(["new", "worn", "washed", "altered"]), z.literal("")]).optional().transform((value) => value || undefined),
  requestedResolution: optionalText(1500),
  acknowledgments: z.object({ accuracy: z.literal(true), reviewProcess: z.literal(true) }),
  policyVersion: z.literal(ISSUE_POLICY_VERSION),
  acceptedChangeDetails: optionalText(2000),
};

export const issueSubmissionSchema = z.discriminatedUnion("policyVersion", [
  z.object(legacyFields),
  z.object(conciseFields),
]).superRefine((value, context) => {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  if (value.policyVersion === LEGACY_ISSUE_POLICY_VERSION && !value.receivedDate && !(value.category === "shipping" && value.deliveryNotReceived)) {
    context.addIssue({ code: "custom", path: ["receivedDate"], message: "Enter the date you received the order, or mark a shipping issue as not received." });
  }
  if (value.deliveryNotReceived && value.category !== "shipping") {
    context.addIssue({ code: "custom", path: ["deliveryNotReceived"], message: "Choose a shipping issue to report a package that has not arrived." });
  }
  for (const key of ["receivedDate", "firstReportedDate"] as const) {
    if (value[key] && value[key] > today) context.addIssue({ code: "custom", path: [key], message: "This date cannot be in the future." });
  }
  if (value.firstReportedDate && (value.priorContactDetails?.length ?? 0) < 10) {
    context.addIssue({ code: "custom", path: ["priorContactDetails"], message: "Tell us how you reported this earlier so we can find the message." });
  }
});

export const ISSUE_STATUSES = ["new", "reviewing", "needs_information", "resolved", "not_covered"] as const;
export const issueReviewSchema = z.object({ status: z.enum(ISSUE_STATUSES), internalNotes: z.string().trim().max(10000) });

/** Flags guide staff, not automatic claim decisions. Earlier reports and
 * customer dates remain allegations until staff checks the original record. */
export function issueReviewFlags(submission: OrderIssueSubmission, recordedDelivery?: Date | string | null, now = new Date()): string[] {
  const flags: string[] = [];
  const delivery = recordedDelivery ? new Date(recordedDelivery) : null;
  const hasRecordedDelivery = delivery && !Number.isNaN(delivery.getTime());
  const day = (value: Date) => value.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const startDate = hasRecordedDelivery ? day(delivery) : submission.deliveryNotReceived ? null : submission.receivedDate || null;
  if (submission.deliveryNotReceived) flags.push("Customer reports the package was not received; investigate the carrier record before deciding the reporting window.");
  if (!hasRecordedDelivery) flags.push(startDate
    ? "Delivery date supplied by customer; verify the delivery or pickup record."
    : "No confirmed delivery or pickup date; the reporting window cannot yet be assessed.");
  // This is a preliminary calendar-day flag, not a denial. Comparing local
  // dates avoids a hardcoded daylight-saving offset and time-of-day cutoffs.
  const elapsedDays = startDate ? (Date.parse(`${day(now)}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000 : null;
  if (elapsedDays !== null && elapsedDays > CLAIM_REPORT_WINDOW_DAYS) {
    flags.push(submission.firstReportedDate
      ? "Preliminary calendar-day check: form completed after the reporting window; verify the recorded deadline and earlier text or email before deciding timeliness."
      : `Preliminary calendar-day check: may be outside the ${CLAIM_REPORT_WINDOW_DAYS}-day reporting window; verify the recorded deadline before deciding coverage.`);
  }
  if (submission.firstReportedDate) flags.push(`Customer reports earlier contact on ${submission.firstReportedDate}; verify message history.`);
  if (submission.proofComparison === "matches") flags.push("Customer says the item matches approved information; distinguish approved choices from manufacturing defects.");
  if (["not_sure", "not_seen"].includes(submission.proofComparison)) flags.push("Customer needs help comparing the approved proof or final order.");
  if (submission.condition && submission.condition !== "new") flags.push(`Item condition: ${submission.condition}. Check whether the issue existed on arrival.`);
  if (submission.acceptedChangeDetails) flags.push("Customer reports a later accepted change; verify acceptance in the original SMS or email before treating the change as approved.");
  if (submission.category === "color") flags.push("Compare neutral-light photos: normal shade variation versus wrong color or major same-batch inconsistency.");
  if (submission.photoUnavailableReason) flags.push("Some photo evidence unavailable; see customer's explanation.");
  return flags;
}
