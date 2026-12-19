"use client";

import { useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { CustomerSnapshot } from "@/lib/admin-customer-edit";

type Profile = CustomerSnapshot & { owner: boolean };
type Props = { email: string; orderId?: string; onSaved?: (email: string) => void };
const field = "mt-1 block w-full min-w-0 rounded-lg border border-line bg-background px-3 py-2.5 text-base text-foreground focus:border-brand focus:outline-none";
const label = "block min-w-0 text-sm text-muted";

async function request(method: "POST" | "PATCH", data: object) {
  const response = await fetch("/api/admin/customers", {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error || "Unable to reach customer records. Please retry.");
  return result;
}

export function AdminCustomerEditor({ email, orderId, onSaved }: Props) {
  const original = email.trim().toLowerCase();
  const router = useRouter();
  const modal = useRef<HTMLDialogElement>(null);
  const sequence = useRef(0);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [addressId, setAddressId] = useState("");
  const [login, setLogin] = useState(original);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);
  const changingEmail = login.trim().toLowerCase() !== original;
  const destinations = profile?.destinations.filter(d => !orderId || d.id === orderId) ?? [];
  const target = destinations.find(d => d.id === addressId);

  async function open() {
    const id = ++sequence.current;
    setProfile(null);
    setLogin(original);
    setAddressId("");
    setError("");
    setSaved(false);
    modal.current?.showModal();
    try {
      const data: Profile = await request("POST", { original });
      if (sequence.current === id) setProfile(data);
    } catch (e) {
      if (sequence.current === id) setError(e instanceof Error ? e.message : "Unable to load customer.");
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !profile) return;
    const data = new FormData(event.currentTarget);
    const value = (key: string) => String(data.get(key) ?? "").trim();
    const patch: Record<string, unknown> = {};
    if (value("name") !== profile.name.trim()) patch.name = value("name");
    if (value("phone") !== profile.phone.trim()) {
      const phone = value("phone");
      if (phone && (!/^\+?[\d ().-]+$/.test(phone) || !/^\d{7,15}$/.test(phone.replace(/\D/g, "")))) {
        return setError("Enter a phone number with 7 to 15 digits or leave it blank.");
      }
      patch.phone = phone;
    }
    if (changingEmail) {
      patch.email = login.trim().toLowerCase();
      patch.confirmEmail = data.has("confirmEmail");
    }
    if (target) {
      const fields = ["line1", "line2", "city", "state", "postalCode"] as const;
      if (fields.some(k => value(k) !== target[k])) {
        patch.shipping = { id: target.id, kind: target.kind, ...Object.fromEntries(fields.map(k => [k,value(k)])) };
      }
    }
    if (!Object.keys(patch).length) return setError("Make a change before saving.");
    setSaving(true);
    setError("");
    try {
      const result = await request("PATCH", { original, version: profile.version, ...patch });
      if (!result.ok) throw new Error("Save could not be confirmed. Refresh the page.");
      modal.current?.close();
      setSaved(true);
      onSaved?.(login.trim().toLowerCase());
      startTransition(() => router.refresh());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Please retry.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button type="button" onClick={open} disabled={refreshing} aria-label={`Edit customer ${original}`}
        className="rounded-md border border-brand/50 px-2.5 py-1.5 text-xs display text-brand hover:bg-brand/10 disabled:opacity-60">
        {refreshing ? "Refreshing…" : "Edit customer"}
      </button>
      {saved && !refreshing && <span className="self-center text-xs text-green-300" role="status">Saved</span>}
      <dialog ref={modal} aria-label="Edit customer" onCancel={e => { if (saving) e.preventDefault(); }}
        className="m-auto max-h-[92dvh] w-[min(34rem,94vw)] rounded-2xl border border-line bg-steel text-foreground shadow-xl backdrop:bg-black/70">
        <form onSubmit={submit} autoComplete="off">
          <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
            <h2 className="display text-xl">Edit customer</h2>
            <button type="button" disabled={saving} onClick={() => modal.current?.close()} className="px-2 py-1 text-sm text-muted hover:text-foreground">Cancel</button>
          </div>
          {!profile && !error && <p className="p-5 text-muted" role="status">Loading customer…</p>}
          {profile && <fieldset disabled={saving} className="min-w-0 space-y-4 p-5">
            <p className="text-sm text-muted">Contact changes apply to this profile and all linked records.</p>
            <p className="text-xs text-brand">{profile.counts.team} team orders · {profile.counts.shop} shop orders · {profile.counts.design} designs · {profile.counts.invoice} invoices</p>
            <label className={label}>Full name
              <input name="name" defaultValue={profile.name} required={!!profile.name} maxLength={120} className={field} />
            </label>
            <label className={label}>Phone
              <input name="phone" type="tel" defaultValue={profile.phone} maxLength={40} className={field} />
            </label>
            <label className={label}>Login email {profile.owner ? "" : "(owner only)"}
              <input name="email" type={changingEmail ? "email" : "text"} inputMode="email" required readOnly={!profile.owner}
                value={login} onChange={e => setLogin(e.target.value)} maxLength={254} className={field + " read-only:opacity-60"} />
            </label>
            {changingEmail && <label key={login} className="flex items-start gap-3 rounded-lg border border-amber-300/40 p-3 text-sm text-amber-200">
              <input type="checkbox" required name="confirmEmail" className="mt-1 shrink-0" />
              <span>I verified the new email with the customer. It will give access to their order history and clear their portal password. They can sign in by email. Existing order links stay active.</span>
            </label>}
            <div className="border-t border-line pt-4">
              <h3 className="display text-sm">Shipping address</h3>
              {destinations.length ? <>
                <label className={label + " mt-2"}>Update one order
                  <select className={field} value={addressId} onChange={e => setAddressId(e.target.value)}>
                    <option value="">Keep current addresses</option>
                    {destinations.map(d => <option value={d.id} key={d.id}>{d.reference} · {d.line1 || "Add address"}</option>)}
                  </select>
                </label>
                {target && <div key={target.id} className="mt-3 space-y-3">
                  <label className={label}>Street address<input name="line1" className={field} defaultValue={target.line1} required maxLength={120} /></label>
                  <label className={label}>Apartment or suite<input name="line2" className={field} defaultValue={target.line2} maxLength={120} /></label>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-[2fr_1fr_1.3fr]">
                    <label className={label + " col-span-2 sm:col-span-1"}>City<input name="city" className={field} defaultValue={target.city} required maxLength={80} /></label>
                    <label className={label}>State<input name="state" className={field} defaultValue={target.state} required pattern="[A-Za-z]{2}" placeholder="FL" maxLength={2} /></label>
                    <label className={label}>ZIP code<input name="postalCode" className={field} defaultValue={target.postalCode} required pattern="[0-9]{5}(-[0-9]{4})?" maxLength={10} /></label>
                  </div>
                  <p className="text-xs text-amber-200">Only {target.reference} will change. Check shipping rates and notify production separately if needed. This won’t revise an issued invoice.</p>
                </div>}
              </> : <p className="mt-1 text-sm text-muted">No eligible U.S. shipment. Pickup, labeled and closed orders are locked.</p>}
            </div>
          </fieldset>}
          <div className="sticky bottom-0 space-y-3 border-t border-line bg-steel px-5 py-4">
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            {profile && <button disabled={saving} type="submit" className="w-full rounded-lg bg-brand py-3 display text-sm text-on-brand disabled:opacity-60">{saving ? "Saving…" : "Save changes"}</button>}
          </div>
        </form>
      </dialog>
    </>
  );
}
