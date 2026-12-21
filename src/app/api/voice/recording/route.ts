import { validTwilioSignature, formParams } from "@/lib/twilio-webhook";
import { coleCallers } from "@/lib/cole-caller";
import { customerNumber } from "@/lib/caller-id";

export const runtime = "nodejs";

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://sluggerathletics.com";

// Twilio tells us a call recording is ready -> drop the link in Discord so
// the call log lives with everything else.
export async function POST(req: Request) {
  const params = await formParams(req);
  if (!validTwilioSignature(`${SITE}/api/voice/recording`, params, req.headers.get("x-twilio-signature"))) {
    return new Response("Forbidden", { status: 403 });
  }
  const hook = process.env.DISCORD_ORDERS_WEBHOOK_URL || process.env.DISCORD_DESIGN_REQUESTS_WEBHOOK_URL;
  if (hook && params.RecordingUrl) {
    const dur = params.RecordingDuration ? `${params.RecordingDuration}s` : "";
    // Recording callbacks can omit From. Match Cole's signed inbound call
    // by SID, never by a recent contact, destination or transcript.
    const cole = /^CA[0-9a-f]{32}$/i.test(params.CallSid ?? "") ? await coleCallers([params.CallSid]) : null;
    const saved = cole?.get(params.CallSid);
    const from = saved ?? customerNumber(params.From, params.To);
    const label = cole?.has(params.CallSid) ? "Cole · Called from" : "from";
    void fetch(hook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "Slugger Phone",
        content: `📞 Call recording ready (${dur}) ${label} ${from ?? "Private or unavailable"}\n${params.RecordingUrl}.mp3`,
      }),
    }).catch(() => {});
  }
  return new Response("ok");
}
