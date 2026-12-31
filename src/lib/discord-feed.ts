import { z } from "zod";

export type DiscordFeedMessage = {
  id: string;
  author: string;
  bot: boolean;
  at: string;
  edited: boolean;
  editedAt?: string;
  text: string;
  attachments: string[];
  url: string;
};

export type DiscordFeed = {
  threadId: string;
  threadUrl: string;
  name: string;
  archived: boolean;
  messages: DiscordFeedMessage[];
  before: string | null;
  notice?: string;
};

export const discordId = z.string().regex(/^\d{15,22}$/);
const pageSize = 25;
const channel = z.object({
  id: discordId, guild_id: discordId, type: z.number(), name: z.string().optional(),
  thread_metadata: z.object({ archived: z.boolean().optional() }).optional(),
});
// Ignore embeds, components, referenced messages, signed file URLs and other
// non-conversation data, including the private links in our own webhooks.
const message = z.object({
  id: discordId, channel_id: discordId, timestamp: z.string().refine(s => Number.isFinite(Date.parse(s))),
  edited_timestamp: z.string().nullish(), type: z.number().optional(),
  content: z.string().nullish(), webhook_id: z.string().nullish(),
  author: z.object({ username: z.string(), global_name: z.string().nullish(), bot: z.boolean().optional() }),
  member: z.object({ nick: z.string().nullish() }).nullish(),
  attachments: z.array(z.object({ filename: z.string() })).optional(),
});
const page = z.array(message).max(pageSize);

export class DiscordFeedError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly retryAfter?: number) {
    super(message);
  }
}

const inaccessible = () => new DiscordFeedError(403, "inaccessible",
  "Check the linked Discord thread and the bot’s View Channel and Read Message History permissions.");
const unavailable = () => new DiscordFeedError(502, "unavailable", "Could not load messages from Discord. Try again shortly.");

async function read(path: string, token: string, signal: AbortSignal) {
  const response = await fetch("https://discord.com/api/v10/channels/" + path, {
    method: "GET", headers: { Authorization: "Bot " + token }, redirect: "error", cache: "no-store", signal,
  });
  if (response.status === 429) {
    const data = await response.json().catch(() => null);
    const delay = Number(response.headers.get("Retry-After") || data?.retry_after);
    throw new DiscordFeedError(429, "rate_limited", "Discord asked us to wait before refreshing.",
      Number.isFinite(delay) && delay > 0 ? Math.ceil(delay) : 30);
  }
  if (response.status === 401) throw new DiscordFeedError(503, "unconfigured", "Check the Discord bot credentials.");
  if (response.status === 403 || response.status === 404) throw inaccessible();
  if (!response.ok) throw unavailable();
  return response.json() as Promise<unknown>;
}

// Staff get the message text, tracking numbers and filename labels. Follow
// the jump link in Discord itself to open links, files and rich content.
function plain(value: string, token: string, limit: number) {
  return value.split(token).join("[hidden]")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/(?:[a-z][\w+.-]{0,15}:\/\/|www\.|(?:\b[\w.-]+\.[a-z]{2,12})?\/(?:design|team-order|admin|api|portal)\/|\b[\w.-]+\.[a-z]{2,12}\/)[^\s<>]+/gi, "[link]")
    .replace(/<@!?\d+>/g, "@member").replace(/<@&\d+>/g, "@role").replace(/<#\d+>/g, "#channel")
    .replace(/<a?:(\w+):\d+>/g, ":$1:")
    .replace(/[^\s<>@]+@[^\s<>@]+\.[a-z]{2,}/gi, "[email]")
    // A ten-digit waybill can look like a US phone number. Preserve it only
    // when the message explicitly labels it as a shipment.
    .replace(/(?<!\w)(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}(?!\w)/g,
      (number: string, index: number, source: string) =>
        /^\d{10}$/.test(number) && /\b(?:dhl(?: express)?|tracking|awb|waybill)(?:\s+(?:number|no\.?))?[\s:#-]*$/i.test(source.slice(Math.max(0, index - 40), index))
          ? number : "[phone]")
    .replace(/\b(?:bearer|(?:access[_-]?|manage[_-]?|status[_-]?|bot[_-]?)?token|password|secret|api[_-]?key)[\s:=]+\S+/gi, "[hidden]")
    .replace(/\b(?:[rsp]k_(?:live|test)_|whsec_|cs_(?:live|test)_|pi_)[\w-]+/gi, "[hidden]")
    .trim().slice(0, limit);
}

export async function readDiscordFeed(threadId: string, before?: string, caller?: AbortSignal): Promise<DiscordFeed> {
  const token = process.env.DISCORD_BOT_TOKEN?.trim();
  if (!token) throw new DiscordFeedError(503, "unconfigured", "The Discord bot isn’t configured.");
  if (!discordId.safeParse(threadId).success || (before !== undefined && !discordId.safeParse(before).success))
    throw new DiscordFeedError(400, "invalid_input", "Invalid thread or message reference.");

  const timeout = AbortSignal.timeout(9000);
  const signal = caller ? AbortSignal.any([caller, timeout]) : timeout;
  try {
    // A linked thread can be archived. Reading it should never unarchive it,
    // change its pins, or fall back to the parent forum or a different team.
    const parsed = channel.safeParse(await read(threadId, token, signal));
    const guild = process.env.DISCORD_GUILD_ID?.trim();
    if (!parsed.success || parsed.data.id !== threadId || ![10, 11, 12].includes(parsed.data.type) ||
        (guild && parsed.data.guild_id !== guild)) throw inaccessible();
    const thread = parsed.data;
    const threadUrl = "https://discord.com/channels/" + thread.guild_id + "/" + threadId;
    const query = "?limit=" + pageSize + (before ? "&before=" + before : "");
    const rows = page.safeParse(await read(threadId + "/messages" + query, token, signal));
    if (!rows.success || rows.data.some(m => m.channel_id !== threadId)) throw unavailable();

    let hidden = false;
    const messages = rows.data.map((m): DiscordFeedMessage => {
      const bot = !!(m.author.bot || m.webhook_id);
      const author = plain(m.member?.nick || m.author.global_name || m.author.username, token, 80);
      const text = bot ? "Automated update" : plain(m.content ?? "", token, 4000);
      const attachments = bot ? [] : (m.attachments ?? []).slice(0, 10)
        .map(file => plain(file.filename, token, 120)).filter(Boolean);
      if (!bot && !text && !attachments.length && (m.type == null || m.type === 0 || m.type === 19)) hidden = true;
      return {
        id: m.id, author: author || "Discord member", bot, at: new Date(m.timestamp).toISOString(),
        edited: !!m.edited_timestamp, ...(m.edited_timestamp ? { editedAt: m.edited_timestamp } : {}), text, attachments, url: threadUrl + "/" + m.id,
      };
    });
    // Snowflakes are wider than a JS number. Sort without precision loss.
    messages.sort((a, b) => b.id.length - a.id.length || b.id.localeCompare(a.id));
    return {
      threadId, threadUrl, name: plain(thread.name || "Discord thread", token, 100),
      archived: !!thread.thread_metadata?.archived, messages,
      before: messages.length === pageSize ? messages[pageSize - 1].id : null,
      notice: hidden ? "Some messages have no visible text or files. Check Message Content access or open Discord."
        : !messages.length && !before ? "If you expected messages, check the bot’s Read Message History permission." : undefined,
    };
  } catch (err) {
    if (err instanceof DiscordFeedError) throw err;
    if (signal.aborted) throw new DiscordFeedError(504, "timeout", "Discord took too long to respond. Try again.");
    throw unavailable();
  }
}
