"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useInboxList, AssignmentEditor, AssignmentLabel, assignmentView } from "./inbox-assignment";
import { InboxComposer } from "./inbox-composer";
import { InboxRecord } from "./inbox-record";
import "./team-inbox.css";

type Sms = { phone:string; name:string|null; lastAt:string; unread:boolean; archived:boolean;
  last:{ body:string; direction:string; channel:string }|null };
type Mail = { id:string; teamName:string; reference:string; contactEmail:string|null;
  lastAt:string|null; preview:string; needsReply:boolean; archived:boolean };
type Thread = { key:string; channel:"sms"|"email"; id:string; title:string; contact:string;
  preview:string; lastAt:string; unread:boolean; via:string; url:string; lookup:string };
type State = {done:Record<string,string>; links:{ref:string;team:string;design:string|null;phone:string|null}[]};
type Message = { id:string; at:string; text:string; staff?:string; kind:string; attachments?:string[]; mediaCount?:number };
type History = {key:string; messages:Message[]; token:string|null; more?:boolean; notesFailed?:boolean};
type Proof = {url:string;label:string};
type Identity = {team:string;sport:string|null};
const shortDate = new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric"});
const shortTime = new Intl.DateTimeFormat("en-US",{hour:"numeric",minute:"2-digit"});
function when(at:string, full=false) {
  const date = new Date(at);
  if (!Number.isFinite(+date)) return "";
  if (full) return shortDate.format(date)+" · "+shortTime.format(date);
  return date.toDateString()===new Date().toDateString()?shortTime.format(date):shortDate.format(date);
}
function digits(phone:string) { return phone.replace(/\D/g,"").replace(/^1(?=\d{10}$)/,""); }
function threads(texts:Sms[], emails:Mail[], state?:State) {
  const linked = new Map<string,string[]>();
  for (const link of state?.links ?? []) {
    for (const id of [link.design, link.phone && digits(link.phone)]) {
      if (id) linked.set(id,[...linked.get(id)??[],link.ref,link.team]);
    }
  }
  const list:Thread[] = [];
  for (const t of texts) {
    if (t.archived) continue;
    const phone=digits(t.phone);
    list.push({key:"sms:"+t.phone, channel:"sms", id:t.phone, title:t.name || t.phone, contact:t.phone,
      lastAt:t.lastAt, unread:t.unread, via:t.last?.channel==="whatsapp"?"WhatsApp":"Text",
      preview:(t.last?.direction==="note"?"Private note · ":"")+(t.last?.body || "Attachment"),
      lookup:[phone,...linked.get(phone)??[]].join(" "), url:"/admin/texts?to="+encodeURIComponent(t.phone)});
  }
  for (const t of emails) {
    if (t.archived || !t.lastAt) continue;
    list.push({key:"email:"+t.id, channel:"email", id:t.id, title:t.teamName || t.reference,
      contact:t.contactEmail || t.reference, lastAt:t.lastAt, preview:t.preview || "Attachment",
      unread:t.needsReply, via:"Email", lookup:[t.reference,...linked.get(t.id)??[]].join(" "),
      url:"/admin/texts?open="+encodeURIComponent(t.id)});
  }
  return list.sort((a,b)=>Date.parse(b.lastAt)-Date.parse(a.lastAt));
}

async function read(path:string,signal?:AbortSignal) {
  const r=await fetch("/api/admin/"+path,{cache:"no-store",signal});
  if (!r.ok) throw Error("Could not load this conversation.");
  return r.json();
}
async function historyFor(channel:Thread["channel"],id:string,signal:AbortSignal):Promise<History> {
  const key=channel+":"+id;
  if (channel==="sms") {
    const data=await read("sms?phone="+encodeURIComponent(id),signal);
    type Text = {id:string;createdAt:string;body:string;direction:string;mediaUrls:string[];mediaCount:number;staff:string};
    return {key,token:null,more:data.more,messages:data.messages.map((m:Text)=>({
      id:m.id,at:m.createdAt,text:m.body,kind:m.direction,staff:m.staff,attachments:m.mediaUrls,mediaCount:m.mediaCount
    }))};
  }
  const [data,internal]=await Promise.all([read("emails?id="+encodeURIComponent(id),signal),
    read("inbox-state?notes="+encodeURIComponent(id),signal).catch(()=>null)]);
  if (data.id!==id) throw Error("Conversation changed.");
  type Email = {at:string;from:string;name?:string;text:string;attachments?:string[]};
  const messages:Message[]=data.messages.map((m:Email,i:number)=>({
    id:m.at+"-"+i,at:m.at,text:m.text,attachments:m.attachments,staff:m.name,kind:m.from==="designer"?"out":"in"
  }));
  for (const note of internal?.notes??[]) messages.push({...note,staff:note.name,kind:"note"});
  messages.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
  return {key,token:data.manageToken,messages,notesFailed:!internal};
}

