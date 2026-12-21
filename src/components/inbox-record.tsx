"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useState } from "react";
import { AdminDiscordFeed } from "./admin-discord-feed";
import "./inbox-record.css";

type Proof = { url: string; label: string };
type Identity = { team: string; sport: string | null };
type Props = {
  channel: "sms" | "email";
  threadId: string;
  owner?: string | null;
  onProofs?: (images: Proof[]) => void;
  onIdentity?: (identity: Identity | null) => void;
};
type RecordData = Identity & {
  ref: string; status: string; orderId?: string; designId?: string; hasDiscord: boolean;
  promised?: string | null; requested?: string | null; quote?: number | null; deposit?: number | null;
  paid: boolean; deposited: boolean; product?: string | null; estimated?: string | null;
  groups: {name:string; count:number; sizes:{key:string; label:string; parts:{size:string; n:number}[]}[]}[];
  events: {title:string; time:string}[];
  proofs: Proof[];
};
type Result = { projects: { id:string; team:string; ref:string }[]; record: RecordData | null };
const money = (n: number) => (n / 100).toLocaleString("en-US", { style:"currency", currency:"USD", minimumFractionDigits:0 });
const date = (stamp: string) => new Date(stamp).toLocaleDateString("en-US", {month:"short", day:"numeric", year:"numeric", timeZone:"UTC"});
const stages: Record<string, [string, number]> = {
  pending_payment:["Design fee due",1], submitted:["Submitted",1], in_design:["In design",1],
  proof_sent:["Design review",1], changes_requested:["Revisions",1], approved:["Approved",1], ordered:["Ordered",2],
  draft:["Draft",1], collecting:["Collecting sizes",1], quoted:["Quoted",2], paid:["Paid",3],
  in_production:["Production",3], shipped:["Shipped",5], cancelled:["Canceled",0],
};

export function InboxRecord(props: Props) {
  return <ConversationRecord key={props.channel + props.threadId} {...props}/>;
}

function ConversationRecord({channel, threadId, owner, onProofs, onIdentity}: Props) {
  const [project, choose] = useState("");
  const [result, show] = useState<Result | null>(null);
  const [error, fail] = useState(false);
  const [retry, reload] = useState(0);
  const preview = useEffectEvent((record: RecordData | null) => {
    onProofs?.(record?.proofs ?? []);
    onIdentity?.(record ? { team: record.team, sport: record.sport } : null);
  });
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({channel, threadId});
    if (project) query.set("project", project);
    preview(null);
    fetch("/api/admin/inbox-record?" + query, { cache:"no-store", signal:controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error();
        const next: Result = await res.json();
        if (controller.signal.aborted) return;
        show(next);
        preview(next.record);
      })
      .catch(() => { if (!controller.signal.aborted) fail(true); });
    return () => controller.abort();
  }, [channel, threadId, project, retry]);
  const selector = result && result.projects.length > 1;
  return <section className="inbox-record" aria-label="Conversation details">
    {error ? <div role="alert">Couldn’t load linked records.
      <button type="button" className="ir-action" onClick={()=>{fail(false);choose("");reload(n=>n+1);}}>Try again</button>
    </div> : !result ? <p role="status">Loading linked records…</p> : <>
      {selector && <label className="ir-select">Linked projects
        <select value={project} onChange={e=>{choose(e.target.value);show(null);}}>
          <option value="">Select a project</option>
          {result.projects.map(p=><option key={p.id} value={p.id}>{p.team} · {p.ref}</option>)}
        </select>
      </label>}
      {result.record ? <Project data={result.record} owner={owner}/> :
        selector ? <p>Choose a project to see its artwork and order details.</p> :
        <><h3>No linked projects</h3><p>No active order or design matches this conversation.</p>
          <Link className="ir-action" href="/admin/team-orders">Search team orders →</Link></>}
    </>}
  </section>;
}

