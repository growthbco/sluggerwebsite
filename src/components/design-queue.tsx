"use client";

import Link from "next/link";
import { PROFILE_CAMPAIGN } from "@/lib/business-profile";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { QueueControls, useQueuePanels } from "./queue-controls";
import { DesignerPriorityBadge, DesignerSchedulePanel, designerRank } from "./designer-schedule-panel";
import type { DesignerSchedule } from "@/lib/designer-schedule";
import type { Review } from "@/lib/design-queue-state";
import { AssignmentEditor } from "@/components/inbox-assignment";
import { ProofLightbox } from "@/components/proof-lightbox";
import type { AssignmentResult } from "@/lib/inbox-assignments";
import { getDesignQueueDetails } from "./design-queue-details";
import css from "./design-queue.module.css";
import { AdminArchiveButton } from "@/components/admin-archive-button";
import { AdminGalleryToggle } from "@/components/admin-gallery-toggle";
import { FollowedUpButton } from "@/components/admin-followed-up-button";
import { QUEUES, queueFilters, queueFor, type DesignQueueGroup, type QueueKey } from "./design-queue-filters";

const mainViews: QueueKey[] = ["active", "action", "review", "completed", "all"];
const otherViews: QueueKey[] = ["design", "waiting", "ready", "ordered", "overdue", "soon"];

export type AdminDesignRequestListItem = {
  id: string;
  reference: string;
  teamName: string;
  sport: string | null;
  estimatedPieces: string | null;
  schedule?: DesignerSchedule;
  thumbnail: string | null;
  preview: string;
  status: string;
  contactName: string;
  contactEmail: string;
  revisionsUsed: number;
  maxRevisions: number;
  neededBy: string | null;
  lastMessage: { from?: string; name?: string; at?: string } | null;
  source: string | null;
  archivedAt: string | null;
  archivedNote: string | null;
  hasApprovedDesign: boolean;
  galleryHidden: boolean;
  followedUpAt: string | null;
  updatedAt: string;
  needsAction: boolean;
  queueGroup?: DesignQueueGroup;
  review: Review | null;
  linkedOrder: { id: string; reference: string; status: string } | null;
};

type Item = AdminDesignRequestListItem;
type Detail = NonNullable<Awaited<ReturnType<typeof getDesignQueueDetails>>>;
type Proof = Detail["current"][number];
type Sort = "priority" | "designer" | "date" | "qty" | "name" | "updated";
const PAGE_SIZE = 7;

const STATUS_LABEL: Record<string, string> = {
  pending_payment: "Pending",
  submitted: "Submitted",
  in_design: "In design",
  proof_sent: "Proof sent",
  changes_requested: "Changes requested",
  approved: "Approved",
  ordered: "Order created",
  cancelled: "Cancelled",
};

const REVIEW_LABEL = {
  empty_roster: "Roster needed",
  missing_order: "No linked order",
  reply_hold: "Reminders on hold",
  check_replies: "Check replies",
  check_email: "Check email before archiving",
} satisfies Record<Review, string>;

const REVIEW_NOTE = {
  empty_roster: "Artwork approved. The roster is empty. Open the existing order for the roster link.",
  missing_order: "Artwork approved. Check with the customer about their roster and look for an existing order before starting another.",
  reply_hold: "Automatic proof reminders are on hold. Review the customer’s texts and email before following up.",
  check_replies: "Couldn’t check recent replies. Review texts and email before following up.",
  check_email: "Three reminders sent. Open the request and check the inbox for replies before deciding whether to archive.",
} satisfies Record<Review, string>;

const zone = "America/New_York";
const dateOnly = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: zone });
// In-hand dates come from a calendar field, saved at UTC midnight.
// Activity timestamps and the business day still use Eastern time.
const requestedDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const dayKey = new Intl.DateTimeFormat("sv-SE", { timeZone: zone });

function fmtDate(value?: string | null) {
  return value && Number.isFinite(Date.parse(value)) ? dateOnly.format(new Date(value)) : "—";
}

function inHand(value?: string | null, short = false) {
  if (!value || !Number.isFinite(Date.parse(value))) return "—";
  return (short ? shortDate : requestedDate).format(new Date(value));
}

