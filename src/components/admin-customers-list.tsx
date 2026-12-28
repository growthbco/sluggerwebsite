"use client";

import { AdminCustomerEditor } from "@/components/admin-customer-editor";
import { CustomerProfile } from "@/components/customer-profile";
import Link from "next/link";
import "./workspace-lists.css";
import { useMemo, useState } from "react";

export type CustomerRow = {
  email: string;
  name: string;
  team?: string;
  phone: string | null;
  orders: number;
  invoices: number;
  designs: number;
  spendCents: number;
  lastActivity: string;
  latestOrderId: string | null;
  latestDesignId: string | null;
};

type Segment = "all" | "buyers" | "repeat" | "leads";
type Sort = "recent" | "value" | "orders" | "name";

const PAGE_SIZE = 50;
function CustomerAvatar({ row }: { row: CustomerRow }) {
  const label = row.team || row.name || row.email;
  const initials = label.trim().split(/\s+/).slice(0,2).map(part => Array.from(part)[0]).join("").toUpperCase();
  return <span className="ws-avatar" aria-hidden="true" data-tone={["blue","green","gold","rose"][row.email.charCodeAt(0)%4]}>{initials}</span>;
}

const money = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" });
const prettyPhone = (p: string) => {
  const d = p.replace(/\D/g, "").slice(-10);
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : p;
};

