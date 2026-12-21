import { callbackNumber, customerNumber } from "@/lib/caller-id";
import { deniedPhones } from "@/lib/call-permission";
import { coleCallers } from "@/lib/cole-caller";
import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/admin-auth";
import { namesByPhone } from "@/lib/sms-crm";
import { getContactFollowUps } from "@/lib/contact-follow-ups";

export const runtime = "nodejs";

// Recent calls on the shop line for the Dialer's Recents tab, straight from
// Twilio's call log (both directions), with customer names attached.
export async function GET() {
  const gate = await requireApiRole("voice");
  if (!gate.ok) return NextResponse.json({ error: gate.status === 403 ? "Forbidden" : "Unauthorized" }, { status: gate.status });
  const acct = process.env.TWILIO_ACCOUNT_SID;
  const ourNumber = process.env.TWILIO_FROM || "+13524147270";
  if (!acct || !process.env.TWILIO_AUTH_TOKEN) return NextResponse.json({ error: "Not configured" }, { status: 503 });
  const auth = "Basic " + Buffer.from(`${acct}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64");

  try {
    const [outRes, inRes, names, followUps] = await Promise.all([
      fetch(`https://api.twilio.com/2010-04-01/Accounts/${acct}/Calls.json?From=${encodeURIComponent(ourNumber)}&PageSize=20`, { headers: { Authorization: auth } }),
      fetch(`https://api.twilio.com/2010-04-01/Accounts/${acct}/Calls.json?To=${encodeURIComponent(ourNumber)}&PageSize=20`, { headers: { Authorization: auth } }),
      namesByPhone(),
      gate.session.role === "follow_up" ? getContactFollowUps() : Promise.resolve(null),
    ]);
    if (!outRes.ok || !inRes.ok) return NextResponse.json({ error: "History unavailable" }, { status: 502 });
    const out = (await outRes.json()).calls ?? [];
    const inc = (await inRes.json()).calls ?? [];
    type TwilioCall = { sid: string; to: string; from: string; start_time: string; duration: string; status: string; parent_call_sid: string | null };
    const key = (p: string) => p.replace(/\D/g, "").slice(-10);
    const allowed = followUps
      ? new Set(followUps.filter((contact) => !contact.doNotCall && contact.category !== "closed" && contact.category !== "archived").map((contact) => key(contact.phone)))
      : null;
    const incoming = (inc as TwilioCall[]).filter(c => !c.parent_call_sid && !c.from?.startsWith("client:"));
    const cole = await coleCallers(incoming.map(c => c.sid));
    const calls = [...(out as TwilioCall[]).filter(c => !c.parent_call_sid && c.to !== ourNumber)
      .map(c => ({ c, direction: "out" as const, other: c.to })),
      ...incoming.map(c => ({ c, direction: "in" as const,
        other: customerNumber(cole?.get(c.sid), c.to) ?? customerNumber(c.from, c.to) }))]
      // Child legs (our forward-to-cell dial, browser client legs) duplicate
      // the parent call - keep parents and real numbers only.
      .flatMap(({ c, direction, other }) => {
        const number = callbackNumber(other);
        return number ? [{ c, direction, other: number }] : [];
      })
      .filter(({ other }) => !allowed || allowed.has(key(other)))
      .sort((a, b) => +new Date(b.c.start_time) - +new Date(a.c.start_time))
      .slice(0, 20)
      .map(({ c, direction, other }) => ({
        direction,
        cole: direction === "in" && !!cole?.has(c.sid),
        number: other,
        name: names.get(key(other)) ?? null,
        at: c.start_time,
        durationSec: Number(c.duration) || 0,
        status: c.status,
      }));
    const denied = await deniedPhones(calls.map(c => c.number));
    return NextResponse.json({ calls: calls.filter(c => !denied.has(c.number)) });
  } catch (e) {
    console.error("voice recents failed:", e);
    return NextResponse.json({ error: "Could not load call history" }, { status: 502 });
  }
}
