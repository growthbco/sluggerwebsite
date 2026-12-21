"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type SummaryState = {
  threadId?: string | null;
  discordUrl?: string | null;
  sourceUpdatedAt: string;
  botConfigured: boolean;
  storageReady: boolean;
  sync: { messageId?: string | null; pinned: boolean; syncedAt?: string; sourceUpdatedAt?: string | null; lastError?: string | null; needsReconciliation: boolean } | null;
  preview: { embeds: Array<{ title?: string; description?: string; fields?: Array<{ name: string; value: string }> }> };
};

export function AdminDiscordSummary({ teamOrderId, designRequestId }: { teamOrderId?: string; designRequestId?: string }) {
  const router = useRouter();
  const [state, setState] = useState<SummaryState | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [loadError, setLoadError] = useState("");
  const query = teamOrderId ? `teamOrderId=${encodeURIComponent(teamOrderId)}` : `designRequestId=${encodeURIComponent(designRequestId ?? "")}`;
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/admin/discord-summary?${query}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => { if (!response.ok) throw new Error("Could not load Discord summary status."); return response.json(); })
      .then((data: SummaryState) => { setState(data); setLoadError(""); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : "Could not load summary."); });
    return () => controller.abort();
  }, [query]);

  async function refresh() {
    if (busy) return;
    setBusy(true); setNotice("");
    try {
      const response = await fetch("/api/admin/discord-summary", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ teamOrderId, designRequestId }) });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || (result.reason === "refresh_in_progress" ? "A refresh is already running. Check again shortly." : "Discord was not fully updated. Check the status below before relying on its summary."));
      setNotice("Pinned summaries updated quietly. No customer message or production alert was sent.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not refresh Discord."); }
    finally {
      try {
        const response = await fetch(`/api/admin/discord-summary?${query}`, { cache: "no-store" });
        if (response.ok) { setState(await response.json()); setLoadError(""); }
        else setLoadError("Could not check the latest sync status.");
      } catch { setLoadError("Could not check the latest sync status."); }
      router.refresh();
      setBusy(false);
    }
  }

  const synced = state?.sync?.syncedAt;
  const current = Boolean(synced && state?.sync?.sourceUpdatedAt && state.sync.pinned && !state.sync.lastError && !state.sync.needsReconciliation && new Date(state.sync.sourceUpdatedAt).getTime() >= new Date(state.sourceUpdatedAt).getTime());
  const unavailable = Boolean(loadError) || !state?.botConfigured || !state.storageReady || !state.threadId || state.sync?.needsReconciliation;
  return <section id="discord-summary" className="bg-steel border border-line rounded-xl p-5 scroll-mt-24" aria-label="Discord current summary">
    <h2 className="display text-lg text-foreground">Discord current summary</h2>
    <p className="text-sm text-muted mt-1">One pinned summary per request/order, updated from the website. Refresh does not change the order, invoice, or customer approval.</p>
    <p className="mt-3 text-sm" role="status">{loadError || (!state ? "Checking Discord summary…" : !state.botConfigured ? "Discord bot is not configured." : !state.storageReady ? "Summary storage needs the deployment migration." : !state.threadId ? "No Discord thread linked yet." : state.sync?.needsReconciliation ? "A previous send needs staff reconciliation; automatic reposting is paused to avoid duplicates." : current ? "Last sync confirmed; no newer order changes recorded." : synced ? "Summary needs a refresh or pin repair." : "No pinned summary published yet.")}</p>
    {synced ? <p className="text-xs text-muted mt-1">Last successful sync / pin confirmation: {new Date(synced).toLocaleString("en-US", { timeZone: "America/New_York" })} ET</p> : null}
    <div className="flex flex-wrap items-center gap-3 mt-3">
      <button type="button" onClick={refresh} disabled={busy || Boolean(unavailable)} className="bg-gold text-black px-4 py-2 rounded display disabled:opacity-50">{busy ? "Updating Discord…" : "Refresh pinned summary"}</button>
      {state?.discordUrl ? <a className="text-sm underline text-gold" href={state.discordUrl} target="_blank" rel="noopener noreferrer">Open Discord thread</a> : null}
    </div>
    {notice ? <p className="text-sm mt-3" role="status">{notice}</p> : null}
    {state ? <details className="mt-4"><summary className="cursor-pointer text-sm text-gold">Preview current summary</summary>
      <div className="mt-3 space-y-4 text-sm">{state.preview.embeds.map((embed, index) => <div key={index}>
        {embed.title ? <h3 className="font-bold">{embed.title}</h3> : null}
        {embed.description ? <p className="whitespace-pre-wrap break-words mt-2">{embed.description}</p> : null}
        {embed.fields?.map((field, fieldIndex) => <div key={fieldIndex} className="mt-3"><h4 className="font-semibold">{field.name}</h4><p className="whitespace-pre-wrap break-words">{field.value}</p></div>)}
      </div>)}</div>
    </details> : null}
  </section>;
}
