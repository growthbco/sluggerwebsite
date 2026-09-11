// Bot-owned project summaries and forum/thread maintenance. None of these
// helpers changes the bot's permissions or requires a hosted Gateway process.
import { createHash } from "node:crypto";

const API = "https://discord.com/api/v10";

export function discordBotEnabled(): boolean {
  return Boolean(process.env.DISCORD_BOT_TOKEN);
}

/** Archive a thread (forum post or channel thread). Returns false on any
 *  failure - archiving is cleanup, never worth failing a request over. */
export async function archiveDiscordThread(threadId: string | null | undefined): Promise<boolean> {
  if (!threadId || !discordBotEnabled()) return false;
  try {
    const res = await fetch(`${API}/channels/${threadId}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ archived: true }),
    });
    if (!res.ok) {
      console.error("Discord thread archive failed:", res.status, await res.text());
      return false;
    }
    return true;
  } catch (e) {
    console.error("Discord thread archive error:", e);
    return false;
  }
}

/** Bring an archived thread back before posting or changing its forum tag.
 *  Discord rejects tag updates on archived threads, so restores and customer
 *  re-engagements explicitly reopen first. */
export async function unarchiveDiscordThread(threadId: string | null | undefined): Promise<boolean> {
  if (!threadId || !discordBotEnabled()) return false;
  try {
    const res = await fetch(`${API}/channels/${threadId}`, {
      method: "PATCH",
      headers: botHeaders(),
      body: JSON.stringify({ archived: false, locked: false }),
    });
    if (!res.ok) {
      console.error("Discord thread unarchive failed:", res.status, await res.text());
      return false;
    }
    return true;
  } catch (e) {
    console.error("Discord thread unarchive error:", e);
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Forum stage tags                                                    */
/* ------------------------------------------------------------------ */

// One tag per thread, reflecting where the project is in the pipeline.
// Threads become filterable in Discord's forum view by these tags.
export const STAGE_TAGS = [
  "🎨 Designing",
  "🛠️ Needs Changes",
  "👀 Awaiting Review",
  "✅ Approved",
  "📋 Roster In",
  "💳 Awaiting Payment",
  "💰 Deposit Paid",
  "💸 Paid in Full",
  "🏭 In Production",
  "🚚 Shipped",
  "💤 Unresponsive",
  "🚫 Cancelled",
] as const;
export type StageTag = (typeof STAGE_TAGS)[number];
export const SERVICE_TAGS = { rush: "⚡ Rush", priority: "🔥 Priority" } as const;

const botHeaders = () => ({
  Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}`,
  "Content-Type": "application/json",
});

/** Set one stage plus an optional service flag, preserving unrelated tags as
 * far as Discord's five-tag limit allows. Stage and requested service always
 * take precedence. Omitted serviceLevel leaves existing service flags alone.
 * Missing tags use the existing forum configuration permission; no permission
 * changes are attempted. Archived/locked threads are never reopened here. */
export async function setThreadStageTag(
  threadId: string | null | undefined,
  tag: StageTag,
  options: { serviceLevel?: "standard" | "rush" | "priority"; deadline?: number } = {},
): Promise<boolean> {
  if (!threadId || !discordBotEnabled()) return false;
  try {
    const deadline = Math.min(Date.now() + OPERATION_TIMEOUT_MS, options.deadline ?? Infinity);
    const token = process.env.DISCORD_BOT_TOKEN!;
    const threadRes = await botRequest<DiscordThread>(`/channels/${encodeURIComponent(threadId)}`, { token, deadline });
    if (!threadRes.ok) return false;
    const thread = threadRes.data;
    if (!thread.parent_id || thread.thread_metadata?.archived || thread.thread_metadata?.locked) return false;

    const forumPath = `/channels/${encodeURIComponent(thread.parent_id)}`;
    const forumRes = await botRequest<{ available_tags?: ForumTag[] }>(forumPath, { token, deadline });
    if (!forumRes.ok) return false;
    let tags = forumRes.data.available_tags ?? [];
    const serviceName = options.serviceLevel && options.serviceLevel !== "standard"
      ? SERVICE_TAGS[options.serviceLevel] : undefined;
    const missing = [tag, serviceName].filter((name): name is NonNullable<typeof name> =>
      Boolean(name) && !tags.some((available) => available.name === name));
    if (missing.length > 0 && tags.length + missing.length <= 20) {
      const createRes = await botRequest<{ available_tags?: ForumTag[] }>(forumPath, {
        token, deadline, method: "PATCH",
        // Preserve IDs, moderation and emoji metadata of every existing tag.
        body: { available_tags: [...tags, ...missing.map((name) => ({ name }))] },
      });
      if (createRes.ok) tags = createRes.data.available_tags ?? tags;
    }
    const target = tags.find((t) => t.name === tag);
    if (!target) return false;
    const serviceTag = tags.find((t) => t.name === serviceName);
    const stageIds = new Set(tags.filter((t) => (STAGE_TAGS as readonly string[]).includes(t.name)).map((t) => t.id));
    const serviceIds = new Set(tags.filter((t) => (Object.values(SERVICE_TAGS) as string[]).includes(t.name)).map((t) => t.id));
    const kept = (thread.applied_tags ?? []).filter((id) =>
      !stageIds.has(id) && !(options.serviceLevel !== undefined && serviceIds.has(id)));
    const applied = [...new Set([target.id, ...(serviceTag ? [serviceTag.id] : []), ...kept])].slice(0, 5);
    const complete = !serviceName || Boolean(serviceTag);
    if (JSON.stringify(applied) === JSON.stringify(thread.applied_tags ?? [])) return complete;
    const applyRes = await botRequest<DiscordThread>(`/channels/${encodeURIComponent(threadId)}`, {
      token, deadline, method: "PATCH", body: { applied_tags: applied },
    });
    return applyRes.ok && complete;
  } catch {
    return false;
  }
}

type ForumTag = {
  id: string;
  name: string;
  moderated?: boolean;
  emoji_id?: string | null;
  emoji_name?: string | null;
};
type DiscordThread = {
  parent_id?: string;
  applied_tags?: string[];
  thread_metadata?: { archived?: boolean; locked?: boolean };
};
export type DiscordSummaryBody = {
  content?: string;
  embeds?: Array<{ footer?: { text: string; icon_url?: string }; [key: string]: unknown }>;
  components?: Array<{ type: number; components: Array<{ type: number; style: number; label: string; url: string }> }>;
};
type DiscordMessage = {
  id: string;
  channel_id: string;
  author?: { id?: string };
  webhook_id?: string;
  pinned?: boolean;
  embeds?: DiscordSummaryBody["embeds"];
};
type RequestFailure = "request_failed" | "timeout" | "rate_limited" | "api_error" | "invalid_response";
export type DiscordSummaryFailureReason = RequestFailure | "bot_unavailable" | "invalid_input"
  | "thread_archived" | "thread_locked" | "message_not_owned" | "marker_mismatch" | "pin_failed";
export type DiscordSummaryResult = {
  /** True means the current body was saved. Inspect pinned separately. */
  ok: boolean;
  /** Persist even when pinning, or a later update, fails. */
  messageId: string | null;
  pinned: boolean;
  created: boolean;
  reason?: DiscordSummaryFailureReason;
  status?: number;
  /** Creation may have reached Discord without a usable response. The nonce
   * deduplicates only for a few minutes, not permanently. */
  uncertain?: boolean;
};

const OPERATION_TIMEOUT_MS = 20_000;
const REQUEST_TIMEOUT_MS = 5_000;
const MAX_ATTEMPTS = 3;
const MAX_RETRY_WAIT_MS = 2_000;
type RequestResult<T> = { ok: true; data: T; status: number } | {
  ok: false; reason: RequestFailure; status?: number; uncertain?: boolean;
};

/** Small REST client with a shared operation deadline. Never include token,
 * response bodies, URLs or thrown fetch errors in logs/results. */
async function botRequest<T>(path: string, options: {
  token: string; deadline: number; method?: "GET" | "POST" | "PATCH" | "PUT";
  body?: unknown;
}): Promise<RequestResult<T>> {
  const method = options.method ?? "GET";
  let uncertain = false;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const remaining = options.deadline - Date.now();
    if (remaining <= 0) return { ok: false, reason: "timeout", uncertain };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(REQUEST_TIMEOUT_MS, remaining));
    let status: number;
    let retryAfter: number | null;
    let data: unknown;
    try {
      const response = await fetch(`${API}${path}`, {
        method,
        headers: { Authorization: `Bot ${options.token}`, "Content-Type": "application/json" },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        cache: "no-store",
        signal: controller.signal,
      });
      status = response.status;
      const header = response.headers.get("Retry-After");
      retryAfter = header === null ? null : Number(header);
      const raw = await response.text();
      try { data = raw ? JSON.parse(raw) : undefined; } catch { data = undefined; }
      if (response.ok) {
        if (status !== 204 && (typeof data !== "object" || data === null)) {
          return { ok: false, reason: "invalid_response", status, uncertain: method === "POST" };
        }
        return { ok: true, data: data as T, status };
      }
    } catch {
      return {
        ok: false, reason: controller.signal.aborted ? "timeout" : "request_failed",
        uncertain: uncertain || method === "POST",
      };
    } finally {
      clearTimeout(timer);
    }
    if (status >= 500 && method === "POST") uncertain = true;
    const reason = status === 429 ? "rate_limited" : "api_error";
    if ((status !== 429 && status < 500) || attempt === MAX_ATTEMPTS - 1) {
      return { ok: false, reason, status, uncertain };
    }
    const bodyRetry = typeof data === "object" && data !== null && "retry_after" in data
      ? Number(data.retry_after) : null;
    const retrySeconds = retryAfter !== null && Number.isFinite(retryAfter) ? retryAfter : bodyRetry;
    // Never retry before Discord's requested delay; yield to a later refresh
    // when that delay exceeds our bounded request budget.
    const wait = status === 429 && retrySeconds !== null && Number.isFinite(retrySeconds)
      ? Math.max(0, retrySeconds * 1000) : 250 * 2 ** attempt;
    if (wait > MAX_RETRY_WAIT_MS || Date.now() + wait >= options.deadline) {
      return { ok: false, reason, status, uncertain };
    }
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  return { ok: false, reason: "request_failed", uncertain };
}

