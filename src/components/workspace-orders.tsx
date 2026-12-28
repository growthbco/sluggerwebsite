"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import type { WorkspaceOrder } from "@/lib/workspace-orders";
import { AdminTeamOrderStatus } from "./admin-team-order-status";
import "./workspace-lists.css";

const stages = {
  draft:"Draft", collecting:"Collecting sizes", submitted:"Submitted", quoted:"Quoted",
  in_production:"In production", paid:"Paid", shipped:"Shipped", cancelled:"Cancelled",
} satisfies Record<WorkspaceOrder["status"],string>;
const money = (n:number) => (n/100).toLocaleString("en-US",{style:"currency",currency:"USD"});
const date = (s:string) => new Date(s).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});

// Keep all stored stages accessible individually. Group the early stages
// visually so teams can be reviewed across the five active lanes.
const lanes = [
  { title: "Design & sizes", states: ["draft", "collecting"], tone: "violet" },
  { title: "Review & payment", states: ["submitted", "quoted"], tone: "gold" },
  { title: "Production", states: ["in_production"], tone: "blue" },
  { title: "Paid", states: ["paid"], tone: "green" },
  { title: "Shipped", states: ["shipped"], tone: "green" },
  { title: "Cancelled", states: ["cancelled"], tone: "gray" },
] satisfies {title: string; states: WorkspaceOrder["status"][]; tone: string}[];

function OrderCard({order:o, detail=false}:{order:WorkspaceOrder; detail?:boolean}) {
  const due = o.promised || o.requested;
  const [failed, setFailed] = useState<string | null>(null);
  const url = o.artwork;
  const showImage = url && failed !== url && /^(https?:\/\/|\/(?!\/))/.test(url);
  return <article className="ws-order-tile">
    <Link prefetch={false} href={`/admin/team-order/${o.id}`}>
      {showImage && <Image unoptimized width={290} height={190} src={url} alt="Approved artwork"
        referrerPolicy="no-referrer" onError={() => setFailed(url)}/>}
      {!showImage && !detail && <div className="ws-no-art">
        <svg viewBox="0 0 32 32" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 4a4 4 0 0 0 8 0l5 2 5 7-5 3-2-3v15H9V13l-2 3-5-3 5-7zM9 25h14"/>
        </svg>{url ? "Preview unavailable" : "No artwork"}
      </div>}
      <h3>{o.team}</h3>
      <p>{o.reference} · {stages[o.status]}</p>
      <p>{o.contact}</p>
      {o.rush && <strong className="ws-expedited">{o.tier === "priority" ? "Priority" : "Rush"}</strong>}
      {o.approvedCount > 1 && <p className="ws-art-count">{o.approvedCount} approved designs</p>}
      <div className="ws-order-total">
        <span>{due ? <>{o.promised ? "Promised" : "Requested"} <time dateTime={due}>{date(due)}</time></> : "Quote"}</span>
        <b>{o.quote == null ? "No saved quote" : <>{due && <span className="sr-only">Quote </span>}{money(o.quote)}</>}</b>
      </div>
      {detail && o.promised && o.requested && <p>Requested {date(o.requested)}</p>}
      <p className={o.paid || o.deposited ? "ws-received" : ""}>{o.paid ? "Paid in full" : o.deposited ? "Deposit received" + (o.deposit == null ? "" : " · " + money(o.deposit)) : "No payment recorded"}</p>
      {o.warning && <p className="ws-warning">{o.warning}</p>}
      {detail && <>
        <ul className="my-3 space-y-1">
          {Object.entries({"Order created":o.created,"Deposit":o.deposited !== o.paid ? o.deposited : undefined,"Paid":o.paid,"Shipped":o.shipped}).map(([label,at])=>at && <li key={label} className="flex justify-between">{label}<span>{date(at)}</span></li>)}
        </ul>
        <span className="display text-brand">Open order →</span>
      </>}
    </Link>
    {!detail && o.editableStage && <div className="px-3.5 pb-3.5">
      <AdminTeamOrderStatus id={o.id} team={o.team} reference={o.reference} status={o.editableStage} />
    </div>}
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
  const sections = lanes.map(lane => ({
    ...lane,
    rows: matches.filter(order => lane.states.some(state => state === order.status)),
  })).filter(lane => lane.rows.length || (!filtered && lane.tone !== "gray"));
  const [compact,setCompact] = useState(false);
  return <div className="ws-list-page" data-compact={compact}>
    <div className="ws-list-title">
      <h2>Order pipeline</h2>
      <input type="search" aria-label="Search orders" className="ws-search" placeholder="Search team, contact or order" value={query} onChange={e=>setQuery(e.target.value)}/>
      <button className="ws-action" type="button" aria-pressed={compact} onClick={()=>setCompact(v=>!v)}>Compact</button>
      <Link className="ws-action" href="/admin/team-orders">List view</Link>
      <Link className="ws-action ws-add" href="/admin/team-order/new">+ New order</Link>
    </div>
    <div className="ws-list-filters">
      <select aria-label="Order stage" value={stage} onChange={e=>setStage(e.target.value)}>
        <option value="">All stages</option>
        {Object.entries(stages).map(([key,label])=><option value={key} key={key}>{label} ({results.filter(o=>o.status===key).length})</option>)}
      </select>
      <label><input type="checkbox" checked={riskOnly} onChange={e=>setRiskOnly(e.target.checked)}/> Check timeline</label>
      <label><input type="checkbox" checked={rush} onChange={e=>setRush(e.target.checked)}/> Rush or priority</label>
      {filtered && <button className="text-brand font-semibold py-2" onClick={reset}>Reset</button>}
      <span aria-live="polite">{matches.length} {matches.length === 1 ? "order" : "orders"}</span>
    </div>
    {!matches.length && <p className="text-muted">No orders match this view.</p>}
    {matches.length > 0 && <div className="ws-stage-board" role="region" tabIndex={0} aria-label="Orders by stage"
      style={{gridTemplateColumns: `repeat(${Math.min(5, sections.length)},minmax(183px,1fr))`}}>
      {sections.map(({title,tone,rows})=>
        <section key={title} className="ws-stage" data-wide={sections.length === 1 || tone === "gray"}>
          <h3><span className="ws-tag" data-tone={tone}>{stage ? stages[stage as keyof typeof stages] : title}</span><b>{rows.length}</b></h3>
          <div className="ws-tiles">{rows.map(o => <OrderCard key={o.id} order={o}/>)}</div>
        </section>)}
    </div>}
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