function deadlineState(item: Item, today: number): "normal" | "overdue" | "soon" {
  if (!item.neededBy || item.archivedAt || item.queueGroup === "completed" || queueFor(item) === "ordered") return "normal";
  const days = (Date.parse(item.neededBy.slice(0, 10)) - today) / 86_400_000;
  return days < 0 ? "overdue" : days <= 7 ? "soon" : "normal";
}

function waitingOn(item: Item) {
  switch (queueFor(item)) {
    case "action": return "Slugger";
    case "design": return "Design team";
    case "waiting": return "Customer";
    case "ready": return item.linkedOrder ? "Roster / payment" : "Roster / order";
    default: return "—";
  }
}

function Stage({ item }: { item: Item }) {
  return (
    <span className="sq-stage" data-action={queueFor(item) === "action"}>
      {item.review ? REVIEW_LABEL[item.review] : item.queueGroup === "completed" ? "Completed" :
        STATUS_LABEL[item.status] ?? item.status.replace(/_/g, " ")}
    </span>
  );
}

function Thumbnail({ item }: { item: Item }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className={css.thumb} aria-hidden="true">
      {item.thumbnail && !broken
        ? <Image src={item.thumbnail} alt="" width={68} height={68} unoptimized onError={() => setBroken(true)} />
        : <svg viewBox="0 0 32 32" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
            <path d="M11 4 5 6l-4 8 6 3 2-3v14h14V14l2 3 6-3-4-8-6-2a5 5 0 0 1-10 0Z" />
            <path d="m3 11 6 3m14 0 6-3M9 24h14" />
          </svg>}
    </span>
  );
}

function ProofSet({ title, proofs, onZoom }: { title: string; proofs: Proof[]; onZoom: (proof: Proof) => void }) {
  if (!proofs.length) return null;
  return (
    <section>
      <h3 className={css.caption}>{title} · {proofs.length}</h3>
      <div className={`sq-proof-grid ${css.proofs}`}>
        {proofs.map((p, index) => (
          <button key={p.url} type="button" onClick={() => onZoom(p)}>
            <Image src={p.url} alt="" width={280} height={180} unoptimized />
            <span>{p.label || `Option ${index + 1} · Unlabeled`}</span>
            {p.approved && <strong className="text-green-300">Approved</strong>}
          </button>
        ))}
      </div>
    </section>
  );
}

