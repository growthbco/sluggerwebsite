"use client";

import Link from "next/link";
import { useState } from "react";
import { AdminIcon } from "./admin-icons";

const filters = {all:"All", failure:"Alerts", deadline:"Deadlines", design:"Designs", order:"Orders", payment:"Payments"};
type Filter = keyof typeof filters;
type Kind = Exclude<Filter, "all">;
const icons = {failure:"warn", deadline:"clock", design:"pen", order:"box", payment:"card"};
export type QueueTask = {key:string;kind:Kind;title:string;detail:string;href:string;action:string;eventId?:string};

export function TodayQueue({tasks, resolve}: {tasks:QueueTask[];resolve:(data:FormData)=>Promise<void>}) {
  const [filter,setFilter] = useState<Filter>("all");
  const [search,setSearch] = useState("");
  const [limit,setLimit] = useState(10);
  const term = search.trim().toLowerCase();
  const results = tasks.filter(t => !term || [t.title,t.detail,t.action].join(" ").toLowerCase().includes(term));
  const matches = results.filter(t => filter === "all" || t.kind === filter);
  return <section className="today-panel today-tasks">
    <header>
      <h2>Needs attention <span>{tasks.length}</span></h2>
      <label>
        <AdminIcon name="search" className="size-4" />
        <input type="search" aria-label="Search tasks" placeholder="Search tasks" value={search}
          onChange={e=>{setSearch(e.target.value);setLimit(10)}}/>
      </label>
    </header>
    <div className="today-tabs" role="group" aria-label="Task type">
      {(Object.keys(filters) as Filter[]).map(key=>{
        const count = key === "all" ? results.length : results.filter(t=>t.kind===key).length;
        if (!count && key !== filter && key !== "all") return null;
        return <button type="button" key={key} aria-pressed={filter===key} onClick={()=>{setFilter(key);setLimit(10)}}>
          {filters[key]} <span>{count}</span>
        </button>;
      })}
    </div>
    {matches.slice(0,limit).map(task=>
      <div key={task.key} className="today-task" data-kind={task.kind}>
        <Link href={task.href} className="crm-task-link">
          <span className="today-symbol"><AdminIcon name={icons[task.kind]} className="size-[18px]" /><span className="sr-only">{filters[task.kind]}</span></span>
          <span><b>{task.title}</b><small>{task.detail}</small></span>
          <span>{task.action}<AdminIcon name="arrow" className="size-4" /></span>
        </Link>
        {task.eventId && <form action={resolve}>
          <input type="hidden" name="id" value={task.eventId}/>
          <button aria-label={`Resolve ${task.title}`}>Resolve</button>
        </form>}
      </div>)}
    {!matches.length && <p role="status" className="p-6 text-muted">
      {tasks.length ? "No matching tasks." : "You’re caught up."}
      {tasks.length > 0 && <button className="ml-2 text-brand" onClick={()=>{setSearch("");setFilter("all");setLimit(10)}}>Clear filters</button>}
    </p>}
    {matches.length>limit && <button className="w-full border-t border-line p-4 text-brand" onClick={()=>setLimit(limit+10)}>Show more · {matches.length-limit} remaining</button>}
  </section>;
}
