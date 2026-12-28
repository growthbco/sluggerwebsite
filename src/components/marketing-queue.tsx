"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { AdminIcon } from "./admin-icons";
import {
  channels,
  platforms,
  limits,
  stages,
  checkChange,
  makePost,
  coverage,
  type Entry,
  type Post,
  type Stage,
  type Change,
  type Result,
  type Channel,
} from "@/lib/marketing";
import "./marketing-queue.css";

function date(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function Badge({ channel }: { channel: Channel }) {
  return (
    <span className={"mq-badge " + channel} aria-hidden="true">
      {channel === "instagram" ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2">
          <rect x="4" y="4" width="16" height="16" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17" cy="7.5" r=".45" />
        </svg>
      ) : channel === "facebook" ? (
        "f"
      ) : (
        "G"
      )}
    </span>
  );
}

function Artwork({ src, alt }: { src: string; alt: string }) {
  // Staff-approved assets can vary in size and must not go through an image proxy.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" />;
}

function SocialPreview({ post, art }: { post: Post; art: string | null }) {
  const ig = post.channel === "instagram";
  const picture = art && <Artwork src={art} alt="Selected proof for this post" />;
  return (
    <aside className="mq-preview">
      <div className="mq-row">
        <strong>Post preview</strong>
        <span>{stages[post.stage]}</span>
      </div>
      <article className="mq-card">
        <header>
          <Image alt="" src="/slugger-logo.png" width={40} height={40} unoptimized />
          <div>
            <strong>{ig ? "sluggerathletics" : "Slugger Athletics"}</strong>
            <small>{post.market || channels[post.channel]}</small>
          </div>
          <Badge channel={post.channel} />
        </header>
        {ig && picture}
        <p>
          {ig && <b>sluggerathletics </b>}
          {post.caption || "Your caption will appear here."}
        </p>
        {!ig && picture}
      </article>
      <small>Preview only. Nothing publishes automatically.</small>
    </aside>
  );
}

