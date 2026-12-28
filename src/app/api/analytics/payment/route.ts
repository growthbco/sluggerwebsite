import { NextResponse } from "next/server";
import { getStripe } from "@/lib/stripe";
import { analyticsPayment } from "@/lib/analytics-payment";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  const origin = req.headers.get("origin");
  if (!origin || !["https://sluggerathletics.com", "https://www.sluggerathletics.com"].includes(origin)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403, headers });
  }
  try {
    const body = await req.json();
    const id = body?.sessionId;
    if (typeof id !== "string" || !/^cs_live_[A-Za-z0-9]{16,220}$/.test(id)) {
      return NextResponse.json({ payment: null }, { status: 400, headers });
    }
    const session = await getStripe().checkout.sessions.retrieve(id);
    return NextResponse.json({ payment: analyticsPayment(session) }, { headers });
  } catch {
    // No payment/session identifiers in logs or error responses.
    return NextResponse.json({ payment: null }, { status: 400, headers });
  }
}
