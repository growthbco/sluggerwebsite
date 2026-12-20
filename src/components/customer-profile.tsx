"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { Command, LedgerRow, ProfileDetail } from "@/lib/customer-crm";

const money = (c:number) => (c/100).toLocaleString("en-US",{style:"currency",currency:"USD"});
const date = (at:string) => new Date(at).toLocaleString("en-US",{timeZone:"America/New_York",dateStyle:"medium",timeStyle:"short"});
const button="rounded-lg border border-line px-3 py-2 text-sm text-foreground hover:border-brand disabled:opacity-50";
const input="mt-1 block w-full min-w-0 rounded-lg border border-line bg-background px-3 py-2 text-base text-foreground";
const tabs=["Orders & payments","Conversations","History","Follow-ups","Merge"] as const;
const cost = (r:LedgerRow) => (r.production??0)+(r.shipping??0)+(r.other??0);
async function call(p:Command) {
  const res=await fetch("/api/admin/customers",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(p)});
  const data=await res.json();
  if(!res.ok) throw new Error(data.error || "Could not load customer.");
  return data;
}

export function CustomerProfile({email}:{email:string}) {
  const modal=useRef<HTMLDialogElement>(null);
  const [record,setRecord]=useState<ProfileDetail>();
  const [tab,setTab]=useState<typeof tabs[number]>(tabs[0]);
  const [duplicate,setDuplicate]=useState<{source:string;record:ProfileDetail}>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const router=useRouter();

  async function run(p:Command) {
    if(busy) return;
    setBusy(true); setError(""); setNotice("");
    try{
      const result=await call(p);
      if(p.action==="profile" && p.email!==email) {
        setDuplicate({source:p.email,record:result});
        return;
      }
      if(p.action!=="profile"){
        setDuplicate(undefined);
        setNotice(p.action==="merge"?"Profiles merged.":"Saved.");
        if(p.action==="merge"){ setTab("History"); router.refresh(); }
      }
      setRecord(p.action==="profile"?result:await call({action:"profile",email}));
    }catch(e){setError(e instanceof Error?e.message:"Connection failed.");}
    finally{setBusy(false);}
  }

  function save(e:FormEvent<HTMLFormElement>,r:LedgerRow){
    e.preventDefault();
    const data=new FormData(e.currentTarget);
    const cents=(key:string)=>Math.round(Number(data.get(key))*100);
    void run({action:"cost",email,id:r.id,kind:r.kind,revision:r.revision,production:cents("production"),shipping:cents("shipping"),other:cents("other")});
  }
  const rows=record?.ledger??[];
  const revenue=rows.reduce((n,r)=>n+r.revenue,0);
  const costs=rows.reduce((n,r)=>n+cost(r),0);
  const missing=rows.filter(r=>(r.revenue>0 || cost(r)>0) && !r.revision).length;
  return <>
    <button className="rounded-md bg-brand px-2.5 py-1.5 text-xs display text-on-brand disabled:opacity-60" type="button"
      disabled={busy} aria-label={`Profile for ${email}`} onClick={()=>{
        setRecord(undefined);setDuplicate(undefined);setTab(tabs[0]);
        modal.current?.showModal(); void run({action:"profile",email});
      }}>Profile</button>
    <dialog ref={modal} aria-label="Customer profile" onCancel={e=>{if(busy)e.preventDefault();}}
      className="m-auto max-h-[92dvh] w-[min(54rem,96vw)] rounded-xl border border-line bg-background text-foreground backdrop:bg-black/75">
      <header className="sticky top-0 z-10 border-b border-line bg-steel p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 break-words"><h2 className="display text-xl">{record?.name||"Customer profile"}</h2>
            <p className="break-all text-sm text-muted">{email} {record?.phone && `· ${record.phone}`}</p></div>
          <button className={button} disabled={busy} onClick={()=>modal.current?.close()}>Close</button>
        </div>
        {record && <nav className="mt-3 flex flex-wrap gap-1">{tabs.map(t=> t==="Merge"&&!record.owner?null:
          <button key={t} aria-pressed={tab===t} className={`rounded-md px-2 py-2 text-xs ${tab===t?"bg-brand text-on-brand":"text-muted hover:text-foreground"}`}
            onClick={()=>{setTab(t);setError("");setNotice("");setDuplicate(undefined);}}>{t}</button>)}</nav>}
        {busy && <p role="status" className="mt-2 text-sm text-muted">Updating…</p>}
        {error && <p role="alert" className="mt-2 text-sm text-red-300">{error}</p>}
        {notice && <p role="status" className="mt-2 text-sm text-brand">{notice}</p>}
      </header>
      {record && <div className="space-y-4 p-4">
        {tab===tabs[0] && <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {([["Sales",revenue],["Recorded costs",costs],[missing?"Before missing costs":"Estimated profit",revenue-costs],["Referral credit",record.credit]] as const).map(([key,value])=>
              <div className="rounded-lg border border-line bg-steel p-3" key={key}><p className="text-xs text-muted">{key}</p><b className="text-lg tabular-nums">{money(value)}</b></div>)}
          </div>
          <p className="text-xs text-muted">Estimated pre-tax sales from recorded payments and paid add-ons, including recorded freight. Reconcile discounts, fees and refunds before relying on profit. {missing>0 && `${missing} records still need cost confirmation.`}</p>
          {!rows.length && <p>No transactions yet.</p>}
          {rows.map(r=>{
            const link=r.kind==="team"?"/admin/team-order/"+r.id:r.kind==="shop"?"/admin/order/"+r.id:r.kind==="design"?"/admin/design-requests/"+r.id:"/admin/invoices";
            return <article key={r.kind+r.id} className="rounded-xl border border-line bg-steel p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><Link className="font-medium text-brand hover:underline" href={link}>{r.reference} · {r.label}</Link>
                  <p className="mt-1 text-xs text-muted">{date(r.at)} · {r.status.replaceAll("_"," ")}</p></div>
                <div className="text-right text-sm">{money(r.revenue)}<p className="text-xs text-muted">{r.revision?`Est. profit ${money(r.revenue-cost(r))}`:"Costs unconfirmed"}</p></div>
              </div>
              {r.payments.map((x,i)=><p key={i} className="mt-2 text-sm">{x.label} · {money(x.cents)} {x.at && <span className="text-muted">· {date(x.at)}</span>}</p>)}
              {r.kind==="team" && r.status!=="cancelled" && <Link href={`/admin/team-order/new?reorder=${r.id}`} className="mt-3 inline-block text-sm text-brand underline">Reorder</Link>}
              <details className="mt-3 border-t border-line pt-3" key={r.revision??"new"}>
                <summary className="cursor-pointer text-sm">Record costs · {money(cost(r))}</summary>
                <form className="mt-2 space-y-3" onSubmit={e=>save(e,r)}>
                  <p className="text-xs text-muted">Use the full cost for this record, including add-ons. Existing production cost is prefilled. Enter 0 for no expense.</p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {(["production","shipping","other"] as const).map(k=><label key={k} className="text-xs capitalize text-muted">{k} ($)
                      <input className={input} type="number" min="0" max="10000000" step="0.01" name={k} required defaultValue={r[k]==null?"":(r[k]/100).toFixed(2)}/></label>)}
                  </div><button className={button} disabled={busy}>Save costs</button>
                </form>
              </details>
            </article>;
          })}
        </>}
        {tab==="Conversations" && <>
          <p className="text-xs text-muted">Design threads and messages matched by phone, newest first. A shared phone may include other conversations.</p>
          {record.phone && <Link href={`/admin/texts?to=${encodeURIComponent(record.phone)}`} className="inline-block text-sm text-brand">Open inbox</Link>}
          {!record.messages.length && <p>No messages yet.</p>}
          {record.messages.map((m,i)=><article key={i} className="border-b border-line pb-3">
            <Link className="text-xs text-brand" href={m.id?"/admin/design-requests/"+m.id:"/admin/texts?to="+encodeURIComponent(m.phone??"")}>{m.author} · {m.channel} · {date(m.at)}</Link>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm">{m.body}</p>
          </article>)}
        </>}
        {tab==="History" && <>
          {!record.history.length && <p>No recorded changes yet.</p>}
          {record.history.map((h,i)=><div key={i} className="border-b border-line pb-3">
            <p className="text-xs text-muted">{date(h.at)} · {h.actor}</p>
            <p className="mt-1 break-words text-sm">{h.action}{h.summary && " · "+h.summary}</p>
          </div>)}
        </>}
        {tab==="Follow-ups" && <>
          <h3 className="display text-lg">Automatic reminders {record.paused?"paused":"enabled"}</h3>
          <p className="text-sm text-muted">Proof reminders run after 2, 3 and 5 quiet days in sequence. Unpaid invoices get up to two reminders, after 3 and 4 quiet days. Pausing also stops automatic proof closeout. It does not affect shipping notices.</p>
          <button className={button} disabled={busy} onClick={()=>void run({action:"reminders",email,paused:!record.paused})}>{record.paused?"Resume":"Pause"} reminders</button>
          {rows.filter(r=>r.kind==="team"||r.kind==="design").map(r=><p className="border-t border-line pt-3 text-sm" key={r.id}>{r.reference} · {r.status.replaceAll("_"," ")} · {r.reminders} reminders{r.lastReminder && " · Last sent "+date(r.lastReminder)}</p>)}
        </>}
        {tab==="Merge" && record.owner && <>
          <h3 className="display text-lg">Keep {email}</h3>
          <p className="text-sm text-muted">Move another customer’s orders, activity, designs, invoices and credit here. The other login will lose access. Individual order links stay active. This cannot be undone from the dashboard.</p>
          <form onSubmit={e=>{e.preventDefault();const source=String(new FormData(e.currentTarget).get("source")).trim().toLowerCase();
            if(source===email){setError("Choose another email.");return;}void run({action:"profile",email:source});}}>
            <label className="text-sm">Duplicate email<input className={input} required name="source" onChange={()=>setDuplicate(undefined)} /></label>
            <button className={button+" mt-3"} disabled={busy}>Review duplicate</button>
          </form>
          {duplicate && <form className="space-y-3 rounded-xl border border-amber-400/40 p-4" onSubmit={e=>{
            e.preventDefault();void run({action:"merge",email,source:duplicate.source,version:record.version,sourceVersion:duplicate.record.version,confirmed:true});
          }}>
            {[{source:email,record},duplicate].map((d,i)=><div key={d.source} className="break-words text-sm">
              <b>{i?"Move":"Keep"} · {d.record.name} · {d.source}</b><p>{d.record.phone} · {d.record.ledger.length} records · {money(d.record.credit)} credit</p>
              <p className="text-xs text-muted">{d.record.ledger.map(x=>x.reference).join(", ")}</p></div>)}
            <label className="block text-sm"><input type="checkbox" required /> I verified both accounts belong to the same customer and the retained email is correct.</label>
            <button disabled={busy} className={button}>Merge into {email}</button>
          </form>}
        </>}
      </div>}
    </dialog>
  </>;
}