type Filter = Stage | "all";
type Changes = Record<string, { post: Post; permission: boolean }>;
type QueueProps = { initial: Entry[]; saveAction?: (change: Change) => Promise<Result>; preview?: boolean };
export function MarketingQueue({ initial, saveAction, preview = false }: QueueProps) {
  const [entries, setEntries] = useState(initial);
  const [drafts, setDrafts] = useState<Changes>({});
  const [id, setId] = useState(initial[0]?.id);
  const [channel, setChannel] = useState<Channel>("facebook");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [showStats, setStats] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [record, setRecord] = useState(false);
  const [mobileList, setList] = useState(false);
  const visible = entries.filter(
    (e) =>
      [
        e.team,
        e.reference,
        e.market,
        e.sport,
        e.service,
        ...e.products,
        ...Object.values(e.posts).map((p) => p.market),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (filter === "all" || Object.values(e.posts).some((p) => p.stage === filter)),
  );
  const job = visible.find((e) => e.id === id) ?? visible[0];
  const matching = (e: Entry) => platforms.find((c) => e.posts[c].stage === filter);
  const active =
    job && filter !== "all" && job.posts[channel].stage !== filter ? (matching(job) ?? channel) : channel;
  const key = job?.id + "-" + active;
  const saved = job?.posts[active];
  const post = drafts[key]?.post ?? saved;
  const permission = drafts[key]?.permission ?? false;
  const editing = post?.stage === "draft";
  const art = job?.images.includes(post?.artwork ?? "") ? post.artwork : null;
  const issue = editing && checkChange(job, saved, { ...post, stage: "ready" }, true);
  const groups = useMemo(() => (showStats ? coverage(entries) : []), [entries, showStats]);
  const pending = entries.reduce(
    (n, e) => n + Object.values(e.posts).filter((p) => p.stage === "draft").length,
    0,
  );
  function clear() {
    setRecord(false);
    setMessage("");
  }
  function edit(values: Partial<Post>, ok = permission) {
    clear();
    setDrafts((old) => ({ ...old, [key]: { post: { ...post, ...values }, permission: ok } }));
  }
  function select(e: Entry, c: Channel) {
    clear();
    setId(e.id);
    setChannel(c);
    setList(false);
  }
  function reset() {
    setEntries(initial);
    setDrafts({});
    setQuery("");
    setFilter("all");
    setStats(false);
    setId(initial[0]?.id);
    setChannel("facebook");
    setList(false);
    clear();
  }
  async function commit(stage: Stage) {
    if (busy) return;
    const next = { ...post, stage, market: post.market.trim() };
    const why = checkChange(job, saved, next, permission);
    if (why) {
      setMessage(why);
      return;
    }
    setBusy(true);
    try {
      const result: Result = preview
        ? {
            post: {
              ...next,
              revision: saved.revision + 1,
              postedAt: stage === "posted" ? new Date().toISOString() : null,
            },
          }
        : await saveAction!({ orderId: job.id, post: next, permission });
      if ("error" in result) {
        setMessage(result.error);
        return;
      }
      setEntries((old) =>
        old.map((e) => (e.id === job.id ? { ...e, posts: { ...e.posts, [active]: result.post } } : e)),
      );
      setDrafts((old) => {
        const copy = { ...old };
        delete copy[key];
        return copy;
      });
      setId(job.id);
      setChannel(active);
      setFilter("all");
      setQuery("");
      setRecord(false);
      setMessage(
        {
          draft: "Draft saved.",
          ready: "Ready to post manually.",
          posted: "Recorded as posted. Nothing was sent.",
          skipped: "Skipped. You can reopen this draft.",
        }[stage],
      );
    } catch {
      setMessage("Could not save. Your edits are still here.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mq">
      <div className="mq-heading">
        <div>
          <h1 className="display">Content queue</h1>
          <p>Review posts from delivered orders and completed pickups.</p>
        </div>
        {preview && (
          <div className="mq-demo">
            Sample orders <button onClick={reset}>Reset preview</button>
          </div>
        )}
      </div>
      <fieldset disabled={busy}>
        <nav className="mq-views" aria-label="Marketing views">
          <button aria-pressed={!showStats} onClick={() => setStats(false)}>
            Queue <span>{pending} drafts</span>
          </button>
          <button aria-pressed={showStats} onClick={() => setStats(true)}>
            Coverage
          </button>
        </nav>
        {showStats ? (
          <div className="mq-box mq-stats">
            <h2 className="display">Location &amp; service coverage</h2>
            <p>
              Saved posts and suggested drafts for eligible orders. Posted counts only include posts recorded
              manually. Skipped posts and missing locations are excluded.
            </p>
            <div>
              <table>
                <thead>
                  <tr>
                    {["Market", "Service", "Drafts", "Ready", "Posted", "Channels posted", "Last posted"].map(
                      (h) => (
                        <th key={h}>{h}</th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => (
                    <tr key={g.market + g.service}>
                      <td>
                        <button
                          onClick={() => {
                            setFilter("all");
                            setQuery(g.market);
                            setStats(false);
                            setList(true);
                            clear();
                          }}
                        >
                          {g.market}
                        </button>
                      </td>
                      <td>{g.service}</td>
                      <td>{g.draft}</td>
                      <td>{g.ready}</td>
                      <td>{g.posted}</td>
                      <td>
                        {[...g.channels].map((c) => (
                          <span title={channels[c]} key={c} aria-label={channels[c]}>
                            <Badge channel={c} />
                          </span>
                        ))}
                        {!g.posted && "—"}
                      </td>
                      <td>{g.last ? date(g.last) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!groups.length && <p>No locations to show yet.</p>}
          </div>
        ) : (
          <div className="mq-layout" data-list={mobileList || !job}>
            <aside className="mq-box mq-orders">
              <div className="mq-tools">
                <div className="mq-row">
                  <strong>Orders ({visible.length})</strong>
                  <select
                    aria-label="Filter by status"
                    value={filter}
                    onChange={(e) => {
                      clear();
                      setFilter(e.target.value as Filter);
                    }}
                  >
                    <option value="all">All statuses</option>
                    {Object.entries(stages).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <label>
                  <AdminIcon name="search" />
                  <input
                    type="search"
                    value={query}
                    placeholder="Search teams, cities, sports"
                    aria-label="Search orders"
                    onChange={(e) => {
                      clear();
                      setQuery(e.target.value);
                    }}
                  />
                </label>
              </div>
              <div className="mq-results">
                {visible.map((e) => {
                  const posts = Object.values(e.posts);
                  const count = (s: Stage) => posts.filter((p) => p.stage === s).length;
                  return (
                    <button
                      className="mq-order"
                      key={e.id}
                      aria-pressed={e === job}
                      onClick={() => select(e, matching(e) ?? "facebook")}
                    >
                      {e.images.length ? (
                        <Artwork src={e.images[0]} alt="" />
                      ) : (
                        <span className="mq-blank">
                          <AdminIcon name="box" />
                        </span>
                      )}
                      <span>
                        <strong>{e.team}</strong>
                        <small>
                          {e.market || "Add city"} · {e.sport}
                        </small>
                        <small>
                          {[
                            count("draft") && count("draft") + " drafts",
                            count("ready") && count("ready") + " ready",
                            count("posted") && count("posted") + " posted",
                          ]
                            .filter(Boolean)
                            .join(" · ")
                            .replace("1 drafts", "1 draft") || "Skipped"}
                        </small>
                      </span>
                    </button>
                  );
                })}
              </div>
              {!visible.length && (
                <p>{entries.length ? "No matching orders." : "No completed orders yet."}</p>
              )}
            </aside>
            {job && (
              <section className="mq-box mq-detail">
                <button className="mq-mobile" onClick={() => setList(true)}>
                  ← Browse orders ({visible.length})
                </button>
                <div className="mq-title mq-row">
                  <div>
                    <h2 className="display">{job.team}</h2>
                    <p>
                      {job.service} · {job.pickup ? "Picked up" : "Delivered"} {date(job.completed)}
                    </p>
                  </div>
                  {preview ? (
                    <small>{job.reference}</small>
                  ) : (
                    <Link target="_blank" rel="noopener" href={"/admin/team-order/" + job.id}>
                      {job.reference} ↗
                    </Link>
                  )}
                </div>
                <nav className="mq-channels" aria-label="Post channel">
                  {platforms.map((c) => (
                    <button
                      key={c}
                      aria-pressed={c === active}
                      onClick={() => {
                        setFilter("all");
                        select(job, c);
                      }}
                    >
                      <Badge channel={c} />
                      <span>{channels[c]}</span>
                      <small>{drafts[job.id + "-" + c] ? "Unsaved" : stages[job.posts[c].stage]}</small>
                    </button>
                  ))}
                </nav>
                <div className="mq-compose">
                  <div className="mq-editor">
                    <label>
                      Target location
                      <input
                        value={post.market}
                        maxLength={70}
                        readOnly={!editing}
                        placeholder="City, ST"
                        onChange={(e) => {
                          const market = e.target.value;
                          edit({
                            market,
                            ...(post.caption === makePost(job, active, post.market).caption
                              ? { caption: makePost(job, active, market).caption }
                              : {}),
                          });
                        }}
                      />
                    </label>
                    <div className="mq-row">
                      <label htmlFor="mq-text">Caption</label>
                      {editing && (
                        <button
                          className="mq-link"
                          onClick={() => edit({ caption: makePost(job, active, post.market).caption })}
                        >
                          Use suggestion
                        </button>
                      )}
                    </div>
                    <textarea
                      id="mq-text"
                      rows={9}
                      value={post.caption}
                      readOnly={!editing}
                      maxLength={5000}
                      onChange={(e) => edit({ caption: e.target.value })}
                    />
                    <div className="mq-row mq-meta">
                      <small>{job.price ? "List price · " + job.price : "No public price matched"}</small>
                      <small>
                        {post.caption.length} / {limits[active]}
                      </small>
                    </div>
                    {editing && (
                      <>
                        <strong>Approved artwork</strong>
                        <div className="mq-arts">
                          {job.images.map((url, i) => (
                            <button
                              key={url}
                              aria-label={"Choose proof " + (i + 1)}
                              aria-pressed={art === url}
                              onClick={() => edit({ artwork: url }, false)}
                            >
                              <Artwork src={url} alt={"Proof " + (i + 1)} />
                            </button>
                          ))}
                          {(active !== "instagram" || (post.artwork && !art)) && (
                            <button
                              aria-pressed={!post.artwork}
                              onClick={() => edit({ artwork: null }, false)}
                            >
                              Text only
                            </button>
                          )}
                        </div>
                        {!job.images.length && <p>No approved image available. Instagram needs an image.</p>}
                        {art && (
                          <label className="mq-consent">
                            <input
                              type="checkbox"
                              checked={permission}
                              onChange={(e) => edit({}, e.target.checked)}
                            />
                            I have permission to share this artwork publicly, including any visible names.
                          </label>
                        )}
                      </>
                    )}
                    {post.artwork && !art && (
                      <p role="alert">
                        This proof is no longer available. Reopen and choose another image or clear it.
                      </p>
                    )}
                    {!editing && (
                      <p>
                        {post.stage === "posted" && post.postedAt
                          ? "Recorded as posted on " + date(post.postedAt)
                          : post.stage === "ready"
                            ? "Reviewed and ready for manual posting."
                            : "Skipped for this channel."}
                      </p>
                    )}
                    {post.stage === "ready" && art && !preview && (
                      <a className="mq-link" href={art} target="_blank" rel="noopener noreferrer">
                        Open approved artwork ↗
                      </a>
                    )}
                  </div>
                  <SocialPreview post={post} art={art} />
                </div>
                <footer>
                  <span role="status">{busy ? "Saving…" : message || issue || ""}</span>
                  {editing ? (
                    <>
                      <button onClick={() => commit("skipped")}>Skip</button>
                      <button onClick={() => commit("draft")}>Save draft</button>
                      <button
                        className="mq-primary"
                        disabled={!!issue || (!!art && !permission)}
                        onClick={() => commit("ready")}
                      >
                        Mark ready
                      </button>
                    </>
                  ) : (
                    <>
                      <button onClick={() => commit("draft")}>
                        {post.stage === "posted" ? "Undo posted status" : "Reopen draft"}
                      </button>
                      {post.stage === "ready" && (
                        <>
                          <button
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(post.caption);
                                setMessage("Caption copied.");
                              } catch {
                                const field = document.getElementById("mq-text") as HTMLTextAreaElement;
                                field.select();
                                setMessage("Caption selected. Use Copy.");
                              }
                            }}
                          >
                            Copy caption
                          </button>
                          {record ? (
                            <>
                              <button onClick={() => setRecord(false)}>Cancel</button>
                              <button className="mq-primary" onClick={() => commit("posted")}>
                                I posted this on {channels[active]}
                              </button>
                            </>
                          ) : (
                            <button
                              className="mq-primary"
                              disabled={!!post.artwork && !art}
                              onClick={() => setRecord(true)}
                            >
                              Mark posted
                            </button>
                          )}
                        </>
                      )}
                    </>
                  )}
                </footer>
              </section>
            )}
          </div>
        )}
      </fieldset>
    </div>
  );
}
