import { MAILBOX, MailError } from "./session";

export type Part = {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { size?: number; data?: string; attachmentId?: string };
  parts?: Part[];
};
export type GmailMessage = {
  id: string;
  threadId: string;
  internalDate: string;
  labelIds?: string[];
  snippet?: string;
  payload?: Part;
};
export type GmailThread = { id: string; messages?: GmailMessage[] };
const base = "https://gmail.googleapis.com/gmail/v1/users/me/";
const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").trim();
function header(m: GmailMessage, name: string) {
  return m.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value || "";
}
export function singleAddress(s: string) {
  if (/[\r\n\u0000]/.test(s)) return "";
  const label = s.trim().match(/^(?:"[^"]*"|[^<>,;"]*)\s*<([^<>]+)>$/);
  const addr = (label?.[1] || s).trim().toLowerCase();
  return addr.length <= 254 && /^[a-z0-9.!#$%&'*+/=?^_{}|~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(addr)
    ? addr
    : "";
}
function entities(s: string) {
  const names: Record<string, string> = {
    lt: "<",
    gt: ">",
    amp: "&",
    apos: "'",
    quot: '"',
    nbsp: " ",
    rsquo: "’",
    lsquo: "‘",
    ndash: "–",
    mdash: "—",
    hellip: "…",
  };
  return s.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, word: string) => {
    const key = word.toLowerCase();
    if (!key.startsWith("#")) return Object.hasOwn(names, key) ? names[key] : entity;
    const n = key.startsWith("#x") ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : entity;
  });
}
// Gmail HTML is display text only. Never insert sender markup, load remote images or execute links.
function asText(html: string) {
  return entities(
    html
      .replace(/<(style|script|head)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
      .replace(/<(?:br|\/p|\/div|\/tr|\/li)\b[^>]*>/gi, "\n")
      .replace(/<[^>]{0,4096}>/g, " ")
      .replace(/[ \t]+/g, " ")
      .replace(/\n\s*\n+/g, "\n\n"),
  ).trim();
}
function contents(
  part: Part | undefined,
  path = "0",
): { plain: string[]; html: string[]; files: { path: string; name: string; size: number; part: Part }[] } {
  const result: {
    plain: string[];
    html: string[];
    files: { path: string; name: string; size: number; part: Part }[];
  } = { plain: [], html: [], files: [] };
  if (!part) return result;
  if (part.filename || part.body?.attachmentId || (part.mimeType?.startsWith("image/") && part.body?.data)) {
    result.files.push({
      path,
      name:
        clean(part.filename || "Attachment")
          .replace(/[\\/]/g, "_")
          .slice(0, 180) || "Attachment",
      size: part.body?.size || 0,
      part,
    });
  } else if (part.body?.data && (part.mimeType === "text/plain" || part.mimeType === "text/html")) {
    const buf = Buffer.from(part.body.data, "base64url");
    const encoding = part.headers
      ?.find((h) => h.name.toLowerCase() === "content-type")
      ?.value.match(/charset=["']?([\w.-]+)/i)?.[1];
    let decoded: string;
    try {
      decoded = new TextDecoder(encoding || "utf-8").decode(buf);
    } catch {
      decoded = buf.toString("utf8");
    }
    if (decoded.trim()) {
      if (part.mimeType === "text/plain") result.plain.push(decoded.trim());
      else result.html.push(asText(decoded));
    }
  } else {
    for (const [i, child] of (part.parts || []).entries()) {
      const nested = contents(child, path + "." + i);
      result.plain.push(...nested.plain);
      result.html.push(...nested.html);
      result.files.push(...nested.files);
    }
  }
  return result;
}
function visible(thread: GmailThread) {
  return (thread.messages || [])
    .filter((m) => !m.labelIds?.some((v) => ["DRAFT", "TRASH", "SPAM"].includes(v)))
    .sort((a, b) => Number(a.internalDate) - Number(b.internalDate));
}
function outgoing(m: GmailMessage) {
  return !!m.labelIds?.includes("SENT") || singleAddress(header(m, "from")) === MAILBOX;
}
function recipient(m: GmailMessage) {
  const address = outgoing(m)
    ? singleAddress(header(m, "to"))
    : singleAddress(header(m, "reply-to") || header(m, "from"));
  return address === MAILBOX ? "" : address;
}
function messageId(m: GmailMessage) {
  const id = header(m, "message-id").trim();
  return /^<[^<>\s\x00-\x1f]{1,800}>$/.test(id) && id.includes("@") ? id : "";
}
export function summary(thread: GmailThread) {
  const messages = visible(thread);
  const last = messages.at(-1);
  if (!last) return null;
  const sent = outgoing(last);
  const contact = clean(header(last, sent ? "to" : "from"));
  const auto = header(last, "auto-submitted").toLowerCase();
  const bulk = !!header(last, "list-unsubscribe") || /^(list|bulk|junk)$/i.test(header(last, "precedence"));
  const needsReply =
    !sent &&
    !bulk &&
    (!auto || auto === "no") &&
    !!recipient(last) &&
    !/^(?:no[._-]?reply|do[._-]?not[._-]?reply|mailer-daemon|notifications?)@/i.test(recipient(last));
  return {
    id: thread.id,
    latest: last.id,
    count: messages.length,
    subject: clean(header(last, "subject")) || "(No subject)",
    contact,
    sent,
    needsReply,
    unread: messages.some((m) => m.labelIds?.includes("UNREAD")),
    at: Number(last.internalDate),
    preview: entities(last.snippet || ""),
  };
}
export function detail(thread: GmailThread) {
  const info = summary(thread);
  const list = visible(thread);
  const latest = list.at(-1);
  if (!latest || !info) throw new MailError("No available messages in this thread.", 404);
  const messages = list.map((m) => {
    const { plain, html, files } = contents(m.payload);
    const body = (plain.length ? plain : html).join("\n\n") || (m.snippet ? entities(m.snippet) + " …" : "");
    return {
      id: m.id,
      from: clean(header(m, "from")),
      to: clean(header(m, "to")),
      sent: outgoing(m),
      at: Number(m.internalDate),
      text: body.slice(0, 80000),
      truncated: body.length > 80000 || (!plain.length && !html.length && !!m.snippet),
      files: files.map(({ path, name, size }) => ({ path, name, size })),
    };
  });
  const target = recipient(latest);
  return {
    ...info,
    messages,
    target: messageId(latest) ? target : "",
    sender: singleAddress(header(latest, "from")),
    matchEmail: outgoing(latest) ? target : singleAddress(header(latest, "from")),
  };
}
export type GmailSummary = NonNullable<ReturnType<typeof summary>>;
export type GmailDetail = ReturnType<typeof detail>;
export type LinkMatch = {
  id: string;
  team: string;
  reference: string;
  status: string;
  kind: "order" | "design";
};

async function api<T>(access: string, path: string, body?: object) {
  const sending = !!body;
  const response = await fetch(base + path, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(sending ? 30000 : 16000),
    method: sending ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + access,
      ...(sending ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 401) throw new MailError("Google access expired. Reconnect Gmail.", 401);
  if (response.status === 403) throw new MailError("Google denied this request. Check Gmail access.", 403);
  if (response.status === 404) throw new MailError("This message is no longer available.", 404);
  if (response.status === 429) throw new MailError("Gmail is busy. Try again shortly.", 429);
  if (!response.ok)
    throw new MailError(
      sending ? "Check Gmail Sent before trying again." : "Gmail is unavailable. Try again shortly.",
      502,
    );
  return (await response.json()) as T;
}
// Look through the thread, including replies that predate our latest outbound
// message. Only the From address can match a lead, never an arbitrary Reply-To.
export function proofReplies(thread: GmailThread) {
  return visible(thread).flatMap(message => {
    const entry = summary({ id: thread.id, messages: [message] });
    const email = singleAddress(header(message, "from"));
    if (!entry?.needsReply || !email || !Number.isFinite(entry.at)) return [];
    const reference = entry.subject.match(/\bDR-[A-Z0-9]{5,12}\b/i)?.[0].toUpperCase();
    return [{ email, at: entry.at, reference }];
  });
}

export async function inbox(access: string, query: string, page?: string, observe?: (thread: GmailThread) => void) {
  const params = new URLSearchParams({
    maxResults: "15",
    ...(query ? { q: query } : { labelIds: "INBOX" }),
    ...(page ? { pageToken: page } : {}),
  });
  const data = await api<{ threads?: { id: string; snippet?: string }[]; nextPageToken?: string }>(
    access,
    "threads?" + params,
  );
  const metadata = new URLSearchParams({
    format: "metadata",
    fields: "id,messages(id,internalDate,labelIds,snippet,payload/headers)",
  });
  for (const key of ["Subject", "From", "To", "Reply-To", "Auto-Submitted", "List-Unsubscribe", "Precedence"])
    metadata.append("metadataHeaders", key);
  const refs = data.threads || [];
  const rows: GmailSummary[] = [];
  for (let i = 0; i < refs.length; i += 5) {
    const group = await Promise.all(
      refs.slice(i, i + 5).map(async (ref) => {
        try {
          const thread = await api<GmailThread>(access, "threads/" + encodeURIComponent(ref.id) + "?" + metadata);
          observe?.(thread);
          const row = summary(thread);
          if (row && !row.preview && ref.snippet) row.preview = entities(ref.snippet);
          return row;
        } catch (error) {
          if (error instanceof MailError && error.status === 404) return null;
          throw error;
        }
      }),
    );
    for (const item of group) if (item) rows.push(item);
  }
  return { rows, next: data.nextPageToken || "" };
}
export async function threadFor(access: string, id: string) {
  return api<GmailThread>(access, "threads/" + encodeURIComponent(id) + "?format=full");
}
export async function download(access: string, id: string, path: string) {
  const m = await api<GmailMessage>(access, "messages/" + encodeURIComponent(id) + "?format=full");
  const file = contents(m.payload).files.find((f) => f.path === path);
  if (!file || !visible({ id: m.threadId, messages: [m] }).length)
    throw new MailError("Attachment unavailable.", 404);
  const body = file.part.body;
  const encoded = body?.attachmentId
    ? (
        await api<{ data: string }>(
          access,
          "messages/" + encodeURIComponent(id) + "/attachments/" + encodeURIComponent(body.attachmentId),
        )
      ).data
    : body?.data;
  if (typeof encoded !== "string") throw new MailError("No attachment data.", 404);
  return { name: file.name, bytes: Buffer.from(encoded, "base64url") };
}

const base64Lines = (data: Buffer) =>
  data
    .toString("base64")
    .match(/.{1,76}/g)
    ?.join("\r\n") || "";
function subjectHeader(subject: string) {
  const chunks: string[] = [];
  let chunk = "";
  for (const char of subject) {
    if (Buffer.byteLength(chunk + char) > 42) {
      chunks.push(chunk);
      chunk = "";
    }
    chunk += char;
  }
  if (chunk) chunks.push(chunk);
  return chunks.map((s) => "=?UTF-8?B?" + Buffer.from(s).toString("base64") + "?=").join("\r\n ");
}
export type Reply = { latest: string; to: string; text: string; files: File[] };
export async function compose(thread: GmailThread, reply: Reply) {
  const last = visible(thread).at(-1);
  if (!last || last.id !== reply.latest || recipient(last) !== reply.to || !reply.to || !messageId(last))
    throw new MailError("The conversation or recipient changed. Refresh and review the latest message.", 409);
  const ref = messageId(last);
  const previous = header(last, "references").match(/<[^<>\s\x00-\x1f]{1,200}>/g) || [];
  const refs = [...previous.filter((x) => x !== ref).slice(-8), ref].join("\r\n ");
  const subject = clean(header(last, "subject"));
  const boundary = "slugger_" + crypto.randomUUID();
  const lines = [
    "From: Slugger Athletics <" + MAILBOX + ">",
    "To: " + reply.to,
    "Subject: " + subjectHeader(subject && !/^re:/i.test(subject) ? "Re: " + subject : subject),
    "In-Reply-To: " + ref,
    "References: " + refs,
    "MIME-Version: 1.0",
    'Content-Type: multipart/mixed; boundary="' + boundary + '"',
    "",
    "--" + boundary,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    base64Lines(Buffer.from(reply.text.trim().replace(/\r?\n/g, "\r\n"))),
  ];
  for (const file of reply.files) {
    const name =
      clean(file.name)
        .replace(/["\\/]/g, "_")
        .slice(0, 155) || "file";
    const mime = /^[\w.+-]+\/[\w.+-]+$/.test(file.type) ? file.type : "application/octet-stream";
    lines.push(
      "--" + boundary,
      "Content-Type: " + mime,
      "Content-Transfer-Encoding: base64",
      "Content-Disposition: attachment; filename*=UTF-8''" + encodeURIComponent(name).replaceAll("'", "%27"),
      "",
      base64Lines(Buffer.from(await file.arrayBuffer())),
    );
  }
  lines.push("--" + boundary + "--", "");
  return { threadId: thread.id, raw: Buffer.from(lines.join("\r\n")).toString("base64url") };
}
export async function send(access: string, id: string, reply: Reply) {
  const thread = await threadFor(access, id);
  const data = await compose(thread, reply);
  const result = await api<{ id: string; threadId: string }>(access, "messages/send", data);
  if (!result.id) throw new MailError("Check Gmail Sent before trying again.", 502);
  return { id: result.id, threadId: result.threadId };
}
