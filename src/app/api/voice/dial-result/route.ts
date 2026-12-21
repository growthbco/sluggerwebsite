import { getDb } from "@/db";
import { callDialResults } from "@/db/schema";
import { callPhone, unsuccessful } from "@/lib/call-state";
import { validTwilioSignature, formParams } from "@/lib/twilio-webhook";

export async function POST(req: Request) {
  const url = (process.env.NEXT_PUBLIC_SITE_URL || "https://sluggerathletics.com") + "/api/voice/dial-result";
  const params = await formParams(req);
  if (!validTwilioSignature(url, params, req.headers.get("x-twilio-signature"))) {
    return new Response("Forbidden", { status: 403 });
  }
  const phone = callPhone(params.From);
  const status = params.DialCallStatus;
  const sid = params.CallSid;
  if (phone && /^CA[0-9a-f]{32}$/i.test(sid) && (unsuccessful.includes(status) || status === "completed")) {
    try {
      await getDb().insert(callDialResults).values({ sid, phone, status }).onConflictDoNothing();
    } catch {
      console.error("[voice] Could not persist inbound dial result");
    }
  }
  // No further routing after the dial attempt.
  return new Response("<Response><Hangup/></Response>", { headers: { "Content-Type": "text/xml" } });
}