function Gallery({photos}:{photos:Proof[]}) {
  return <div className="ti-photos">{photos.filter(p=>/^https:\/\//i.test(p.url)).map((p,i)=>
    <a key={p.url+i} href={p.url} target="_blank" rel="noopener noreferrer" title="Open full size">
      {!/\.(pdf|svg|ai|psd|eps|zip)(\?|$)/i.test(p.url) &&
        <Image unoptimized width={240} height={158} src={p.url} alt="" />}
      <span>{p.label} ↗</span>
    </a>)}</div>;
}
function Stream({thread,history,proofs,error,refresh,jump}:{jump:string;thread:Thread;history?:History;proofs:Proof[];error:boolean;refresh:()=>void}) {
  const scroll=useRef<HTMLDivElement>(null);
  const atEnd=useRef(true);
  const last=history?.messages.at(-1);
  useEffect(()=>{
    const node=scroll.current;
    if (!node) return;
    const bottom=()=>{ if(atEnd.current && node.clientHeight) node.scrollTop=node.scrollHeight; };
    bottom();
    // The conversation mounts behind the list on mobile. Wait until the
    // message pane has a real height before positioning it at the last reply.
    const observer=new ResizeObserver(bottom);
    observer.observe(node);
    return ()=>observer.disconnect();
  },[last?.id,proofs.length]);
  useEffect(()=>{
    if(!jump || !scroll.current) return;
    atEnd.current=false;
    scroll.current.scrollTo({top:0});
  },[jump]);
  return <div className="ti-stream" ref={scroll} onScroll={e=>{
    const n=e.currentTarget; atEnd.current=n.scrollHeight-n.scrollTop-n.clientHeight<65;
  }}>
    {error || history?.notesFailed ? <button className="ti-error" onClick={refresh}>
      {error?"Messages unavailable or out of date":"Notes unavailable"}. Retry</button> :
      !history && <p role="status" className="ti-hint">Loading messages…</p>}
    {history?.more && <Link className="ti-link" href={thread.url}>View earlier messages ↗</Link>}
    {proofs.length>0 && <><div className="ti-caption">Design proofs</div><Gallery photos={proofs}/></>}
    {history?.messages.map(m=><article className="ti-msg" key={m.id} data-kind={m.kind}>
      <div className="ti-caption">{m.kind==="note"?"Private note · "+(m.staff||"Staff"):m.kind==="out"?m.staff||"Slugger":m.staff||thread.title} · {when(m.at,true)}</div>
      {m.text && <p>{m.text}</p>}
      {!!m.attachments?.length && <Gallery photos={m.attachments.map((url,i)=>({url,label:"Attachment "+(i+1)}))}/>}
      {!!m.mediaCount && !m.attachments?.length && <Link className="ti-link" href={thread.url}>Check attachments ↗</Link>}
    </article>)}
  </div>;
}

