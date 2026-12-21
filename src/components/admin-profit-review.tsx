import type { ProfitReview } from "@/lib/team-order-profit";

const money = (value: number) => (value / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

export function AdminProfitReview({ review: r }: { review: ProfitReview }) {
  const marginTone = r.marginCents === null ? "text-muted" : r.marginCents <= 0 ? "text-red-400" : (r.marginPct ?? 0) < 45 ? "text-foreground" : "text-emerald-500";
  return (
    <section aria-label="Profit protection" className="space-y-3 text-left text-sm whitespace-normal">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-foreground">Profit protection</h3>
        <span className="text-xs text-muted">Staff only</span>
      </div>
      {(r.requested || r.material) && <p className="text-xs text-muted">
        {[r.requested && "Requested " + r.requested, r.material].filter(Boolean).join(" · ")}
      </p>}
      <dl className="grid grid-cols-3 gap-2 rounded-lg bg-background p-3 tabular-nums">
        <div><dt className="text-xs text-muted">Garments</dt><dd className="mt-1 font-semibold break-words">{money(r.goodsCents)}</dd></div>
        <div><dt className="text-xs text-muted">Production</dt>
          <dd className="mt-1 font-semibold break-words">{r.costCents == null ? "Unknown" : money(r.costCents)}</dd>
          {r.costCents != null && <dd className="text-xs text-muted">{r.source}</dd>}</div>
        <div><dt className="text-xs text-muted">Gross margin</dt>
          <dd className={"mt-1 font-semibold break-words " + marginTone}>{r.marginCents == null ? "—" : money(r.marginCents)}</dd>
          {r.marginPct !== null && <dd className={"text-xs " + marginTone}>{r.marginPct.toFixed(1)}%</dd>}</div>
      </dl>
      {r.lines.length > 0 && <div className="space-y-1 text-xs tabular-nums">
        <div className="grid grid-cols-[minmax(0,1fr)_4rem_4rem_4rem] text-muted text-right">
          <span className="text-left">Per piece</span><span>List</span><span>Quoted</span><span>Est. cost</span>
        </div>
        {r.lines.map(l => <div key={l.key} className="grid grid-cols-[minmax(0,1fr)_4rem_4rem_4rem] border-t border-line py-1.5 text-right">
          <span className="text-left break-words">{l.quantity} × {l.label}</span>
          <span>{money(l.listCents)}</span>
          <span className={l.unitPriceCents < l.listCents ? "font-bold underline decoration-amber-500 underline-offset-4" : ""}>{money(l.unitPriceCents)}</span>
          <span>{l.unitCostCents == null ? "—" : money(l.unitCostCents)}</span>
        </div>)}
      </div>}
      <p className="text-xs leading-relaxed text-muted">
        {r.creditCents > 0 && <>Includes {money(r.creditCents)} of credit on final or full payment. </>}
        Excludes service fees, tax, shipping and paid add-ons. Estimated costs exclude duty and inbound freight.
      </p>
      {r.warnings.length > 0 && <div className="rounded-lg border border-amber-500/60 bg-amber-500/10 p-3 text-foreground">
        <p className="font-semibold">Review pricing{r.listGapCents > 0 ? " · " + money(r.listGapCents) + " below list" : ""}</p>
        <ul className="mt-1 list-disc space-y-1 pl-4 text-xs leading-relaxed">{r.warnings.map(w => <li key={w}>{w}</li>)}</ul>
      </div>}
    </section>
  );
}
