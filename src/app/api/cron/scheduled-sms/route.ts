import { dbEnabled } from "@/db";
import { dispatchScheduledSms, schedulingEnabled } from "@/lib/scheduled-sms";
import { smsEnabled } from "@/lib/sms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Do not let a framework-generated HEAD handler trigger side effects.
export function HEAD() {
  return new Response(null, { status: 405 });
}

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== "Bearer " + secret) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!schedulingEnabled()) return Response.json({ disabled: true });
  if (!dbEnabled() || !smsEnabled()) return Response.json({ error: "Unavailable" }, { status: 503 });
  return Response.json({ processed: await dispatchScheduledSms() });
}
