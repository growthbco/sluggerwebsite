import { readDiscordFeed } from "./discord-feed";
import { archiveIfStillQuiet, type ArchiveCandidate } from "./design-cleanup";

const DAY = 86_400_000;

// Check message metadata only, including sent, spam and trash. Our normal
// proof reply log is partial and a customer can always use the original email.
export async function quietMailbox(c: ArchiveCandidate, access: string) {
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(c.email) ||
      !/^DR-[A-Z0-9]+$/.test(c.reference) || !/^TO-[A-Z0-9]+$/.test(c.orderRef)) return false;
  const after = Math.floor(Date.parse(c.shipped) / 1000) - 1;
  if (!(after > 0)) return false;
  const url = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages");
  url.searchParams.set("q", `in:anywhere after:${after} {from:${c.email} to:${c.email} "${c.reference}" "${c.orderRef}"}`);
  url.searchParams.set("maxResults", "1");
  url.searchParams.set("includeSpamTrash", "true");
  url.searchParams.set("fields", "messages(id),resultSizeEstimate,nextPageToken");
  const res = await fetch(url, { headers: { Authorization: "Bearer " + access },
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(6500) });
  if (!res.ok) throw new Error("Gmail check unavailable");
  const hits = await res.json();
  return hits?.resultSizeEstimate === 0 && !hits.nextPageToken &&
    (hits.messages === undefined || (Array.isArray(hits.messages) && hits.messages.length === 0));
}

export async function quietDiscord(c: ArchiveCandidate) {
  const feed = await readDiscordFeed(c.thread);
  // Never close an open post. Discord already shelves idle forum posts.
  if (!feed.archived || feed.threadId !== c.thread || feed.notice || !feed.messages.length) return false;
  const ship = Date.parse(c.shipped);
  const cutoff = Date.now() - 60 * DAY;
  if (!Number.isFinite(ship) || ship >= cutoff) return false;
  for (const m of feed.messages) {
    const at = Date.parse(m.at);
    const edited = m.edited ? Date.parse(m.editedAt ?? "") : at;
    if (!Number.isFinite(at) || !Number.isFinite(edited)) return false;
    const last = Math.max(at, edited);
    if (last >= cutoff || (!m.bot && last >= ship)) return false;
  }
  // A page of bot messages must not mask an earlier customer problem.
  return !feed.before || feed.messages.some(m => Date.parse(m.at) < ship);
}

type Checks = {
  mail: typeof quietMailbox;
  discord: typeof quietDiscord;
  save: typeof archiveIfStillQuiet;
};

// Keep each verification next to its guarded write. A failed read or a race
// leaves that design accessible. No job ever sends a message or edits Discord.
export async function checkCompleted(
  candidates: ArchiveCandidate[], access: string,
  checks: Checks = { mail: quietMailbox, discord: quietDiscord, save: archiveIfStillQuiet },
) {
  let archived = 0;
  let unavailable = 0;
  for (const c of candidates) {
    try {
      if (!access || !await checks.mail(c, access) || !await checks.discord(c)) continue;
      if (await checks.save(c)) archived++;
    } catch {
      unavailable++;
    }
  }
  return { archived, unavailable };
}
