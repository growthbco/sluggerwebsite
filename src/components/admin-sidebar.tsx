"use client";

import Link from "next/link";
import Image from "next/image";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { WorkspaceControls } from "./workspace";
import { usePathname } from "next/navigation";
import { QueueNav } from "./queue-shell";
import { AdminIcon } from "@/components/admin-icons";

// The persistent admin nav: one place to reach everything, grouped the way
// the work actually flows. Page items highlight when you're on them.
const GROUPS: { title: string; items: { href: string; label: string; icon: string; designerOnly?: boolean }[] }[] = [
  {
    title: "Workspace",
    items: [
      { href: "/admin/inbox", label: "Inbox", icon: "chat" },
      { href: "/admin/pipeline", label: "Pipeline", icon: "pipeline" },
      { href: "/admin/customers", label: "Customers", icon: "users" },
      { href: "/admin/payments", label: "Payments", icon: "card" },
    ],
  },
  {
    title: "Daily work",
    items: [
      { href: "/admin", label: "Today", icon: "grid" },
      { href: "/admin/texts", label: "Text & email tools", icon: "chat" },
      { href: "/admin/follow-ups", label: "Call Queue", icon: "phone" },
      { href: "/admin/calls", label: "Calls", icon: "phone" },
    ],
  },
  {
    title: "Orders & artwork",
    items: [
      { href: "/admin/design-requests", label: "Design requests", icon: "pen" },
      { href: "/admin/team-orders", label: "Team orders", icon: "box" },
      { href: "/admin/order-issues", label: "Order Issue Reviews", icon: "receipt" },
      { href: "/admin/designer-tracking", label: "Production Tracking", icon: "truck", designerOnly: true },
      { href: "/admin/design-lab", label: "Design Lab Leads", icon: "flask" },
      { href: "/admin/stores", label: "Team Stores", icon: "store" },
      { href: "/admin/shop-orders", label: "Shop Orders", icon: "cart" },
      { href: "/admin/pickup", label: "Schedule Pickup", icon: "truck" },
    ],
  },
  {
    title: "Marketing",
    items: [{ href: "/admin/marketing", label: "Content queue", icon: "megaphone" }],
  },
  {
    title: "Financials",
    items: [
      { href: "/admin/invoice/new", label: "Customer invoice", icon: "invoice" },
      { href: "/admin/invoices", label: "Designer Invoices", icon: "receipt" },
      { href: "/admin/designer-invoices", label: "My invoices", icon: "receipt", designerOnly: true },
      { href: "/admin/awaiting-payment", label: "Awaiting Payment", icon: "clock" },
    ],
  },
  {
    title: "Settings",
    items: [
      { href: "/admin/assistant", label: "AI Assistant", icon: "sparkle" },
      { href: "/admin/settings", label: "Users & Settings", icon: "gear" },
    ],
  },
];

// What a designer's sidebar shows: conversations, job artwork, production,
// tracking, and their own invoices. Broader CRM, calls, leads, and money stay
// out.
const DESIGNER_HREFS = new Set([
  "/admin",
  "/admin/texts",
  "/admin/design-requests",
  "/admin/team-orders",
  "/admin/designer-tracking",
  "/admin/designer-invoices",
]);
const FOLLOW_UP_HREFS = new Set(["/admin/follow-ups"]);
const OWNER_ONLY_HREFS = new Set(["/admin/settings"]);