function Project({ data:r, owner }: {data:RecordData; owner?:string|null}) {
  const [tab, change] = useState("Order");
  const [label, step] = stages[r.status] ?? [r.status, 0];
  const order = r.orderId ? "/admin/team-order/" + r.orderId : "";
  const design = r.designId ? "/admin/design-requests/" + r.designId : "";
  const count = r.groups.reduce((total, g) => total + g.count, 0);
  const due = r.promised || r.requested;
  const payment = r.paid ? "Paid in full" : r.deposited ? "Deposit received" : "No payment recorded";
  return <>
    <div className="ir-tabs" role="group" aria-label="Project sections">
      {(r.hasDiscord ? ["Order","Activity","Discord"] : ["Order","Activity"]).map(t=>
        <button type="button" aria-pressed={t===tab} key={t} onClick={()=>change(t)}>{t}</button>)}
    </div>
    {tab === "Discord" ? <>
      <p className="ir-muted">A Discord thread can cover several orders.</p>
      {r.orderId ? <AdminDiscordFeed teamOrderId={r.orderId}/> : r.designId && <AdminDiscordFeed designRequestId={r.designId}/>}
    </> : tab === "Activity" ? <>
      <h3>{r.team}</h3>
      {r.events.map(e=><div className="ir-event" key={e.title}>{e.title}<small>{new Date(e.time).toLocaleString("en-US",{
        month:"short", day:"numeric", year:"numeric", hour:"numeric", minute:"2-digit", timeZone:"America/New_York", timeZoneName:"short",
      })}</small></div>)}
      <Link className="ir-action" href={order ? order+"#order-history" : design}>{order ? "Full order history" : "Open design"} →</Link>
    </> : <>
      <div className="ir-row"><small>{r.ref}</small><span className="ir-badge" data-step={step}>{label}</span></div>
      <h3>{r.team}</h3>
      {!!step && <div className="ir-progress" aria-hidden>{[1,2,3,4,5].map(i=><span key={i} data-active={i<=step}/>)}</div>}
      <div className="ir-pair">{r.promised ? "Promised" : "Requested"}<b>{due ? date(due) : "No date"}</b></div>
      {owner !== undefined && <div className="ir-pair">Owner<b>{owner || "Unassigned"}</b></div>}
      <hr/>
      <div className="ir-row"><strong>{order ? "Order details" : "Design request"}</strong>
        <small>{count ? count+" pcs" : !order && r.estimated ? "Est. "+r.estimated : ""}</small></div>
      {r.groups.map(g=><div className="ir-pair" key={g.name}>{g.name}<b>{g.count} pcs</b></div>)}
      {!r.groups.length && r.product && <p className="ir-muted">{r.product}</p>}
      {!!r.proofs.length && <div className="ir-pair">Proofs<b>{r.proofs.length}</b></div>}
      {order && <>
        <div className="ir-pair">Quote<b>{r.quote == null ? "No saved quote" : money(r.quote)}</b></div>
        <div className="ir-pair">Payment<b>{payment}</b></div>
        {!r.paid && r.deposit != null && r.deposit > 0 && <div className="ir-pair">{r.deposited ? "Deposit received" : "Start amount"}<b>{money(r.deposit)}</b></div>}
      </>}
      <Link href={order || design} className="ir-action ir-gold" prefetch={false}>
        {!order ? "Review artwork" : step===5 ? "View shipment" : step===3 ? "Review production" : step===2 ? "Review invoice" : "Open order"} →</Link>
      {r.groups.some(g=>g.sizes.length>0) && <details>
        <summary className="ir-action">View size breakdown</summary>
        {r.groups.map(g=><div className="ir-event" key={g.name}>
          <strong>{g.name}</strong>
          {g.sizes.map(s=><div key={s.key}><small>{s.label}</small>{s.parts.map(p=>p.size+" × "+p.n).join(" · ")}</div>)}
        </div>)}
      </details>}
      {!!order && !!design && <Link className="ir-action ir-plain" prefetch={false} href={design}>Manage proof versions →</Link>}
    </>}
  </>;
}
