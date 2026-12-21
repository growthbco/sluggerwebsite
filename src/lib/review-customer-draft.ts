import { z } from "zod";
import { requireApiRole } from "@/lib/admin-auth";
import { DESIGN_REPLY_LIMIT, needsTextReview, TEXT_LIMIT } from "@/lib/customer-text-review";
import { polishText } from "@/lib/polish-text";

const respond = (data: { suggestion: string } | { error: string }, status: number) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

// The endpoint chooses the permission and length. Only the draft is accepted,
// never a recipient, an attachment or a request to fetch customer history.
export async function reviewCustomerDraft(request: Request, kind: "sms" | "design") {
  const design = kind === "design";
  const gate = await requireApiRole(design ? "production" : "conversations");
  if (!gate.ok) {
    return respond({ error: gate.status === 401 ? "Sign in to review a message." : "Access denied." }, gate.status);
  }
  if (!needsTextReview(gate.session)) return respond({ error: "Message review is off for this account." }, 403);
  const limit = design ? DESIGN_REPLY_LIMIT : TEXT_LIMIT;
  const draft = z.strictObject({ text: z.string().trim().min(1).max(limit) });
  const input = draft.safeParse(await request.json().catch(() => null));
  if (!input.success) return respond({ error: `Enter a message of 1 to ${limit.toLocaleString("en-US")} characters.` }, 400);

  const suggestion = await polishText(input.data.text, kind).catch(() => null);
  if (!suggestion) {
    return respond({ error: "Couldn’t verify a rewrite. Review your original text or try again. Nothing was sent." }, 503);
  }
  return respond({ suggestion }, 200);
}