export function AdminSidebar({ role = "staff", userName }: { role?: "owner" | "staff" | "designer" | "follow_up"; userName?: string }) {
  const pathname = usePathname();
  const controls = useContext(WorkspaceControls);
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const finder = useRef<HTMLInputElement>(null);
  function openMenu() {
    dialog.current?.showModal();
    finder.current?.focus();
  }
  useEffect(() => {
    function jump(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k" ||
          !dialog.current || document.querySelector('dialog[open], [aria-modal="true"]')) return;
      event.preventDefault();
      openMenu();
    }
    window.addEventListener("keydown", jump);
    return () => window.removeEventListener("keydown", jump);
  }, []);
  const [inboxCount, setInboxCount] = useState(0);

  // Reuse the inbox's actual count without polling a second time from the rail.
  useLayoutEffect(() => {
    const update = (event: Event) => {
      const count = (event as CustomEvent<number>).detail;
      if (Number.isSafeInteger(count) && count >= 0) setInboxCount(count);
    };
    window.addEventListener("slugger:inbox-count", update);
    return () => window.removeEventListener("slugger:inbox-count", update);
  }, []);

  if (pathname === "/admin/login" || !controls) return null;
  const { compact, dark, toggleRail, changeTheme } = controls;
  const staff = role === "owner" || role === "staff";
  const home = staff ? "/admin/inbox" : role === "designer" ? "/admin" : "/admin/follow-ups";

  const visible = (href: string) => {
    if (OWNER_ONLY_HREFS.has(href)) return role === "owner";
    if (role === "designer") return DESIGNER_HREFS.has(href);
    if (role === "follow_up") return FOLLOW_UP_HREFS.has(href);
    return true;
  };
  const groups = GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((it) => (role === "designer" ? visible(it.href) : !it.designerOnly && visible(it.href))),
  })).filter((g) => g.items.length > 0);

  const current = pathname.startsWith("/admin/team-order/") ? "/admin/team-orders"
    : pathname.startsWith("/admin/order/") ? "/admin/shop-orders"
    : pathname.replace(/^(\/admin\/(?:customers|design-requests|order-issues|stores))\/.+$/, "$1");
  const allItems = groups.flatMap(g => g.items);
  const currentLabel = allItems.find(it => it.href === current)?.label ?? "Workspace";
  // Build every navigation surface from the same role-filtered destinations.
  const pinned = staff ? [
    { title: "Workspace", hrefs: ["/admin", "/admin/inbox", "/admin/calls", "/admin/customers"] },
    { title: "Orders", hrefs: ["/admin/team-orders", "/admin/design-requests", "/admin/pipeline", "/admin/payments"] },
    { title: "Marketing", hrefs: ["/admin/marketing"] },
  ] : [{ title: "Workspace", hrefs: allItems.map(item => item.href) }];
  const pinnedHrefs = new Set(pinned.flatMap(group => group.hrefs));
  const more = groups.map(group => ({ ...group, items: group.items.filter(item => !pinnedHrefs.has(item.href)) }))
    .filter(group => group.items.length > 0);
  const matching = groups.map(group => ({ ...group, items: group.items.filter(item =>
    item.label.toLowerCase().includes(query.trim().toLowerCase())) })).filter(group => group.items.length);
  const currentGroup = pinned.find(group => group.hrefs.includes(current))?.title
    || groups.find(group => group.items.some(item => item.href === current))?.title || "Workspace";
  const name = userName?.trim() || "Staff";
  const initials = name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
  const roleName = { owner: "Owner", designer: "Designer", staff: "Staff", follow_up: "Follow-up VA" }[role];

  function link(item: typeof allItems[number]) {
    const count = item.href === "/admin/inbox" ? inboxCount : 0;
    return <Link key={item.href} href={staff && item.href === "/admin" ? "/admin?view=today" : item.href}
      onClick={() => dialog.current?.close()} aria-current={item.href === current ? "page" : undefined}
      className="crm-destination">
      <AdminIcon name={item.icon} /><span>{item.label}</span>
      {count > 0 && <b className="crm-count" title={String(count)}>{count > 99 ? "99+" : count}</b>}
    </Link>;
  }

  return <>
    <nav className="crm-rail" aria-label="Workspace">
      <Link className="crm-logo" href={home}>
        <Image src="/slugger-logo.png" alt="Slugger Athletics" width={112} height={70} priority />
      </Link>
      <div className="crm-nav-links" id="workspace-links">
        <button type="button" className="crm-finder" aria-haspopup="dialog" onClick={openMenu}>
          <AdminIcon name="search" className="size-4" /> Jump to <kbd>⌘ K</kbd>
        </button>
        {pinned.map(group => <div key={group.title} className="crm-pinned">
          <p>{group.title}</p>
          {group.hrefs.map(href => {
            const item = allItems.find(it => it.href === href);
            return item && link(item);
          })}
        </div>)}
        {!!more.length && <div className="crm-tools">
          {more.map(g => (
            <details key={g.title} open={g.items.some(it => it.href === current)}>
              <summary>{g.title}</summary>
              {g.items.map(link)}
            </details>
          ))}
        </div>}
      </div>
      <button className="crm-theme" type="button" onClick={changeTheme} aria-label="Dark mode" aria-pressed={dark}>
        <AdminIcon name={dark ? "sun" : "moon"} className="size-4" /> {dark ? "Light" : "Dark"} mode
      </button>
      <div className="crm-profile" title={name + " · " + roleName}>
        <b aria-hidden="true">{initials}</b>
        <div>{name}<small>{roleName}</small></div>
      </div>
    </nav>
    <header className="crm-page-bar" data-inbox={pathname === "/admin/inbox"}>
      <button className="crm-collapse" type="button" onClick={toggleRail} aria-controls="workspace-links"
        aria-expanded={!compact} aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}><AdminIcon name="sidebar" className="size-[18px]" /></button>
      {pathname === "/admin/team-orders" || pathname === "/admin/design-requests"
        ? <QueueNav page={pathname === "/admin/team-orders" ? "orders" : "designs"} />
        : <strong>{currentGroup !== currentLabel && <span>{currentGroup} <span aria-hidden="true">/</span> </span>}{currentLabel}</strong>}
      <button className="crm-menu" type="button" aria-haspopup="dialog" onClick={openMenu}>☰ Menu</button>
    </header>
    <dialog ref={dialog} onClose={() => setQuery("")} className="crm-route-menu" aria-label="Workspace menu">
      <div>
        <strong>{name} · {roleName}</strong>
        <button type="button" onClick={() => dialog.current?.close()}>Close ×</button>
      </div>
      <button type="button" onClick={changeTheme} aria-label="Dark mode" aria-pressed={dark}>
        {dark ? "☀ Light mode" : "☾ Dark mode"}
      </button>
      <input ref={finder} type="search" value={query} onChange={event => setQuery(event.target.value)}
        placeholder="Find a page" aria-label="Find a page" onKeyDown={event => {
          if (event.key === "Enter") dialog.current?.querySelector<HTMLAnchorElement>("nav a")?.click();
        }} />
      <nav aria-label="All destinations">
        {!matching.length && <p role="status" className="p-4 text-muted">No matching pages</p>}
        {matching.map(g => <section key={g.title}><h2>{g.title}</h2>{g.items.map(link)}</section>)}
      </nav>
    </dialog>
  </>;
}