function summaryMarker(projectKey: string): string {
  return `slugger-current-summary:v1:${createHash("sha256").update(projectKey).digest("hex").slice(0, 24)}`;
}

function summaryBodyWithMarker(body: DiscordSummaryBody, marker: string): DiscordSummaryBody {
  const embeds = (body.embeds?.length ? body.embeds : [{}]).map((embed) => ({ ...embed }));
  const last = embeds[embeds.length - 1];
  const previousFooter = last.footer?.text ?? "";
  last.footer = {
    ...last.footer,
    text: previousFooter ? `${previousFooter.slice(0, 2048 - marker.length - 1)}\n${marker}` : marker,
  };
  // Whitelist message fields; callers cannot accidentally enable mentions,
  // replace attachments, or supply webhook-only username/avatar parameters.
  return { content: body.content ?? "", embeds, components: (body.components ?? []).map((row) => ({
    type: 1,
    components: row.components.map((button) => ({ type: 2, style: 5, label: button.label, url: button.url })),
  })) };
}

/** Update the saved bot-owned summary, or create a replacement only after an
 * explicit 404. No history scan, thread reopen, webhook edit or permissions
 * expansion. Callers serialize refreshes and durably save the returned ID.
 * https://docs.discord.com/developers/resources/message */
export async function upsertDiscordCurrentSummary(input: {
  threadId: string | null | undefined;
  messageId?: string | null;
  projectKey: string;
  body: DiscordSummaryBody;
  /** Persist creation intent under the caller's lease immediately before any
   * POST, including replacement of a deleted saved message. Throws block POST. */
  beforeCreate?: () => Promise<void>;
  /** Optional shared refresh deadline, including sibling summaries. */
  deadline?: number;
}): Promise<DiscordSummaryResult> {
  let messageId = input.messageId ?? null;
  let pinned = false;
  let created = false;
  const fail = (reason: DiscordSummaryFailureReason, details: { status?: number; uncertain?: boolean } = {}): DiscordSummaryResult =>
    ({ ok: false, messageId, pinned, created, reason, ...details });
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return fail("bot_unavailable");
  if (!input.threadId || !/^\d{1,20}$/.test(input.threadId) || !input.projectKey.trim()
      || (messageId !== null && !/^\d{1,20}$/.test(messageId))
      || (input.body.content?.length ?? 0) > 2000 || (input.body.embeds?.length ?? 0) > 10
      || (input.body.components?.length ?? 0) > 5
      || input.body.components?.some((row) => row.type !== 1 || row.components.length > 5
        || row.components.some((button) => button.type !== 2 || button.style !== 5
          || !/^https?:\/\//.test(button.url) || button.label.length > 80))) {
    return fail("invalid_input");
  }
  const deadline = Math.min(Date.now() + OPERATION_TIMEOUT_MS, input.deadline ?? Infinity);
  const channelPath = `/channels/${input.threadId}`;
  const request = <T>(path: string, method: "GET" | "POST" | "PATCH" | "PUT" = "GET", body?: unknown) =>
    botRequest<T>(path, { token, deadline, method, body });
  try {
    const thread = await request<DiscordThread>(channelPath);
    if (!thread.ok) return fail(thread.reason, thread);
    if (thread.data.thread_metadata?.archived) return fail("thread_archived");
    if (thread.data.thread_metadata?.locked) return fail("thread_locked");
    const marker = summaryMarker(input.projectKey);
    const body = { ...summaryBodyWithMarker(input.body, marker), allowed_mentions: { parse: [] } };
    let create = !messageId;
    if (messageId) {
      const existing = await request<DiscordMessage>(`${channelPath}/messages/${messageId}`);
      if (!existing.ok) {
        if (existing.status !== 404) return fail(existing.reason, existing);
        create = true;
      } else {
        if (existing.data.id !== messageId || existing.data.channel_id !== input.threadId) return fail("invalid_response");
        pinned = existing.data.pinned === true;
        const identity = await request<{ id?: string }>("/users/@me");
        if (!identity.ok) return fail(identity.reason, identity);
        if (!identity.data.id || existing.data.author?.id !== identity.data.id || existing.data.webhook_id) {
          return fail("message_not_owned");
        }
        if (!existing.data.embeds?.some((embed) => embed.footer?.text.split("\n").at(-1) === marker)) {
          return fail("marker_mismatch");
        }
      }
    }
    if (!create) {
      const updated = await request<DiscordMessage>(`${channelPath}/messages/${messageId}`, "PATCH", body);
      if (!updated.ok) {
        if (updated.status !== 404) return fail(updated.reason, updated);
        create = true;
      } else {
        if (updated.data.id !== messageId || updated.data.channel_id !== input.threadId) return fail("invalid_response");
        pinned = updated.data.pinned === true;
      }
    }
    if (create) {
      await input.beforeCreate?.();
      // Discord deduplicates this nonce for a few minutes, including retries
      // after a 5xx. A deleted saved ID starts a different replacement nonce.
      const nonce = createHash("sha256").update(`${marker}:${input.threadId}:${input.messageId ?? "initial"}`)
        .digest("hex").slice(0, 25);
      const posted = await request<DiscordMessage>(`${channelPath}/messages`, "POST", { ...body, nonce, enforce_nonce: true });
      if (!posted.ok) return fail(posted.reason, posted);
      if (!posted.data.id || !/^\d{1,20}$/.test(posted.data.id) || posted.data.channel_id !== input.threadId) {
        return fail("invalid_response", { uncertain: true });
      }
      messageId = posted.data.id;
      created = true;
      pinned = posted.data.pinned === true;
      // A nonce-deduplicated response can contain an earlier body. Refresh it
      // so a recovered ID always represents this call's current summary.
      const updated = await request<DiscordMessage>(`${channelPath}/messages/${messageId}`, "PATCH", body);
      if (!updated.ok) return fail(updated.reason, updated);
      if (updated.data.id !== messageId || updated.data.channel_id !== input.threadId) return fail("invalid_response");
      pinned = updated.data.pinned === true;
    }
    if (!pinned) {
      // Current pin resource; /channels/{id}/pins/{id} is deprecated.
      const pin = await request<void>(`${channelPath}/messages/pins/${messageId}`, "PUT");
      if (!pin.ok) return { ok: true, messageId, pinned: false, created, reason: "pin_failed", status: pin.status };
      pinned = true;
    }
    return { ok: true, messageId, pinned, created };
  } catch {
    return fail("request_failed");
  }
}
