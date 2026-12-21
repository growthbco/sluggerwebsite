import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { inArray } from "drizzle-orm";
import { adminEnabled, canAccess, getAdminSession } from "@/lib/admin-auth";
import { AdminPageHeader } from "@/components/admin-page-header";
import { getDb } from "@/db";
import { callDialResults } from "@/db/schema";
import { listRecentCalls, twilioVoiceEnabled } from "@/lib/twilio-calls";
import { consolidate } from "@/lib/call-state";
import { callContext } from "@/lib/call-context";
import { coleCallers, withColeCaller } from "@/lib/cole-caller";
import { AdminCallsList } from "@/components/admin-calls-list";

export const metadata: Metadata = { title: "Calls", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function AdminCallsPage({ searchParams }: {
  searchParams: Promise<{ pages?: string; through?: string }>;
}) {
  if (!adminEnabled()) redirect("/admin");
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (!canAccess(session.role, "/admin/calls")) redirect("/admin");

  const query = await searchParams;
  const pages = Math.min(5, Math.max(1, Math.floor(Number(query.pages)) || 1));
  const through = query.through && /^\d{4}-\d{2}-\d{2}$/.test(query.through) && Number.isFinite(Date.parse(query.through)) ? query.through : "";
  // Include the next UTC day so the entire last Eastern evening is covered.
  const utcThrough = through ? new Date(Date.parse(through) + 86400000).toISOString().slice(0, 10) : undefined;
  const enabled = twilioVoiceEnabled();
  const data = enabled ? await listRecentCalls(pages, utcThrough).catch(() => null) : null;
  const parents = new Map(data?.calls.filter(c => !c.parent_call_sid).map(c => [c.sid, c]));
  const sids = [...parents.keys()];
  const [cole, saved] = await Promise.all([
    coleCallers([...parents.values()].filter(c => c.direction === "inbound" && !c.from?.startsWith("client:")).map(c => c.sid)),
    sids.length ? Promise.resolve().then(() => getDb().select({
      sid: callDialResults.sid, status: callDialResults.status, phone: callDialResults.phone,
    }).from(callDialResults).where(inArray(callDialResults.sid, sids))).catch(() => null) : [],
  ]);
  const dialFrom = new Map(saved?.map(s => [s.sid, s.phone]));
  const rows = consolidate(data?.calls ?? [], data?.recordings ?? [], new Map(saved?.map(s => [s.sid, s.status])))
    .map(row => withColeCaller(row, parents.get(row.sid)!, cole, dialFrom.get(row.sid)));
  const callers = saved ? await callContext(rows).catch(() => null) : null;
  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-8 sm:py-14">
      <AdminPageHeader eyebrow="Menu" title="Calls" />
      <p className="mt-2 text-sm text-muted">Shop line · Eastern time. Answered means the destination connected and can include voicemail. Unverified means there is insufficient dial evidence.</p>
      <a href="/admin/follow-ups" className="mt-3 inline-block text-sm text-brand underline">Open Call Queue</a>
      <div className="mt-6">
        {!enabled ? <p>Calling is not configured.</p> : !data ?
          <p role="alert">Call history unavailable. <a className="underline" href="/admin/calls">Retry</a></p> :
          <AdminCallsList calls={rows} callers={callers} coleUnavailable={!cole} pages={pages} through={through} more={data.more}
            audioUnavailable={data.audioUnavailable} partialAudio={data.partialAudio} />}
      </div>
    </div>
  );
}