export function AdminCustomersList({ rows }: { rows: CustomerRow[] }) {
  const [search, setSearch] = useState("");
  const [segment, setSegment] = useState<Segment>("all");
  const [sort, setSort] = useState<Sort>("recent");
  const [limit, setLimit] = useState(PAGE_SIZE);

  const counts = useMemo(() => ({
    all: rows.length,
    buyers: rows.filter((row) => row.orders > 0).length,
    repeat: rows.filter((row) => row.orders > 1).length,
    leads: rows.filter((row) => row.orders === 0 && row.designs > 0).length,
  }), [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const next = rows.filter((row) => {
      if (segment === "buyers" && row.orders === 0) return false;
      if (segment === "repeat" && row.orders < 2) return false;
      if (segment === "leads" && (row.orders > 0 || row.designs === 0)) return false;
      const digits=q.replace(/\D/g,"");
      return !q || `${row.name} ${row.email} ${row.phone ?? ""} ${row.team ?? ""}`.toLowerCase().includes(q) || (digits.length>=4 && (row.phone ?? "").replace(/\D/g,"").includes(digits));
    });
    next.sort((a, b) => {
      if (sort === "value") return b.spendCents - a.spendCents;
      if (sort === "orders") return b.orders - a.orders || b.designs - a.designs;
      if (sort === "name") return (a.name || a.email).localeCompare(b.name || b.email);
      return new Date(b.lastActivity).getTime() - new Date(a.lastActivity).getTime();
    });
    return next;
  }, [rows, search, segment, sort]);

  const visible = filtered.slice(0, limit);
  const setSegmentAndReset = (value: Segment) => { setSegment(value); setLimit(PAGE_SIZE); };

  return (
    <div>
      <div className="ws-list-title">
        <h2>Team directory</h2>
        <input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setLimit(PAGE_SIZE); }}
          placeholder="Search team, contact, email or phone" aria-label="Search customers" className="ws-search"/>
        <a className="ws-action" href="#customer-totals">Totals &amp; referrals ↓</a>
      </div>
      <div className="ws-list-filters">
        <select value={sort} onChange={(event) => { setSort(event.target.value as Sort); setLimit(PAGE_SIZE); }}
          aria-label="Sort customers">
            <option value="recent">Most recent</option>
            <option value="value">Highest value</option>
            <option value="orders">Most orders</option>
            <option value="name">Name A–Z</option>
          </select>
        <div className="ws-segments" role="group" aria-label="Customer segments">
          {([
            ["all", "All", counts.all],
            ["buyers", "Ordered", counts.buyers],
            ["repeat", "Repeat", counts.repeat],
            ["leads", "Design leads", counts.leads],
          ] as const).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSegmentAndReset(key)}
              aria-pressed={segment === key}
            >
              {label} <span className="ml-1 tabular-nums opacity-80">{count}</span>
            </button>
          ))}
        </div>
        <span aria-live="polite">{filtered.length.toLocaleString()} customer{filtered.length === 1 ? "" : "s"}</span>
        {(search || segment !== "all") && (
          <button type="button" onClick={() => { setSearch(""); setSegment("all"); setLimit(PAGE_SIZE); }} className="text-brand hover:text-foreground">Clear filters</button>
        )}
      </div>

      <section aria-label="Customers" className="ws-directory">
        <div className="ws-directory-head" aria-hidden="true"><span>Customer</span><span>Activity</span><span>Est. sales</span><span>Actions</span></div>
        {visible.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-sm text-foreground">No customers match those filters.</p>
            <button type="button" onClick={() => { setSearch(""); setSegment("all"); setLimit(PAGE_SIZE); }} className="mt-2 text-xs text-brand hover:text-foreground">Show everyone</button>
          </div>
        ) : (
          <div className="divide-y divide-line">
            {visible.map((row) => (
              <article key={row.email} className="ws-customer">
                <CustomerAvatar row={row}/>
                <div className="ws-identity">
                  <strong>{row.team || row.name || row.email}</strong>
                  {row.team && row.name && row.team !== row.name && <p>{row.name}</p>}
                  <a href={`mailto:${row.email}`}>{row.email}</a>
                  {row.phone && <a href={`tel:${row.phone.replace(/\D/g, "")}`}>{prettyPhone(row.phone)}</a>}
                </div>
                <div className="ws-relationship">
                  {row.orders > 0 && <span className="ws-tag" data-tone="green">{row.orders} order{row.orders === 1 ? "" : "s"}</span>}
                  {row.designs > 0 && <span className="ws-tag" data-tone="violet">{row.designs} design{row.designs === 1 ? "" : "s"}</span>}
                  {row.invoices>0 && <span className="ws-tag" data-tone="blue">{row.invoices} invoice{row.invoices===1?"":"s"}</span>}
                  {row.orders === 0 && row.designs === 0 && row.invoices===0 && <span className="ws-tag">Portal only</span>}
                </div>
                <div className="ws-value">
                  <strong>{row.spendCents > 0 ? money(row.spendCents) : "—"}</strong>
                  <p>Est. pre-tax sales</p>
                  <p>Active {fmtDate(row.lastActivity)}</p>
                </div>
                <div className="ws-customer-actions">
                    <CustomerProfile email={row.email} />
                    <AdminCustomerEditor email={row.email} onSaved={next => { if (search.trim()) setSearch(next); }} />
                    {row.phone && (
                      <Link href={`/admin/texts?to=${encodeURIComponent(row.phone)}&name=${encodeURIComponent(row.name)}`} className="rounded-md border border-brand/50 px-2.5 py-1.5 text-xs display text-brand hover:bg-brand/10">Text</Link>
                    )}
                    <a href={`mailto:${row.email}`} className="rounded-md border border-line px-2.5 py-1.5 text-xs display text-muted hover:border-brand/40 hover:text-foreground">Email</a>
                    {row.latestOrderId && <Link href={`/admin/team-order/${row.latestOrderId}`} className="rounded-md border border-line px-2.5 py-1.5 text-xs display text-muted hover:border-brand/40 hover:text-foreground">Order</Link>}
                    {row.latestDesignId && <Link href={`/admin/design-requests/${row.latestDesignId}`} className="rounded-md border border-line px-2.5 py-1.5 text-xs display text-muted hover:border-brand/40 hover:text-foreground">Design</Link>}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {visible.length < filtered.length && (
        <div className="mt-4 text-center">
          <button type="button" onClick={() => setLimit((current) => current + PAGE_SIZE)} className="rounded-lg border border-line px-5 py-2.5 text-sm display text-foreground hover:border-brand/50">
            Show {Math.min(PAGE_SIZE, filtered.length - visible.length)} more
          </button>
          <p className="mt-2 text-xs text-muted">Showing {visible.length} of {filtered.length}</p>
        </div>
      )}
    </div>
  );
}
