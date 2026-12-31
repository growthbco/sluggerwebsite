import { NextRequest, NextResponse } from "next/server";
import { authorize, connected, credentials, MailError } from "@/lib/gmail/session";
import { archiveCandidates } from "@/lib/design-cleanup";
import { checkCompleted } from "@/lib/design-cleanup-checks";

export const runtime = "nodejs";
export const maxDuration = 60;
const json = (data: object, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

// The Gmail grant is scoped to /api/admin/gmail and an owner session. Run
// during an authenticated dashboard visit, never in a blind background cron.
// Do not accept IDs from clients or persist credentials or mailbox data.
export async function POST(req: NextRequest) {
  if (process.env.VERCEL_ENV !== "production") return json({ paused: true });
  try {
    const { cfg, binding } = authorize(req);
    if (!cfg || !connected(req, { cfg, binding })) return json({ connect: true });
    const candidates = await archiveCandidates();
    if (!candidates.length) return json({ archived: 0 });
    const auth = await credentials(req, { cfg, binding });
    // Bound provider requests and rotate through large queues even if the
    // oldest requests are held for outside messages.
    const start = (Math.floor(Date.now() / 86_400_000) * 3) % candidates.length;
    const batch = candidates.slice(start).concat(candidates.slice(0,start)).slice(0,3);
    const summary = await checkCompleted(batch, auth.access);
    const res = json(summary);
    auth.update(res);
    return res;
  } catch (err) {
    if (err instanceof MailError) return json({ connect: true }, err.status);
    return json({ paused: true }, 503);
  }
}