export function TeamInbox({sender,showGmail=false}:{sender:string;showGmail?:boolean}) {
  const sms=useInboxList<Sms>("sms"), email=useInboxList<Mail>("email");
  const {reload:reloadSms}=sms, {reload:reloadMail}=email;
  const [state,setState]=useState<State>();
  const [syncError,setSyncError]=useState(false);
  const [version,bump]=useState(0);
  const [tab,setTab]=useState("Open");
  const [filter,setFilter]=useState("all");
  const [query,setQuery]=useState("");
  const [selected,select]=useState("");
  const [detailsOpen,setDetailsOpen]=useState(true);
  const [mobile,pane]=useState("list");
  const [messages,setMessages]=useState<History>();
  const [failed,setFailed]=useState("");
  const [proofs,setProofs]=useState<{key:string;photos:Proof[]}>();
  const [identity,setIdentity]=useState<{key:string;identity:Identity|null}>();
  const [saving,setSaving]=useState(false);
  const [warning,setWarning]=useState("");
  const [showProofs,setShowProofs]=useState("");
  const seq=useRef(0);
  const refresh=useCallback(()=>{
    const revision=++seq.current;
    void reloadSms(); void reloadMail();
    read("inbox-state").then(data=>{
      if (revision===seq.current) {setState(data);setSyncError(false);}
    }).catch(()=>{if(revision===seq.current) setSyncError(true);});
    bump(v=>v+1);
  },[reloadSms,reloadMail]);
  useEffect(()=>{
    const check=()=>{if(!document.hidden) refresh();};
    const first=setTimeout(refresh,0);
    const timer=setInterval(check,30000);
    document.addEventListener("visibilitychange",check);
    return ()=>{clearTimeout(first);clearInterval(timer);document.removeEventListener("visibilitychange",check);};
  },[refresh]);

  const all=useMemo(()=>threads(sms.rows,email.rows,state),[sms.rows,email.rows,state]);
  const done=(t:Thread)=>state?.done[t.key]===t.lastAt;
  const unread=all.filter(t=>t.unread&&!done(t)).length;
  useEffect(()=>{
    window.dispatchEvent(new CustomEvent("slugger:inbox-count",{detail:unread}));
  },[unread]);
  const owners={sms:assignmentView(sms.assignments,[]),email:assignmentView(email.assignments,[])};
  const search=query.trim().toLowerCase();
  const visible=all.filter(t=>(tab==="Done"?done(t):!done(t)&&(tab==="Open"||t.unread))
    && (filter==="sms"||filter==="email"?t.channel===filter:owners[t.channel].matches(t.id,filter))
    && (!search || [t.title,t.preview,t.contact,t.lookup].join(" ").toLowerCase().includes(search)));
  const loading=sms.state==="loading"||email.state==="loading"||(!state&&!syncError);
  const active=visible.find(t=>t.key===selected) ?? (!loading?visible[0]:undefined);
  const key=active?.key??"", id=active?.id, channel=active?.channel;
  const source=channel==="sms"?sms:email;
  const board=source.assignments;
  const owner=id && board && "byThread" in board ? board.people[board.byThread[id]?.assignee??""] : null;
  const history=messages?.key===key?messages:undefined;
  const record=identity?.key===key?identity.identity:null;
  const onProofs=(photos:Proof[])=>setProofs({key,photos});
  const onIdentity=(identity:Identity|null)=>setIdentity({key,identity});
  useEffect(()=>{
    if(!id||!channel) return;
    const c=new AbortController();
    historyFor(channel,id,c.signal).then(data=>{
      if (!c.signal.aborted) { setMessages(data);setFailed(""); }
    }).catch(()=>{if(!c.signal.aborted)setFailed(key);});
    return ()=>c.abort();
  },[key,id,channel,version]);
  // Keep the open thread stable when a different customer replies during polling.
  useEffect(()=>{
    if(!key || key===selected) return;
    const timer=setTimeout(()=>select(key),0);
    return ()=>clearTimeout(timer);
  },[key,selected]);

  async function resolve(t:Thread) {
    if(saving) return;
    setSaving(true);setWarning("");
    try{
      const r=await fetch("/api/admin/inbox-state",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({channel:t.channel,id:t.id,lastAt:t.lastAt,done:!done(t)})});
      if(!r.ok) throw Error(r.status===409?"A new message arrived. Please review it first.":"Unable to update this thread.");
      setState(prev=>prev&&({...prev,done:{...prev.done,[t.key]:done(t)?"":t.lastAt}}));
      pane("list");
    }catch(e){setWarning(e instanceof Error?e.message:"Could not update.");}
    finally{setSaving(false);refresh();}
  }
  const errors=[sms.state==="error"&&"Texts",email.state==="error"&&"Emails",syncError&&"Order links and Done"].filter(Boolean);
  return <div className="team-inbox" data-details={detailsOpen} data-pane={active?mobile:"list"}>
    <aside className="ti-list" aria-label="Conversations">
      <div className="ti-find">
        <div className="ti-search">
          <input type="search" value={query} placeholder="Team, contact or order" aria-label="Search team, contact or order"
            onChange={e=>setQuery(e.target.value)}/>
          <select value={filter} aria-label="Filter inbox" data-filter={filter} onChange={e=>setFilter(e.target.value)}>
            <option value="all">All</option><option value="sms">Texts</option><option value="email">Email</option>
            <option value="mine">Mine</option><option value="due">Due</option>
          </select>
        </div>
        <div className="ti-tabs">{["Open","Unread","Done"].map(label=>
          <button key={label} aria-pressed={tab===label} onClick={()=>setTab(label)}>{label}</button>)}
          {showGmail && <Link className="ti-link self-center px-2 text-xs" href="/admin/texts?tab=gmail" prefetch={false}>Gmail ↗</Link>}
        </div>
        {errors.length>0 && <button className="ti-error" onClick={refresh}>{errors.join(", ")} could not refresh. Retry</button>}
        {warning && <p className="ti-error" role="alert">{warning}</p>}
      </div>
      {visible.map(t=><button type="button" key={t.key} className="ti-thread crm-list-row" aria-pressed={key===t.key}
        onClick={()=>{select(t.key);setShowProofs("");pane("chat");setWarning("");}}>
        <span className="ti-summary">
          <span className="ti-name" data-unread={t.unread&&!done(t)}>
            {t.unread&&!done(t)&&<span className="ti-unread"><span className="sr-only">Unread</span></span>}
            <b>{t.title}</b><span className="ti-caption">{when(t.lastAt)}</span>
          </span>
          <span className="ti-preview"><span>{t.via} · </span>{t.preview}</span>
          <AssignmentLabel board={t.channel==="sms"?sms.assignments:email.assignments} id={t.id}/>
        </span>
      </button>)}
      {!visible.length && (loading
        ? <div role="status" className="ti-loading"><span className="sr-only">Loading inbox…</span></div>
        : !errors.length && <p role="status" className="ti-hint">No matching conversations.</p>)}
      <Link className="ti-tools" href="/admin/texts">Text and email tools ↗</Link>
    </aside>
    <section className="ti-chat" aria-label="Conversation" style={!active?{display:"none"}:undefined}>
      {active&&<>
      <div className="ti-head">
        <div className="ti-switch"><button onClick={()=>pane("list")}>‹ Inbox</button><button onClick={()=>pane("details")}>Details ›</button></div>
        <div className="ti-heading">
          <div><h2>{record?.team||active.title}</h2>
            <Link className="ti-caption" title="Open channel tools" href={active.url}>
              {[active.title!==record?.team&&record?.team?active.title:active.contact,record?.sport,active.via].filter(Boolean).join(" · ")} ↗
            </Link>
          </div>
          {proofs?.key===key && proofs.photos.length>0 && <button className="ti-link ti-jump"
            onClick={()=>setShowProofs(key+"-"+Date.now())}>Proofs</button>}
          <button className="ti-context-toggle" type="button" aria-expanded={detailsOpen} aria-controls="inbox-contact"
            onClick={()=>setDetailsOpen(value=>!value)} aria-label="Contact details" title={detailsOpen?"Hide details":"Show details"}>
            <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <rect x="2" y="3" width="16" height="14" rx="2"/><path d="M12 3v14"/>{detailsOpen&&<path d="M15 6v8" strokeWidth="3"/>}
            </svg>
          </button>
          <button className="ti-resolve" onClick={()=>resolve(active)} disabled={!state||syncError||saving||!history||failed===key}>
            {done(active)?"Reopen":"✓ Done"}</button>
        </div>
        {board&&<AssignmentEditor key={key} id={active.id} channel={active.channel} board={board} restricted={false}
          reload={source.reload} onSave={source.onSave}/>}
      </div>
      <Stream key={key} jump={showProofs.startsWith(key+"-")?showProofs:""} thread={active} history={history} proofs={proofs?.key===key?proofs.photos:[]} error={failed===key} refresh={refresh}/>
      </>}
      <InboxComposer channel={active?.channel??"sms"} id={active?.id??""} contact={active?.contact??""} manageToken={history?.token??null}
        sender={sender} preferred={active?.via==="WhatsApp"?"whatsapp":"sms"} onSent={refresh}/>
    </section>
    {active?<div id="inbox-contact" className="ti-details"><div className="ti-switch"><button onClick={()=>pane("chat")}>‹ Conversation</button></div>
      <InboxRecord key={key} channel={active.channel} threadId={active.id} owner={owner??null} onProofs={onProofs} onIdentity={onIdentity}/>
    </div>:null}
  </div>;
}
