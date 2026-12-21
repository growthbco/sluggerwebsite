import { z } from "zod";
import { requireApiRole } from "@/lib/admin-auth";
import { needsTextReview } from "@/lib/customer-text-review";
import { polishText } from "@/lib/polish-text";

export const runtime = "nodejs";
export const maxDuration = 60;

const draft = z.strictObject({ text: z.string().trim().min(1).max(1500) });
const respond = (data: { suggestion: string } | { error: string }, status: number) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

// Designers can review their own draft without access to customer or order records.
export async function POST(request: Request) {
  const gate = await requireApiRole("conversations");
  if (!gate.ok) {
    return respond({ error: gate.status === 401 ? "Sign in to review a text." : "Access denied." }, gate.status);
  }
  if (!needsTextReview(gate.session)) return respond({ error: "Text review is off for this account." }, 403);
  const input = draft.safeParse(await request.json().catch(() => null));
  if (!input.success) return respond({ error: "Enter a text of 1 to 1,500 characters." }, 400);

  const suggestion = await polishText(input.data.text).catch(() => null);
  if (!suggestion) {
    return respond({ error: "Couldn’t verify a rewrite. Review your original text or try again. Nothing was sent." }, 503);
  }
  return respond({ suggestion }, 200);
}