function Proofs({ detail, onZoom }: { detail: Detail; onZoom: (proof: Proof) => void }) {
  const [compare, setCompare] = useState(false);
  const feedback = [
    ...detail.messages.filter(message => message.from === "client").map(message => ({ ...message, label: "Customer" })),
    ...detail.changes.map(change => ({ ...change, label: "Changes requested" })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  return (
    <>
      {feedback && (
        <blockquote className={css.quote}>
          <p className="line-clamp-4 whitespace-pre-line">{feedback.text || "See attachments in the conversation."}</p>
          <footer>{feedback.label} · {fmtDate(feedback.at)}</footer>
        </blockquote>
      )}
      {!detail.current.length && !detail.approved.length && (
        <section>
          <h3 className={css.caption}>Design brief</h3>
          <p className="line-clamp-4">{[detail.products, detail.colors, detail.vision].filter(Boolean).join(" · ") || "No artwork uploaded yet."}</p>
        </section>
      )}
      <div className={compare ? css.compare : "contents"}>
        <div className={compare ? "grid content-start gap-3" : "contents"}>
          <ProofSet title="Current options" proofs={detail.current} onZoom={onZoom} />
          <ProofSet title="Other approved artwork" proofs={detail.approved} onZoom={onZoom} />
        </div>
        {compare && <ProofSet title="Previous proofs" proofs={detail.history} onZoom={onZoom} />}
      </div>
      {detail.history.length > 0 && (
        <button className="sq-button" aria-expanded={compare} type="button" onClick={() => setCompare(!compare)}>
          {compare ? "Hide previous proofs" : "Compare proofs"} · {detail.history.length} previous
        </button>
      )}
    </>
  );
}

function History({ item, detail }: { item: Item; detail: Detail }) {
  const events: { label: string; at?: string | null; text?: string }[] = [
    { label: "Design requested", at: detail.createdAt },
    { label: "Latest proof sent", at: detail.proofSentAt },
    { label: "Artwork approved", at: detail.approvedAt },
    { label: "Order created", at: detail.orderedAt },
    { label: "Staff followed up", at: item.followedUpAt },
    { label: `Last reminder · ${detail.followUpsSent} sent`, at: detail.lastFollowUpAt },
    { label: "Archived", at: item.archivedAt },
    ...detail.changes.map(change => ({ label: "Changes requested", at: change.at, text: change.text })),
    ...detail.messages.map(message => ({ label: `${message.name} replied`, at: message.at })),
  ].filter(event => event.at).sort((a, b) => Date.parse(b.at!) - Date.parse(a.at!));
  return (
    <div className={css.timeline}>
      {detail.followUpSnoozedUntil && <p>Follow-ups snoozed until {fmtDate(detail.followUpSnoozedUntil)}</p>}
      {events.map((event, index) => (
        <div key={index}>
          <strong>{event.label}</strong> <span>{fmtDate(event.at)}</span>
          {event.text && <p className="whitespace-pre-line">{event.text}</p>}
        </div>
      ))}
    </div>
  );
}

type WorkspaceProps = {
  items: Item[];
  now: string;
  profileLast28?: number;
  restricted?: boolean;
  assignments?: AssignmentResult;
};

function RequestDetail({ item, restricted, assignments }: Pick<WorkspaceProps, "restricted" | "assignments"> & { item: Item }) {
  const router = useRouter();
  const [tab, setTab] = useState("Proofs");
  const [detail, setDetail] = useState<Detail | null>();
  const [attempt, setAttempt] = useState(0);
  const [zoom, setZoom] = useState<Proof | null>(null);
  const requestHref = `/admin/design-requests/${item.id}`;
  const order = !restricted && item.linkedOrder;
  const openOrder = order && ["ordered", "approved"].includes(item.status);
  const last = item.lastMessage;
  const lastActor = last?.from === "client" ? "Customer message" : last ? `${last.name || "Slugger"} replied` : "Updated";
  const hero = detail?.current.at(-1) ?? detail?.approved[0];
  const primary = item.review === "check_email"
    ? { label: "Review before archiving", tab: null }
    : item.review
    ? { label: item.review === "missing_order" ? "Follow up on roster" : "Review messages", tab: "messages" }
    : item.needsAction && last?.from === "client" && item.status !== "changes_requested"
    ? { label: "Reply to customer", tab: "messages" }
    : item.status === "submitted"
      ? { label: "Review brief", tab: "overview" }
      : item.status === "proof_sent" && !item.needsAction
        ? { label: "Follow up", tab: "messages" }
        : { label: item.status === "changes_requested" ? "Review changes" : "Manage proofs", tab: "proofs" };

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      getDesignQueueDetails(item.id).then(data => {
        if (active) setDetail(data);
      }).catch(() => {
        if (active) setDetail(null);
      });
    }, 100);
    return () => { active = false; window.clearTimeout(timer); };
  }, [item.id, attempt]);

  return (
    <>
      <header className={css.hero}>
        <div>
          <span className="font-mono text-xs text-brand">{item.reference}</span>
          <h2>{item.teamName}</h2>
          <p>{[!restricted && item.contactName, item.sport, item.estimatedPieces && `Est. ${item.estimatedPieces} pieces`].filter(Boolean).join(" · ")}</p>
        </div>
        {hero ? (
          <button type="button" aria-label="Enlarge artwork" onClick={() => setZoom(hero)}>
            <Thumbnail key={hero.url} item={{ ...item, thumbnail: hero.url }} />
          </button>
        ) : <Thumbnail item={item} />}
      </header>
      <nav className={css.tabs} aria-label="Design details">
        {["Proofs", "Messages", "History"].map(name => (
          <button key={name} type="button" aria-pressed={name === tab} onClick={() => setTab(name)}>{name}</button>
        ))}
      </nav>
      <div className={`sq-design-body ${css.body}`}>
        <div className="sq-context">
          <DesignerSchedulePanel designRequestId={item.id} schedule={item.schedule} readOnly={!!restricted} />
          {item.archivedAt && (
            <div className={css.quote}>
              Archived {fmtDate(item.archivedAt)}
              {!restricted && item.archivedNote && <p>{item.archivedNote}</p>}
            </div>
          )}
          {!restricted && !item.archivedAt && item.queueGroup === "review" && (
            <p className={css.quote}>Inactive review · Check recent email and texts before following up or archiving.</p>
          )}
          {!restricted && !item.archivedAt && item.queueGroup === "completed" && (
            <p className={css.quote}>Paid and delivered. Automatic archiving requires 60 quiet days, no reported issues, and clear email and Discord checks.</p>
          )}
          {item.review && <p className={css.quote}>{REVIEW_NOTE[item.review]}</p>}
          {tab === "Proofs" && (
            <div className={css.summary}>
              <div><Stage item={item} />{item.review
                ? <p>{STATUS_LABEL[item.status]}</p>
                : waitingOn(item) !== "—" && <p>Waiting on {waitingOn(item)}</p>}</div>
              <div>
                <strong>{inHand(item.neededBy)}</strong>
                <p>Requested in hand</p>
              </div>
            </div>
          )}
        </div>
        <div className="sq-work">
          {detail === undefined ? <div role="status" className={css.loading}><span className="sr-only">Loading design details…</span></div> : detail === null ? (
            <p role="alert">Couldn’t load details. <button type="button" className="text-brand" onClick={() => {
              setDetail(undefined);
              setAttempt(value => value + 1);
            }}>Try again</button></p>
          ) : tab === "Proofs" ? (
            <Proofs detail={detail} onZoom={setZoom} />
          ) : tab === "Messages" ? (
            <>
              <Link className="sq-primary" href={`${requestHref}?tab=messages`}>Open conversation &amp; reply</Link>
              <div className={css.timeline}>
                {!detail.messages.length && <p>No design messages yet.</p>}
                {detail.messages.slice().reverse().map((message, index) => (
                  <div key={index}>
                    <strong>{message.name}</strong> <span>{fmtDate(message.at)}</span>
                    <p className="whitespace-pre-line">{message.text}</p>
                    {message.attachmentCount > 0 && <Link className="text-brand" href={`${requestHref}?tab=messages`}>View attachments ({message.attachmentCount})</Link>}
                  </div>
                ))}
              </div>
            </>
          ) : <History item={item} detail={detail} />}
        </div>
        <div className="sq-resources">
          {tab === "Proofs" && (
            <>
              <div className="text-xs text-muted">
                <p>Revisions {item.revisionsUsed}/{item.maxRevisions} · {lastActor} {fmtDate(last?.at ?? item.updatedAt)}</p>
                {item.linkedOrder && (
                  <p className="mt-1">
                    {order ? <Link className="text-brand" href={`/admin/team-order/${order.id}`}>{order.reference}</Link> : item.linkedOrder.reference}
                    {" · "}{item.linkedOrder.status.replace(/_/g, " ")}
                  </p>
                )}
              </div>
              {assignments && !item.archivedAt && (
                "error" in assignments ? <p className="text-xs text-muted">{assignments.error}</p> :
                <AssignmentEditor id={item.id} board={assignments} restricted={!!restricted} channel="email"
                  reload={async () => router.refresh()} onSave={() => router.refresh()} />
              )}
              {!item.archivedAt && item.status !== "cancelled" && (
                <div className={css.actions}>
                  {openOrder && order
                    ? <Link className="sq-primary" href={`/admin/team-order/${order.id}`}>{item.review === "empty_roster" ? "Open order & roster" : "Open order"}</Link>
                    : <Link className="sq-primary" href={primary.tab ? `${requestHref}?tab=${primary.tab}` : requestHref}>{primary.label}</Link>}
                  {openOrder || primary.tab !== "messages"
                    ? <Link className="sq-button" href={`${requestHref}?tab=messages`}>Message</Link>
                    : <Link className="sq-button" href={`${requestHref}?tab=proofs`}>Manage proofs</Link>}
                </div>
              )}
              <div className={css.links}>
                <Link href={`${requestHref}?tab=overview`}>Design brief</Link>
                {!restricted && detail?.approvalUrl && <a href={detail.approvalUrl} target="_blank" rel="noopener noreferrer">Customer page ↗</a>}
              </div>
            </>
          )}
          <div className={css.links}>
            <Link href={requestHref}>Open request →</Link>
            {!restricted && item.archivedAt && <AdminArchiveButton kind="design_request" id={item.id} archived />}
            {!restricted && !item.archivedAt && item.review !== "check_email" && (item.needsAction || item.followedUpAt) && <FollowedUpButton id={item.id} followedUp={Boolean(item.followedUpAt)} />}
          </div>
          {!restricted && (
            <details className={css.more}>
              <summary aria-label={`More actions for ${item.teamName}`}>More actions</summary>
              <p>{item.contactEmail}</p>
              <p>Source · {item.source?.split(" → ")[0] || "Unknown"}</p>
              {!item.archivedAt && <div className="mt-2 flex flex-wrap gap-2">
                {item.status === "approved" && item.hasApprovedDesign && <AdminGalleryToggle designId={item.id} hidden={item.galleryHidden} />}
                <AdminArchiveButton kind="design_request" id={item.id} archived={false} />
              </div>}
            </details>
          )}
        </div>
      </div>
      {zoom && <ProofLightbox src={zoom.url} alt={zoom.label || item.teamName} onClose={() => setZoom(null)} />}
    </>
  );
}

