import "server-only";
import type { Leg, Recording } from "./call-state";

// Live call log straight from Twilio's REST API - no local table to keep in
// sync. We list recent calls, collapse the internal dial legs,
// and attach each call's recording. Recording audio is streamed through an
// authenticated admin route (Twilio media needs our credentials), never a
// public link.

export function twilioVoiceEnabled(): boolean {
  return Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN);
}

function auth(): string {
  return "Basic " + Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64");
}

async function tw(path: string): Promise<Record<string, unknown> | null> {
  const acct = process.env.TWILIO_ACCOUNT_SID;
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${acct}/${path}`, {
      headers: { Authorization: auth() },
      cache: "no-store", signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

// Only take pagination tokens from provider URLs. Never forward credentials
// to a supplied URL. Consolidate across pages, since sibling legs can straddle them.
async function pages(resource: "Calls" | "Recordings", count: number, through?: string) {
  const key = resource.toLowerCase();
  const params = new URLSearchParams({ PageSize: "100" });
  if (through) params.set(resource === "Calls" ? "StartTime<" : "DateCreated<", through);
  const rows: unknown[] = [];
  for (let page = 0; page < count; page++) {
    const data = await tw(resource + ".json?" + params);
    if (!Array.isArray(data?.[key])) throw new Error("Could not load " + resource);
    rows.push(...data[key]);
    if (!data.next_page_uri) return { rows, more: false };
    const next = new URL(String(data.next_page_uri), "https://api.twilio.com").searchParams;
    const token = next.get("PageToken");
    if (!token) throw new Error("Incomplete page from " + resource);
    params.set("PageToken", token);
    params.set("Page", next.get("Page") || String(page + 1));
  }
  return { rows, more: true };
}

export async function listRecentCalls(count: number, through?: string) {
  const [calls, audio] = await Promise.all([
    pages("Calls", count, through),
    pages("Recordings", count, through).catch(() => null),
  ]);
  return {
    calls: calls.rows as Leg[], more: calls.more,
    recordings: (audio?.rows ?? []) as Recording[], audioUnavailable: !audio, partialAudio: Boolean(audio?.more),
  };
}

/** Fetch one recording's MP3 bytes (authenticated) for the admin audio proxy. */
export async function getRecordingMedia(sid: string): Promise<{ buf: Buffer; contentType: string } | null> {
  if (!twilioVoiceEnabled()) return null;
  const acct = process.env.TWILIO_ACCOUNT_SID;
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${acct}/Recordings/${sid}.mp3`, {
      headers: { Authorization: auth() },
      cache: "no-store",
    });
    if (!res.ok) return null;
    return { buf: Buffer.from(await res.arrayBuffer()), contentType: res.headers.get("content-type") || "audio/mpeg" };
  } catch {
    return null;
  }
}
