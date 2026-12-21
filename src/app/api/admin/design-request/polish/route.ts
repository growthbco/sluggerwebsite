import { reviewCustomerDraft } from "@/lib/review-customer-draft";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  return reviewCustomerDraft(request, "design");
}
