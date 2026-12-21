"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import type { WorkspaceOrder } from "@/lib/workspace-orders";
import { AdminPageHeader } from "./admin-page-header";

const stages = {
  draft:"Draft", collecting:"Collecting sizes", submitted:"Submitted", quoted:"Quoted",
  in_production:"In production", paid:"Paid", shipped:"Shipped", cancelled:"Cancelled",
} satisfies Record<WorkspaceOrder["status"],string>;
const money = (n:number) => (n/100).toLocaleString("en-US",{style:"currency",currency:"USD"});
const date = (s:string) => new Date(s).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});

function OrderCard({order:o, detail=false}:{order:WorkspaceOrder; detail?:boolean}) {
  const due = o.promised || o.requested;
  return <article className="border border-line bg-steel p-3 text-sm shadow-sm hover:border-brand">
    <Link prefetch={false} className="block space-y-2" href={`/admin/team-order/${o.id}`}>
      <div className="flex justify-between text-xs text-muted"><span>{o.reference}</span>
        {o.rush && <strong className="text-red-500">{o.tier === "priority" ? "Priority" : "Rush"}</strong>}</div>
      {o.artwork && /^(https?:\/\/|\/(?!\/))/.test(o.artwork) && <Image unoptimized width={290} height={145} src={o.artwork} alt="Approved artwork" className="rounded-lg w-full h-32 object-contain bg-background"/>}
      {o.approvedCount > 1 && <p className="text-xs text-brand font-semibold">{o.approvedCount} approved designs</p>}
      <div className="break-words"><h3 className="font-semibold text-base">{o.team}</h3><p className="text-muted">{o.contact}</p></div>
      {detail && <p className="font-medium">{stages[o.status]}</p>}
      <div className="border-t border-line pt-2 text-xs">
        <p>{o.quote == null ? "No saved quote" : "Quote " + money(o.quote)}</p>
        <p className={o.paid || o.deposited ? "text-green-600" : "text-muted"}>{o.paid ? "Paid in full" : o.deposited ? "Deposit received" + (o.deposit == null ? "" : " · " + money(o.deposit)) : "No payment recorded"}</p>
        {due && <p className="mt-2">{o.promised ? "Promised" : "Requested"} {date(due)}</p>}
        {detail && o.promised && o.requested && <p>Requested {date(o.requested)}</p>}
        {o.warning && <p className="mt-1 text-amber-600 font-semibold">{o.warning}</p>}
      </div>
    </Link>
    {detail && <>
      <ul className="text-xs my-3 space-y-1 text-muted">
        {Object.entries({"Order created":o.created,"Deposit":o.deposited !== o.paid ? o.deposited : undefined,"Paid":o.paid,"Shipped":o.shipped}).map(([label,at])=>at && <li key={label} className="flex justify-between">{label}<span>{date(at)}</span></li>)}
      </ul>
      <Link href={`/admin/team-order/${o.id}`} className="display text-brand">Open order →</Link>
    </>}
  </article>;
}

export function PipelineBoard({orders}:{orders:WorkspaceOrder[]}) {
  const [query,setQuery] = useState("");
  const [rush,setRush] = useState(false);
  const [stage,setStage] = useState("");
  const [riskOnly,setRiskOnly] = useState(false);
  const search = query.trim().toLowerCase();
  const results = orders.filter(o => (!rush || o.rush) && (!riskOnly || o.warning)
    && [o.team,o.reference,o.contact].some(s => s.toLowerCase().includes(search)));
  const matches = stage ? results.filter(o => o.status === stage) : results;
  const filtered = Boolean(search || stage || riskOnly || rush);
  const reset = () => { setQuery(""); setStage(""); setRiskOnly(false); setRush(false); };
  return <div className="p-4 sm:p-7">
    <AdminPageHeader eyebrow="Team orders" title="Pipeline">
      <Link className="border border-line px-4 py-2" href="/admin/team-orders">List view</Link>
      <Link className="rounded-lg bg-brand px-4 py-2 display" href="/admin/team-order/new">+ New order</Link>
    </AdminPageHeader>
    <div className="flex flex-wrap gap-4 items-center mb-5 text-sm">
      <input type="search" aria-label="Search orders" className="w-full sm:w-80 p-3 bg-steel border border-line" placeholder="Team, contact or order number" value={query} onChange={e=>setQuery(e.target.value)}/>
      <select className="bg-steel border border-line p-3" aria-label="Order stage" value={stage} onChange={e=>setStage(e.target.value)}>
        <option value="">All stages</option>
        {Object.entries(stages).map(([key,label])=><option value={key} key={key}>{label} ({results.filter(o=>o.status===key).length})</option>)}
      </select>
      <label><input type="checkbox" checked={riskOnly} onChange={e=>setRiskOnly(e.target.checked)}/> Check timeline</label>
      <label><input type="checkbox" checked={rush} onChange={e=>setRush(e.target.checked)}/> Rush or priority</label>
      {filtered && <button className="text-brand font-semibold py-2" onClick={reset}>Reset</button>}
      <span aria-live="polite" className="text-muted">{matches.length} {matches.length === 1 ? "order" : "orders"}</span>
    </div>
    {!matches.length && <p className="text-muted mb-4">No orders match this view.</p>}
    <div className="crm-board flex overflow-x-auto gap-3 pb-4 snap-x" tabIndex={0} aria-label="Orders by stage">
      {Object.entries(stages).map(([key,label])=>{
        const rows=matches.filter(o=>o.status===key);
        if (!rows.length && filtered) return null;
        return <section key={key} className={`snap-start shrink-0 ${stage ? "w-full" : "w-64"} bg-steel-2 rounded-2xl p-2`}>
          <h2 className="p-2 mb-2 flex justify-between font-semibold">{label}<span className="text-muted">{rows.length}</span></h2>
          <div className={stage ? "grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4" : "crm-lane space-y-3 max-h-[65dvh] overflow-y-auto"}>{rows.map(o=><OrderCard key={o.id} order={o}/>)}</div>
        </section>;
      })}
    </div>
  </div>;
}

export function OrderSnapshot({lookup}:{lookup:string}) {
  const [result,setResult] = useState<{lookup:string; orders:WorkspaceOrder[] | null}>();
  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/admin/order-snapshot?"+lookup,{signal:controller.signal})
      .then(async res=>{
        if (!res.ok) throw Error();
        const orders=await res.json();
        if (!controller.signal.aborted) setResult({lookup,orders});
      }).catch(()=>{if (!controller.signal.aborted) setResult({lookup,orders:null});});
    return ()=>controller.abort();
  },[lookup]);
  if (result?.lookup!==lookup) return <p className="text-muted text-sm">Loading orders…</p>;
  if (!result.orders?.length) return <p className="text-muted text-sm">{result.orders ? "No active linked order" : "Order details unavailable"}</p>;
  return <div className="space-y-3">{result.orders.map(o=><OrderCard detail key={o.id} order={o}/>)}</div>;
}
