"use client";

import { useState, useTransition } from "react";
import { upload } from "@vercel/blob/client";
import { spreadsheetRows, type RosterSheet } from "@/lib/roster-spreadsheet";
import { sizeFieldsForItems } from "@/lib/order-items";
import { rosterRowIssue } from "@/lib/roster-validation";

type RequestInfo = { id: string; ref: string; team: string; name: string; email: string; revision: string };
const field = "block w-full bg-ink p-2 border border-line rounded mt-1";

export function DepositForm({request, saveDraft}: {
  request: RequestInfo;
  saveDraft: (data: unknown) => Promise<{error: string}>;
}) {
  const [rows, setRows] = useState<RosterSheet["rows"]>([]);
  const [price, setPrice] = useState("");
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const labels = [...new Set(rows.map(r => r.design!))];
  const cents = Math.round(Number(price) * 100);
  const subtotal = cents * rows.length;

  async function loadRoster(file?: File) {
    setRows([]);
    setError("");
    if (!file) return;
    try {
      const sheet = await spreadsheetRows(file, sizeFieldsForItems(["jersey"], "Baseball"));
      if (sheet.coaches.length || sheet.warnings.length) throw new Error("Use one row per jersey including coaches.");
      for (const [i,r] of sheet.rows.entries()) {
        const issue = rosterRowIssue(r, ["jersey"], "Baseball", []);
        if (!r.design || issue) throw new Error("Row " + (i+1) + " — " + (issue || "Add a design."));
      }
      setRows(sheet.rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Check the roster.");
    }
  }

  function save(data: FormData) {
    start(async () => {
      setError("");
      let proofs;
      try {
        proofs = await Promise.all(labels.map(async (label, i) => {
          const file = data.get("proof" + i);
          if (!(file instanceof File) || !file.size || !/^image\/(jpeg|png|webp)$/.test(file.type)) {
            throw new Error("Check each proof image.");
          }
          const path = "design-proofs/" + request.id + "-" + crypto.randomUUID() + "." + file.type.split("/")[1];
          const {url} = await upload(path, file, {access: "public", handleUploadUrl: "/api/design-request/upload"});
          return {label, url};
        }));
      } catch {
        setError("Proof upload failed. Check the image files and try again.");
        return;
      }
      const result = await saveDraft({
        mode: "deposit", designId: request.id, revision: request.revision, contactEmail: request.email,
        teamName: data.get("team"), jerseyStyle: data.get("style"), jerseyMaterial: data.get("material"),
        serviceLevel: "standard", productionStart: "after_deposit", requestedInHand: "asap",
        customerDatePromised: false, confirmProofReplacement: data.has("confirmed"),
        unitCents: cents, instructions: data.get("instructions"), proofs, roster: rows,
      });
      if (result) setError(result.error);
    });
  }

  return <main className="max-w-3xl mx-auto p-6 space-y-4">
    <h1 className="display text-3xl">Jersey deposit draft · {request.ref}</h1>
    <p>{request.name} · {request.email} · Baseball · Ship to team</p>
    <form onSubmit={e => { e.preventDefault(); save(new FormData(e.currentTarget)); }}>
      <fieldset className="space-y-4" disabled={busy}>
        <label className="block">Team name<input name="team" required defaultValue={request.team} className={field}/></label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label>Jersey style<select name="style" required className={field} defaultValue="">
            <option value="">Select cut</option><option>Standard Crew Neck</option><option>V-Neck</option>
          </select></label>
          <label>Material<select name="material" required className={field} defaultValue="">
            <option value="">Select material</option><option value="dry-fit">Dry-Fit</option><option value="mesh">Mesh</option>
          </select></label>
          <label>Price per jersey ($)<input required type="number" step="0.01" min="0.01" max="1000" className={field}
            value={price} onChange={e=>setPrice(e.target.value)}/></label>
        </div>
        <label className="block">Roster CSV · Design, Name on Back, Number, Jersey Size, Notes
          <input className={field} required type="file" accept=".csv" onChange={e=>void loadRoster(e.target.files?.[0])}/>
        </label>
        {labels.map((label,i)=><label className="block" key={label}>{label} proof · {rows.filter(r=>r.design===label).length} jerseys
          <input className={field} name={"proof"+i} required type="file" accept="image/jpeg,image/png,image/webp"/>
        </label>)}
        <details><summary>Review {rows.length} roster rows</summary>
          {rows.map((r,i)=><p key={i}>{r.design} · {r.name || "No name"} · {r.number || "No number"} · {r.sizes.jersey} · {r.notes}</p>)}
        </details>
        <label className="block">Order instructions<textarea className={field} name="instructions" maxLength={4000}/></label>
        <p>{rows.length} jerseys · ${(subtotal/100).toFixed(2)} subtotal · ${(Math.round(subtotal/2)/100).toFixed(2)} deposit before tax and shipping</p>
        <label className="block"><input type="checkbox" name="confirmed" required/> I checked the roster and proofs. Replace the current review set and preserve history.
          Standard service after deposit, ASAP delivery, no promised date. Names print on the back only where supplied.</label>
        <p>Saving creates a draft for approval and invoice review. No messages, payments or production.</p>
        <button disabled={!rows.length || busy} className="bg-brand text-on-brand px-5 py-3 disabled:opacity-50">{busy ? "Saving…" : "Save deposit draft"}</button>
        {error && <p role="alert" className="text-red-400">{error}</p>}
      </fieldset>
    </form>
  </main>;
}