export function AdminDesignRequestWorkspace({ items, now, profileLast28, restricted = false, assignments }: WorkspaceProps) {
  const [gallery, setGallery] = useState(false);
  const [queue, setQueue] = useState<QueueKey>("active");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>(restricted ? "designer" : "priority");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState("");
  const board = assignments && "byThread" in assignments ? assignments : null;

  const rows = useMemo(() => {
    const today = Date.parse(dayKey.format(new Date(now)));
    return items.map(item => {
      const owner = board?.byThread[item.id]?.assignee;
      const assignee = owner ? board?.people[owner] ?? "Inactive account" : "";
      const deadline = deadlineState(item, today);
      const rank = deadline === "overdue" ? 0 : deadline === "soon" ? 1 : item.neededBy ? 2 : 3;
      const terms = [item.teamName, item.reference, item.sport, item.linkedOrder?.reference, assignee,
        item.review && REVIEW_LABEL[item.review],
        ...(!restricted ? [item.contactName, item.contactEmail] : [])].join(" ").toLowerCase();
      return { item, terms, assignee, deadline, rank, filters: queueFilters(item, deadline), qty: parseInt(item.estimatedPieces ?? "", 10) || 0 };
    });
  }, [items, now, board, restricted]);

  const { filtered, counts } = useMemo(() => {
    const query = search.trim().toLowerCase();
    const counts = Object.fromEntries(Object.keys(QUEUES).map(key => [key, 0])) as Record<QueueKey, number>;
    const filtered = rows.filter(row => {
      if (query && !row.terms.includes(query)) return false;
      row.filters.forEach(key => counts[key]++);
      return row.filters.has(queue);
    });
    filtered.sort((a, b) => {
      if (sort === "date") return (a.item.neededBy || "z").localeCompare(b.item.neededBy || "z");
      if (sort === "qty") return b.qty - a.qty;
      if (sort === "name") return a.item.teamName.localeCompare(b.item.teamName, "en-US");
      const recent = b.item.updatedAt.localeCompare(a.item.updatedAt);
      if (sort === "updated" || queue === "archived") return recent;
      if (sort === "designer") return designerRank(a.item.schedule) - designerRank(b.item.schedule) || a.rank - b.rank || recent;
      return Number(b.item.needsAction) - Number(a.item.needsAction) || a.rank - b.rank || recent;
    });
    return { filtered, counts };
  }, [rows, search, queue, sort]);

  // Preserve the selection when a follow-up or assignment reorders the queue.
  const index = filtered.findIndex(row => row.item.id === selected);
  const currentPage = index >= 0 ? Math.floor(index / PAGE_SIZE) : Math.min(page, Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1));
  const start = currentPage * PAGE_SIZE;
  const visible = filtered.slice(start, start + PAGE_SIZE);
  const picked = filtered[index];
  const current = (picked ?? visible[0])?.item;

  function reset(nextPage = 0) {
    setSelected("");
    setPage(nextPage);
  }
  function filterButton(key: QueueKey) {
    return (
      <button type="button" key={key} onClick={() => { setQueue(queue === key ? "active" : key); reset(); }} aria-pressed={queue === key}>
        {QUEUES[key]} <span>{counts[key]}</span>
      </button>
    );
  }
  const { list, panel, select, back } = useQueuePanels(setSelected, reset, currentPage);

  return (
    <>
      <div className="sq-bar">
        <h1 className="sq-title grow">Design requests</h1>
        <button type="button" className={`sq-button ${css.galleryToggle}`} aria-label="Artwork gallery" aria-pressed={gallery}
          title={gallery ? "Switch to list" : "Switch to gallery"} onClick={() => setGallery(value => !value)}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4">
            {gallery ? <path d="M1 3h14M1 8h14M1 13h14"/> : <path d="M1 1h5v5H1zM10 1h5v5h-5zM1 10h5v5H1zM10 10h5v5h-5z"/>}
          </svg>
          <span>{gallery ? "List" : "Gallery"}</span>
        </button>
        <label className={css.search}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" />
          </svg>
          <input type="search" aria-label="Search design requests" value={search}
            onChange={event => { setSearch(event.target.value); reset(); }}
            placeholder={restricted ? "Search team or ID" : "Team, name or ID"} />
        </label>
        {!restricted && <Link className="sq-primary" href="/design"><span aria-hidden="true">+</span> New request</Link>}
      </div>
      {!restricted && profileLast28 !== undefined && (
        <section aria-label="Google Business Profile requests" className="sq-panel mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-sm">
          <div className="grow">
            <h2 className="font-semibold">Google Business Profile</h2>
            <p className="text-xs text-muted">Submitted requests from Google Maps and Search, including archived requests.</p>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-muted">
            <p><strong className="block text-xl text-foreground tabular-nums">{profileLast28}</strong>Last 28 days</p>
            <p><strong className="block text-xl text-foreground tabular-nums">{items.length}</strong>Since tracking began</p>
          </div>
          <Link className="sq-button" href="/admin/design-requests">Show all sources</Link>
        </section>
      )}
      <div className={`sq-split ${picked ? css.focused : ""}`} data-picked={!!picked} data-results={filtered.length} data-visible={visible.length}>
        <section data-gallery={gallery && filtered.length > 1} ref={list} className={`sq-panel ${css.list}`} aria-label="Design request queues">
          <QueueControls label="Filter design requests" filtersClass={css.filters} toolsClass={css.tools}
            active={sort !== (restricted ? "designer" : "priority") || !mainViews.includes(queue)}
            filters={mainViews.map(filterButton)}>
            <select aria-label="Filter by stage or deadline" value={otherViews.includes(queue) ? queue : ""}
              onChange={event => { setQueue((event.target.value || "active") as QueueKey); reset(); }}>
              <option value="">Stage or date</option>
              {otherViews.map(key => <option key={key} value={key}>{QUEUES[key]} ({counts[key]})</option>)}
            </select>
            {!restricted && (counts.email > 0 || queue === "email") && filterButton("email")}
            {filterButton("archived")}
            {!restricted && profileLast28 === undefined && (
              <Link href={`/admin/design-requests?source=${PROFILE_CAMPAIGN}`} prefetch={false}
                className="inline-flex min-h-8 items-center font-semibold hover:underline">
                Google Business Profile
              </Link>
            )}
            <select value={sort} aria-label="Sort queue" onChange={event => { setSort(event.target.value as Sort); reset(); }}>
              <option value="priority">Action first</option>
              <option value="designer">Designer priority</option>
              <option value="date">In-hand date</option>
              <option value="qty">Quantity</option>
              <option value="name">Team name</option>
              <option value="updated">Last updated</option>
            </select>
          </QueueControls>
          {filtered.length === 1 && (queue !== "active" || search) && (
            <button type="button" className="sq-clear" onClick={() => { reset(); setQueue("active"); setSearch(""); }}>Clear filters</button>
          )}
          <div className={`${css.row} ${css.head}`} aria-hidden="true">
            <span>Team / latest update</span>
            <span>Stage / {board ? "assignee" : "waiting on"}</span>
            <span className="text-right">In hand</span>
          </div>
          <div className={css.entries}>
            {visible.map(({ item, assignee, deadline }) => (
              <button type="button" key={item.id} data-request={item.id} aria-label={`View ${item.teamName} · ${item.reference}${item.review ? " · " + REVIEW_LABEL[item.review] : ""}`}
                title={[item.reference, !restricted && item.contactName, item.preview].filter(Boolean).join(" · ")}
                className={`${css.row} ${css.entry} crm-list-row`} aria-pressed={item.id === current?.id} onClick={() => select(item.id)}>
                <span className={css.who}>
                  <Thumbnail item={item} />
                  <span className="min-w-0">
                    <strong className="block truncate">{item.teamName}</strong>
                    {item.schedule?.priority !== "standard" && <DesignerPriorityBadge schedule={item.schedule} />}
                    <span className={css.meta}>{item.archivedNote || item.preview || [item.reference, !restricted && item.contactName].filter(Boolean).join(" · ")}</span>
                  </span>
                </span>
                <span className={css.stageCell}>
                  <Stage item={item} />
                  <span className={css.meta}>{board ? assignee || "Unassigned" : waitingOn(item)}</span>
                </span>
                <span className={css.due} data-deadline={deadline}>
                  <strong title={inHand(item.neededBy)}>{inHand(item.neededBy, true)}</strong>
                  <span className={css.meta}>{deadline === "overdue" ? "Overdue" : deadline === "soon" ? "Due soon" : item.revisionsUsed ? `Rev. ${item.revisionsUsed}` : item.thumbnail ? "Proof" : "Brief"}</span>
                </span>
                <span aria-hidden="true" className={css.arrow}>›</span>
              </button>
            ))}
          </div>
          {!visible.length && (
            <div className="px-5 py-12 text-center text-sm">
              {profileLast28 !== undefined && !items.length ? (
                <p>No design requests from your Google Business Profile yet.</p>
              ) : (
                <>
                  <p>{search ? "No matching requests in this view." : queue === "active" ? "No active requests." : `No requests in ${QUEUES[queue].toLowerCase()}.`}</p>
                  <div className="mt-2 flex flex-wrap justify-center gap-x-5 text-brand">
                    {counts.all > 0 && queue !== "all" && <button type="button"
                      onClick={() => { reset(); setQueue("all"); }}>{search ? "Show matches in All" : "View all requests"} ({counts.all})</button>}
                    {counts.archived > 0 && queue !== "archived" && <button type="button"
                      onClick={() => { reset(); setQueue("archived"); }}>View archived requests ({counts.archived})</button>}
                    {(search || queue !== "active") && <button type="button"
                      onClick={() => { reset(); setQueue("active"); setSearch(""); }}>Clear filters</button>}
                  </div>
                </>
              )}
            </div>
          )}
          <footer className={css.footer}>
            <span aria-live="polite">{filtered.length > 0 && `${start + 1}–${start + visible.length} of `}{filtered.length} requests</span>
            <button type="button" className="sq-button" disabled={currentPage === 0} aria-label="Previous page" onClick={() => reset(currentPage - 1)}>‹</button>
            <button type="button" className="sq-button" disabled={start + PAGE_SIZE >= filtered.length} aria-label="Next page" onClick={() => reset(currentPage + 1)}>›</button>
          </footer>
        </section>
        {current && (
          <aside ref={panel} tabIndex={-1} aria-label="Selected design request" className={`sq-panel ${css.panel}`}
            onClickCapture={() => { if (!picked) setSelected(current.id); }}>
            <button type="button" className={css.back} onClick={back}>← Back to requests</button>
            <RequestDetail key={`${current.id}:${current.updatedAt}`} item={current} restricted={restricted} assignments={assignments} />
          </aside>
        )}
      </div>
    </>
  );
}
