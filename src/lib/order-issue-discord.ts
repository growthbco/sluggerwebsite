// Server-side Order Issue Review receipts. Customer contact information,
// narratives, player details, and photos stay in the authenticated admin view.
// The Discord server may include production partners, so this is intentionally
// a minimal receipt rather than a copy of the customer's submission.

const DISCORD_API = "https://discord.com/api/v10";
const GOLD = 0xb8a36c;
let discoveredChannelId: string | null = null;

export type OrderIssueDiscordPayload = {
  reference: string;
  orderReference: string;
  teamName?: string | null;
  categoryLabel: string;
  /** Use product labels, not customer narratives or player/contact details. */
  affectedItems: Array<{ piece: string; quantity: number }>;
  /** Staff-facing labels generated from the form's coverage answers. */
  coverageFlags: string[];
  /** A staff-only URL without a customer manage token or signed photo URL. */
  adminUrl: string;
  photoCount?: number;
};

/** Keep user-entered labels from formatting the receipt or creating mentions. */
function plainLabel(value: string, limit: number): string {
  return value
    .replace(/[\r\n\t]/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/@/g, "@\u200b")
    .replace(/([\\`*_{}[\]()#+.!|~>])/g, "\\$1")
    .replace(/</g, "‹")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

function staffUrl(value: string): string | null {
  try {
    const url = new URL(value);
    const isLocal = ["localhost", "127.0.0.1"].includes(url.hostname);
    if (url.protocol !== "https:" && !(isLocal && url.protocol === "http:")) return null;
    if (url.username || url.password || !url.pathname.startsWith("/admin/")) return null;
    return url.toString().length <= 512 ? url.toString() : null;
  } catch {
    return null;
  }
}

async function orderIssuesChannelId(token: string): Promise<string | null> {
  const configured = process.env.DISCORD_ORDER_ISSUES_CHANNEL_ID?.trim();
  if (configured) return /^\d{17,20}$/.test(configured) ? configured : null;
  if (discoveredChannelId) return discoveredChannelId;

  const headers = { Authorization: `Bot ${token}` };
  let guildId = process.env.DISCORD_GUILD_ID?.trim();
  if (guildId && !/^\d{17,20}$/.test(guildId)) return null;
  if (!guildId) {
    const guildResponse = await fetch(`${DISCORD_API}/users/@me/guilds?limit=100`, {
      headers,
      signal: AbortSignal.timeout(8_000),
    });
    if (!guildResponse.ok) return null;
    const guilds = await guildResponse.json() as Array<{ id: string }>;
    // Never guess a destination if this bot is later added to another server.
    if (!Array.isArray(guilds) || guilds.length !== 1) return null;
    guildId = guilds[0].id;
  }

  const channelResponse = await fetch(`${DISCORD_API}/guilds/${guildId}/channels`, {
    headers,
    signal: AbortSignal.timeout(8_000),
  });
  if (!channelResponse.ok) return null;
  const channels = await channelResponse.json() as Array<{ id: string; name: string; type: number }>;
  if (!Array.isArray(channels)) return null;
  const matches = channels.filter((channel) => channel.type === 0 && channel.name === "order-issues");
  if (matches.length !== 1) return null;
  discoveredChannelId = matches[0].id;
  return discoveredChannelId;
}

/** Best-effort notification after the issue is saved. A Discord outage or
 * missing configuration must never discard a customer's intake submission. */
export async function postOrderIssueToDiscord(issue: OrderIssueDiscordPayload): Promise<boolean> {
  const token = process.env.DISCORD_BOT_TOKEN?.trim();
  if (!token) return false;

  try {
    const channelId = await orderIssuesChannelId(token);
    if (!channelId) return false;
    const adminUrl = staffUrl(issue.adminUrl);
    if (!adminUrl) {
      console.error("Order issue Discord notification skipped: invalid staff URL");
      return false;
    }

    const pieces = new Map<string, number>();
    for (const item of issue.affectedItems) {
      if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0) continue;
      const label = plainLabel(item.piece, 100) || "Other item";
      pieces.set(label, (pieces.get(label) ?? 0) + item.quantity);
    }

    const fields = [
      { name: "Order", value: plainLabel(issue.orderReference, 100) || "Not provided", inline: true },
      { name: "Team", value: plainLabel(issue.teamName ?? "", 100) || "Not provided", inline: true },
      { name: "Issue reported", value: plainLabel(issue.categoryLabel, 150) || "Order issue", inline: false },
      ...Array.from(pieces).slice(0, 15).map(([piece, quantity]) => ({
        name: piece,
        value: `${quantity} affected ${quantity === 1 ? "piece" : "pieces"}`,
        inline: false,
      })),
    ];
    if (pieces.size > 15) {
      fields.push({ name: "Additional pieces", value: "See the full submission in admin.", inline: false });
    }
    if (issue.coverageFlags.length) {
      fields.push({
        name: "Coverage review flags",
        value: issue.coverageFlags.slice(0, 6).map((flag) => `• ${plainLabel(flag, 145)}`).join("\n"),
        inline: false,
      });
    }
    if (Number.isSafeInteger(issue.photoCount) && (issue.photoCount ?? 0) > 0) {
      fields.push({ name: "Photos", value: `${issue.photoCount} attached in admin`, inline: true });
    }

    const response = await fetch(`${DISCORD_API}/channels/${channelId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bot ${token}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(8_000),
      body: JSON.stringify({
        // Discord deduplicates simultaneous/recent retries from the same bot.
        // The saved report's notified timestamp remains the durable marker.
        nonce: issue.reference.slice(0, 25),
        enforce_nonce: true,
        allowed_mentions: { parse: [], users: [], roles: [], replied_user: false },
        embeds: [{
          title: `Order Issue Review — ${plainLabel(issue.reference, 80)}`,
          description: "New customer submission. Review the evidence and approved order before deciding coverage. Submission is not an approval for a refund or remake.",
          color: GOLD,
          fields,
          timestamp: new Date().toISOString(),
        }],
        components: [{
          type: 1,
          components: [{ type: 2, style: 5, label: "Review issue and photos", url: adminUrl }],
        }],
      }),
    });
    if (!response.ok) {
      // Avoid logging request data or Discord's echoed message contents.
      console.error("Order issue Discord notification failed:", response.status);
      return false;
    }
    return true;
  } catch (error) {
    console.error("Order issue Discord notification error:", error instanceof Error ? error.name : "UnknownError");
    return false;
  }
}
