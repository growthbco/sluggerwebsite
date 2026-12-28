"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { GmailDetail, GmailSummary, LinkMatch } from "@/lib/gmail/messages";
import "./gmail-inbox.css";

type Connection = { mailbox: string; configured: boolean; connected: boolean };
type Opened = GmailDetail & { matches: LinkMatch[] | null };
type Draft = { text: string; files: File[]; latest: string; to: string };
const endpoint = "/api/admin/gmail";
const dates = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/New_York",
});
const when = (at: number) => (at ? dates.format(at) : "");
const reason = (e: unknown) => (e instanceof Error ? e.message : "Couldn’t reach Gmail.");
const size = (n: number) =>
  n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.ceil(n / 1024)) + " KB";

async function request<T>(input?: object, signal?: AbortSignal): Promise<T> {
  const form = input instanceof FormData;
  const res = await fetch(endpoint, {
    cache: "no-store",
    signal,
    method: input ? "POST" : "GET",
    headers: input && !form ? { "Content-Type": "application/json" } : {},
    body: form ? input : input ? JSON.stringify(input) : undefined,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(
      data?.error || (res.status === 413 ? "Attachments are too large." : "Couldn’t reach Gmail."),
    );
  }
  if (res.headers.get("content-type") === "application/octet-stream") return (await res.blob()) as T;
  return (await res.json()) as T;
}
async function save(id: string, path: string, name: string) {
  const blob = await request<Blob>({ action: "download", id, path });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export function GmailInbox({ active, connectionError }: { active: boolean; connectionError?: string }) {
  const [status, setStatus] = useState<Connection>();
  const [error, setError] = useState(
    connectionError === "account"
      ? "Choose apparel@sluggerathletics.com to connect."
      : connectionError === "setup"
        ? "Check the Gmail API and Google app settings."
        : connectionError
          ? "Connection canceled or expired. Try again."
          : "",
  );
  const [version, refresh] = useState(0);
  useEffect(() => {
    if (!active) return;
    const ctrl = new AbortController();
    request<Connection>(undefined, ctrl.signal)
      .then((s) => {
        if (!ctrl.signal.aborted) setStatus(s);
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) {
          setStatus(undefined);
          setError(reason(e));
        }
      });
    return () => ctrl.abort();
  }, [active, version]);
  if (!status?.connected)
    return (
      <section className="gm gm-connect">
        <div className="gm-card">
          <div className="gm-eyebrow">OWNER ONLY</div>
          <h2>{status ? (status.configured ? "Connect Gmail" : "Set up Gmail") : "Checking Gmail…"}</h2>
          {status && (
            <>
              <b>{status.mailbox}</b>
              <p>
                Slugger Owner Inbox can read and search mail and attachments, match customers to orders and
                designs, and send replies you review. Only the owner can open this mailbox.
              </p>
              <p>
                Slugger keeps the connection in this browser for up to 30 days. Optional AI editing shares
                only the draft you provide with Anthropic.{" "}
                <a className="underline" href="/privacy/gmail" target="_blank" rel="noopener noreferrer">
                  Gmail privacy and access
                </a>
              </p>
              {status.configured ? (
                <form action={endpoint + "?action=connect"} method="post">
                  <input type="hidden" name="action" value="connect" />
                  <button className="gm-primary">Connect with Google</button>
                </form>
              ) : (
                <p>
                  Gmail needs a Google connection for this site. Your team’s design email and text messages
                  are still available.
                </p>
              )}
            </>
          )}
          {error && (
            <p className="gm-error" role="alert">
              {error}
            </p>
          )}
          {((!status && error) || (status && !status.configured)) && (
            <button
              className="gm-control"
              onClick={() => {
                setError("");
                refresh((v) => v + 1);
              }}
            >
              Check connection
            </button>
          )}
        </div>
      </section>
    );
  return (
    <Mailbox
      mailbox={status.mailbox}
      active={active}
      onDisconnect={() => {
        setStatus({ ...status, connected: false });
        setError("");
      }}
    />
  );
}

function Mailbox({
  mailbox,
  active,
  onDisconnect,
}: {
  mailbox: string;
  active: boolean;
  onDisconnect: () => void;
}) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const [rows, showRows] = useState<GmailSummary[]>([]);
  const [next, setNext] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [id, select] = useState("");
  const [thread, setThread] = useState<Opened>();
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [review, setReview] = useState(false);
  const [suggestion, suggest] = useState("");
  const [busy, setBusy] = useState("");
  const sending = useRef(false);
  const listRequest = useRef<AbortController | null>(null);
  const openRequest = useRef<AbortController | null>(null);
  const history = useRef<HTMLDivElement>(null);
  const load = useCallback(async (q: string, page = "", replace = false) => {
    listRequest.current?.abort();
    const ctrl = new AbortController();
    listRequest.current = ctrl;
    setLoading(true);
    setError("");
    if (replace) {
      showRows([]);
      setNext("");
    }
    try {
      const data = await request<{ rows: GmailSummary[]; next: string }>(
        { action: "list", query: q, page },
        ctrl.signal,
      );
      if (ctrl.signal.aborted) return;
      showRows((old) =>
        page ? [...old, ...data.rows.filter((item) => !old.some((o) => o.id === item.id))] : data.rows,
      );
      setNext(data.next);
    } catch (e) {
      if (!ctrl.signal.aborted) setError(reason(e));
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }, []);
  const open = useCallback(async (key: string, success = "") => {
    openRequest.current?.abort();
    const ctrl = new AbortController();
    openRequest.current = ctrl;
    select(key);
    setPending(true);
    setThread(undefined);
    setReview(false);
    suggest("");
    setNotice(success);
    try {
      const data = await request<Opened>({ action: "open", id: key }, ctrl.signal);
      if (!ctrl.signal.aborted && key === data.id) setThread(data);
    } catch (e) {
      if (!ctrl.signal.aborted) setNotice([success, reason(e)].filter(Boolean).join(" "));
    } finally {
      if (!ctrl.signal.aborted) setPending(false);
    }
  }, []);
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => void load(query, "", true), 0);
    return () => {
      window.clearTimeout(timer);
      listRequest.current?.abort();
    };
  }, [active, load, query]);
  useEffect(() => () => openRequest.current?.abort(), []);
  useEffect(() => {
    if (thread && active && history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [thread, active]);
  const draft = drafts[id] || { text: "", files: [], latest: thread?.latest || "", to: thread?.target || "" };
  const changed = !!thread && (thread.latest !== draft.latest || thread.target !== draft.to);
  function edit(fields: Partial<Draft>) {
    setDrafts((old) => ({ ...old, [id]: { ...draft, ...fields } }));
    setReview(false);
    suggest("");
    setNotice("");
  }
  function add(files: File[]) {
    const all = [...draft.files, ...files];
    if (all.length > 8 || all.some((f) => !f.size) || all.reduce((n, f) => n + f.size, 0) > 4 * 1024 * 1024) {
      setNotice("Attach up to 8 nonempty files, 4 MB combined. Use Gmail for larger files.");
      return;
    }
    edit({ files: all });
  }
  async function polish() {
    setBusy("polish");
    setNotice("");
    try {
      suggest((await request<{ suggestion: string }>({ action: "polish", text: draft.text })).suggestion);
    } catch (e) {
      setNotice(reason(e));
    } finally {
      setBusy("");
    }
  }
  async function submit() {
    if (!thread || changed || !draft.text.trim() || !draft.to || !review || sending.current) return;
    sending.current = true;
    setBusy("send");
    setNotice("");
    const data = new FormData();
    for (const [k, v] of Object.entries({
      action: "send",
      id,
      latest: draft.latest,
      to: draft.to,
      text: draft.text,
    }))
      data.set(k, v);
    draft.files.forEach((f) => data.append("file", f));
    try {
      const result = await request<{ id: string; threadId: string }>(data);
      if (!result.id) throw new Error("Gmail did not confirm the reply.");
      setDrafts((old) => {
        const copy = { ...old };
        delete copy[id];
        return copy;
      });
      await Promise.all([open(result.threadId || id, "Sent from " + mailbox + "."), load(query)]);
    } catch (e) {
      setReview(false);
      setNotice(reason(e) + " Check the thread before retrying.");
    } finally {
      sending.current = false;
      setBusy("");
    }
  }
  async function disconnect() {
    if (!window.confirm("Disconnect Gmail on this browser? Any unsent drafts here will be cleared.")) return;
    setBusy("disconnect");
    try {
      await request({ action: "disconnect" });
      onDisconnect();
    } catch (e) {
      setError(reason(e));
      setBusy("");
    }
  }
  const visible = rows.filter(
    (r) => filter === "All" || (filter === "Needs reply" ? r.needsReply : r.unread),
  );
  const waiting = !!busy;
  return (
    <section className="gm" aria-label="Owner Gmail" data-open={!!id}>
      <aside className="gm-list">
        <header>
          <div className="gm-line">
            <b>Gmail</b>
            <button disabled={loading || waiting} onClick={() => void load(query)}>
              Refresh
            </button>
            <button disabled={waiting} onClick={disconnect}>
              Disconnect
            </button>
          </div>
          <div className="gm-muted">
            {mailbox} ·{" "}
            <a className="underline" href="/privacy/gmail" target="_blank" rel="noopener noreferrer">
              Privacy
            </a>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const q = search.trim();
              if (q === query) void load(query, "", true);
              else setQuery(q);
              setFilter("All");
            }}
          >
            <input
              aria-label="Search Gmail"
              type="search"
              maxLength={500}
              placeholder="Name, team or keyword"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button disabled={waiting}>Search</button>
          </form>
          {query && (
            <button
              className="gm-clear"
              onClick={() => {
                setSearch("");
                setQuery("");
                setFilter("All");
              }}
            >
              ← Inbox · Clear search
            </button>
          )}
          <div className="gm-filters">
            {["All", "Needs reply", "Unread"].map((f) => (
              <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {f}
              </button>
            ))}
          </div>
        </header>
        {error && (
          <div className="gm-error" role="alert">
            {error}
            <button disabled={waiting} onClick={disconnect}>
              Reset connection
            </button>
          </div>
        )}
        {visible.map((row) => (
          <button
            key={row.id}
            className="gm-row crm-list-row"
            disabled={waiting}
            aria-pressed={row.id === id}
            onClick={() => void open(row.id)}
          >
            <span className="gm-line">
              <b>
                {row.unread && <i aria-label="Unread" />}
                {row.sent ? "To " : ""}
                {row.contact || "Unknown sender"}
              </b>
              <small>{when(row.at)}</small>
            </span>
            <strong>{row.subject}</strong>
            <span className="gm-muted">{row.preview}</span>
            <span className="gm-line">
              {row.needsReply && <em>Needs reply</em>}
              {row.count > 1 && <small>{row.count} messages</small>}
              {!!(drafts[row.id]?.text || drafts[row.id]?.files.length) && <small>Draft</small>}
            </span>
          </button>
        ))}
        {loading && <p role="status">Loading conversations…</p>}
        {!loading && !error && !visible.length && (
          <p>{rows.length ? "No matches in loaded conversations." : "No conversations found."}</p>
        )}
        {next && !loading && (
          <button className="gm-more" onClick={() => void load(query, next)}>
            Load more conversations
          </button>
        )}
      </aside>
      <div className="gm-view">
        {!id ? (
          <div className="gm-empty">
            <h2>Choose a conversation</h2>
            <p>Search Gmail or open an email to see replies, attachments and matching orders.</p>
          </div>
        ) : (
          <>
            <header>
              <div className="gm-line">
                <button
                  className="gm-back"
                  disabled={waiting}
                  onClick={() => {
                    select("");
                    openRequest.current?.abort();
                  }}
                >
                  ← Inbox
                </button>
                <h2>{thread?.subject || "Conversation"}</h2>
                <button disabled={pending || waiting} onClick={() => void open(id)}>
                  Refresh thread
                </button>
              </div>
              {thread && (
                <div className="gm-matches">
                  {thread.matches === null ? (
                    "Order matching unavailable"
                  ) : !thread.matches.length ? (
                    "No order or design matched by email"
                  ) : (
                    <>
                      <span>Matches for {thread.matchEmail}</span>
                      {thread.matches.map((m) => (
                        <a
                          key={m.kind + m.id}
                          href={
                            (m.kind === "order" ? "/admin/team-order/" : "/admin/design-requests/") + m.id
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {m.team} · {m.reference} · {m.status.replaceAll("_", " ")} ↗
                        </a>
                      ))}
                    </>
                  )}
                </div>
              )}
            </header>
            {pending && <p className="gm-empty">Opening email…</p>}
            {thread && (
              <div className="gm-history" ref={history}>
                {thread.messages.map((m) => (
                  <article key={m.id} data-sent={m.sent}>
                    <div className="gm-line">
                      <b>{m.from}</b>
                      <small>{when(m.at)} ET</small>
                    </div>
                    <div className="gm-muted">To {m.to}</div>
                    <p dir="auto">{m.text}</p>
                    {m.truncated && (
                      <p className="gm-muted">Preview only. Open Gmail to see the full message.</p>
                    )}
                    {m.files.map((f) => (
                      <button
                        className="gm-control"
                        key={f.path}
                        disabled={waiting}
                        onClick={async () => {
                          setBusy("file");
                          try {
                            await save(m.id, f.path, f.name);
                          } catch (e) {
                            setNotice(reason(e));
                          } finally {
                            setBusy("");
                          }
                        }}
                      >
                        ↓ {f.name} · {size(f.size)}
                      </button>
                    ))}
                  </article>
                ))}
              </div>
            )}
            {notice && (
              <div role="status" className={notice.startsWith("Sent from") ? "gm-success" : "gm-error"}>
                {notice}
              </div>
            )}
            {thread && (
              <div className="gm-reply">
                <div className="gm-line">
                  {thread.target ? (
                    <b>Reply to {thread.target}</b>
                  ) : (
                    <p>This thread has no single safe reply address or message ID. Reply in Gmail.</p>
                  )}
                  <a
                    href={
                      "https://mail.google.com/mail/u/?authuser=" +
                      encodeURIComponent(mailbox) +
                      "#all/" +
                      thread.id
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open in Gmail ↗
                  </a>
                </div>
                {thread.target && (
                  <>
                    {!thread.sent && thread.sender !== thread.target && (
                      <p className="gm-error">
                        Reply address differs from the sender. Verify it before sending.
                      </p>
                    )}
                    {changed && (
                      <p className="gm-error">
                        This conversation changed. Check the latest message and recipient.
                        <button
                          disabled={waiting}
                          onClick={() => edit({ latest: thread.latest, to: thread.target })}
                        >
                          Keep draft for this recipient
                        </button>
                      </p>
                    )}
                    {review ? (
                      <p className="gm-preview">{draft.text}</p>
                    ) : (
                      <textarea
                        aria-label="Gmail reply"
                        value={draft.text}
                        maxLength={30000}
                        disabled={waiting}
                        placeholder="Write a reply…"
                        rows={3}
                        onChange={(e) => edit({ text: e.target.value })}
                      />
                    )}
                    {draft.files.map((file, i) => (
                      <button
                        className="gm-control"
                        key={i}
                        disabled={review || waiting}
                        onClick={() => edit({ files: draft.files.filter((_, idx) => idx !== i) })}
                      >
                        {file.name} · {size(file.size)} {review ? "" : "×"}
                      </button>
                    ))}
                    {suggestion && (
                      <div className="gm-suggestion">
                        <b>Suggested edit</b>
                        <p>{suggestion}</p>
                        <button disabled={waiting} onClick={() => edit({ text: suggestion })}>
                          Use edit
                        </button>
                        <button onClick={() => suggest("")}>Keep original</button>
                      </div>
                    )}
                    <div className="gm-actions">
                      {review ? (
                        <>
                          <button disabled={waiting} onClick={() => setReview(false)}>
                            Back to editing
                          </button>
                          <button className="gm-primary" disabled={waiting || changed} onClick={submit}>
                            {busy === "send" ? "Sending…" : "Send reply"}
                          </button>
                        </>
                      ) : (
                        <>
                          <label className="gm-control">
                            Attach
                            <input
                              type="file"
                              multiple
                              className="sr-only"
                              aria-label="Attach files"
                              disabled={waiting}
                              onChange={(e) => {
                                add(Array.from(e.target.files || []));
                                e.target.value = "";
                              }}
                            />
                          </label>
                          <button
                            disabled={waiting || !draft.text.trim() || draft.text.trim().length > 2000}
                            onClick={polish}
                            title="Send only your draft to Anthropic for editing. Up to 2,000 characters."
                          >
                            {busy === "polish" ? "Editing…" : "Polish with AI"}
                          </button>
                          <button
                            className="gm-primary"
                            disabled={waiting || !draft.text.trim() || changed}
                            onClick={() => {
                              suggest("");
                              setReview(true);
                            }}
                          >
                            Review reply
                          </button>
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
