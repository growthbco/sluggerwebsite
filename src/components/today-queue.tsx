"use client";

import Link from "next/link";
import { useState } from "react";

const filters = {all:"All tasks", failure:"Alerts", deadline:"Deadlines", design:"Designs", order:"Orders", payment:"Payments"};
type Kind = Exclude<keyof typeof filters, "all">;
export type QueueTask = {key:string;kind:Kind;title:string;detail:string;href:string;action:string;eventId?:string};

export function TodayQueue({tasks, resolve}: {tasks:QueueTask[];resolve:(data:FormData)=>Promise<void>}) {
  const [filter,setFilter] = useState<keyof typeof filters>("all");
  const [search,setSearch] = useState("");
  const [limit,setLimit] = useState(10);
  const matches = tasks.filter(t => (filter === "all" || t.kind === filter) &&
    [t.title,t.detail,t.action].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  return <section className="mt-6 border border-line bg-steel overflow-hidden">
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
      <h2 className="display">Needs attention <span className="text-muted ml-1">{tasks.length}</span></h2>
      <input type="search" aria-label="Search tasks" className="min-w-0 w-full sm:w-64 bg-ink border border-line px-3 py-2 text-sm"
        placeholder="Search team or reference" value={search} onChange={e=>{setSearch(e.target.value);setLimit(10)}}/>
    </div>
    <div className="flex flex-wrap gap-1 p-4">
      {(Object.keys(filters) as (keyof typeof filters)[]).map(key=>
        <button type="button" key={key} aria-pressed={filter===key} onClick={()=>{setFilter(key);setLimit(10)}}
          className={`rounded-lg px-3 py-2 text-sm font-medium ${filter===key?"bg-foreground text-background":"text-muted hover:bg-steel-2"}`}>
          {filters[key]} · {key==="all"?tasks.length:tasks.filter(t=>t.kind===key).length}
        </button>)}
    </div>
    {matches.slice(0,limit).map(task=>
      <div key={task.key} className="border-t border-line flex flex-wrap gap-3 items-center px-5 py-4 hover:bg-ink">
        <span className={`text-xs font-semibold w-20 ${task.kind==="failure"?"text-red-300":task.kind==="deadline"?"text-amber-300":"text-muted"}`}>{filters[task.kind]}</span>
        <Link href={task.href} className="flex flex-1 flex-wrap items-center gap-2 min-w-0">
          <div className="flex-auto basis-60 break-words min-w-0">
            <p className="font-semibold">{task.title}</p>
            <p className="mt-1 text-sm text-muted">{task.detail}</p>
          </div>
          <span className="text-sm font-medium text-brand">{task.action} →</span>
        </Link>
        {task.eventId && <form action={resolve}><input type="hidden" name="id" value={task.eventId}/><button className="border border-line text-sm px-3 py-2">Resolve</button></form>}
      </div>)}
    {!matches.length && <p role="status" className="border-t border-line p-6 text-muted">{tasks.length?"No tasks match these filters.":"You’re caught up."}</p>}
    {matches.length>limit && <button className="w-full border-t border-line p-4 text-brand" onClick={()=>setLimit(limit+10)}>Show more · {matches.length-limit} remaining</button>}
  </section>;
}
