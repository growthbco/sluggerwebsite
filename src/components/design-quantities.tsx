"use client";

import { useState } from "react";
import { formatOrderSize, formatSize } from "@/lib/order-items";
import type { ImportedRow } from "./roster-import";

type Props = {
  labels: string[];
  field: {key:string; sizes:string[]};
  roster: {design?:string|null;quantity?:number|null;size:string|null;sizes:Record<string,string>|null}[];
  allowAdd: boolean;
  onAdd: (rows:ImportedRow[])=>Promise<void>;
};

export function DesignQuantities({labels,field,roster,allowAdd,onAdd}:Props) {
  const [values,setValues] = useState<Record<string,string>>({});
  const [saving,setSaving] = useState(false);
  const [notice,setNotice] = useState("");
  const groups = labels.map(label=>{
    const saved = roster.filter(row=>row.design===label);
    const breakdown = new Map<string,number>();
    for (const row of saved) {
      const size = row.sizes?.[field.key] || row.size || "Unspecified";
      breakdown.set(size,(breakdown.get(size)??0)+Math.max(1,row.quantity??1));
    }
    const cells = field.sizes.map(size=>{
      const key = JSON.stringify([label,size]);
      return {size,key,qty:Number(values[key]||0)};
    });
    return {label,breakdown,cells,count:cells.reduce((n,c)=>n+c.qty,0),saved:[...breakdown.values()].reduce((n,v)=>n+v,0)};
  });
  const total = groups.reduce((n,g)=>n+g.count,0);
  const valid = total>0 && total<=200 && groups.every(g=>g.cells.every(c=>Number.isInteger(c.qty)&&c.qty>=0));
  async function save(){
    if (!valid || saving || !allowAdd) return;
    setSaving(true);
    setNotice("");
    try {
      const rows = groups.flatMap(g=>g.cells.flatMap(c=>Array.from({length:c.qty},()=>({
        name:"",number:"",design:g.label,sizes:{[field.key]:c.size},
      }))));
      await onAdd(rows);
      setValues({});
      setNotice(`Added ${rows.length} to your roster.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Check the roster before trying again.");
    } finally { setSaving(false); }
  }
  return <section className="rounded-xl border border-line bg-steel p-4 sm:p-5">
    <h3 className="font-semibold text-lg">Sizes by design</h3>
    {allowAdd && <p className="text-sm text-muted">Add blank jerseys here. For names or numbers, use the player roster below.</p>}
    {groups.map(g=><div key={g.label} className="border-t border-line mt-4 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{g.label}</strong><span className="text-sm">{g.saved} saved{allowAdd && g.count>0 ? ` + ${g.count} new`:""}</span>
      </div>
      <p className="text-sm text-muted">{[...g.breakdown].map(([s,n])=>formatSize(s)+" × "+n).join(" · ")}</p>
      {allowAdd && <div className="grid grid-cols-[repeat(auto-fit,minmax(64px,1fr))] gap-2 mt-3">
        {g.cells.map(c=><label className="flex flex-col justify-end text-xs text-muted" key={c.key}>{formatOrderSize(field.key, c.size)}
          <input type="number" inputMode="numeric" min={0} max={200} disabled={saving} aria-label={g.label+" "+c.size}
            className="block bg-ink text-foreground border border-line w-full p-2 mt-1" placeholder="0" value={values[c.key]??""}
            onChange={e=>{setValues({...values,[c.key]:e.target.value});setNotice("")}}/>
        </label>)}
      </div>}
    </div>)}
    {allowAdd && <button type="button" disabled={!valid||saving} onClick={save}
      className="rounded-lg bg-brand text-on-brand font-semibold py-3 px-5 mt-4 disabled:opacity-50">
      {saving?"Adding…":`Add ${total} to roster`}</button>}
    <p role="status" className="text-sm mt-2">{allowAdd && !valid && Object.values(values).some(Boolean)?"Use whole quantities, up to 200 per batch.":notice}</p>
  </section>;
}
