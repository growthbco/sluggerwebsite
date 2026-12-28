import { NextResponse } from "next/server";
import { del } from "@vercel/blob";
import { saveRecoloredMaster } from "@/lib/recolored-master";
import { readStudioProof } from "@/lib/slugger-proof";
import { dbEnabled } from "@/db";
import { getByManageToken, addProofImages, removeProofImage, setProofAvailability } from "@/lib/design-requests";
import { customerRosterLockMessage, getByDesignRequestId } from "@/lib/team-orders";
import { emailProofReady } from "@/lib/email";
import { recordNotificationEmail } from "@/lib/order-notification";
import { smsIfConsented } from "@/lib/sms";
import { postDesignThreadUpdate } from "@/lib/discord";
import { scheduleDiscordThreadSummaryRefresh } from "@/lib/discord-project-summary";

export const runtime = "nodejs";

// Designer uploads one or more proof image URLs (already uploaded to Blob).
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!dbEnabled()) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }
  const { token } = await params;
  const request = await getByManageToken(token);
  if (!request) return NextResponse.json({ error: "Link not found" }, { status: 404 });
  const linkedOrder = await getByDesignRequestId(request.id);
  const productionLock = linkedOrder ? customerRosterLockMessage(linkedOrder) : null;
  if (productionLock) {
    return NextResponse.json({ error: `A new proof cannot be sent after production is funded. ${productionLock}` }, { status: 409 });
  }

  let body: { urls?: string[]; labels?: Record<string, string>; replaceCurrentReview?: boolean; studioProof?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const urls = Array.isArray(body?.urls) ? body.urls.filter(url => typeof url === "string" && url.trim()) : [];
  if (urls.length === 0) {
    return NextResponse.json({ error: "No proof URLs provided." }, { status: 400 });
  }

  const studioProof = readStudioProof(body.studioProof);
  const studio = request.aiDesignState;
  const render = studioProof && studio?.versions.find(v => v.url === studioProof.sourceUrl);
  if (Object.values(studio?.sentProofs ?? {}).some(p => p.masterUrl && urls.includes(p.masterUrl))) {
    return NextResponse.json({ error: "Use the customer proof instead of a clean studio file." }, { status: 400 });
  }
  if (body.studioProof !== undefined && (!studioProof || !render || urls.length !== 1 ||
      request.proofImages?.includes(urls[0]) ||
      studio?.versions.some(v => v.url === urls[0] || v.cleanUrl === urls[0]))) {
    return NextResponse.json({ error: "Open the saved design and check the proof colors before sending." }, { status: 400 });
  }
  // Only trust the server-resolved original. readStudioProof strips any
  // browser-supplied master URL, including on a retry or an unchanged send.
  const source = studioProof?.spec.sourceColors;
  if (studioProof && source?.some((hex, i) => hex !== studioProof.spec.colors[i])) {
    if (!render?.cleanUrl || render.cleanUrl === render.url) {
      return NextResponse.json({ error: "This preview has no clean original. Generate a fresh studio design before sending new colors." }, { status: 409 });
    }
    try {
      const master = await saveRecoloredMaster(request.reference, render.cleanUrl, source, studioProof.spec.colors);
      if (!master) return NextResponse.json({ error: "Some color edits did not match the original jersey. Check your swatches before sending." }, { status: 422 });
      studioProof.masterUrl = master;
    } catch {
      console.error("Could not save the recolored original", request.reference);
      return NextResponse.json({ error: "Could not prepare the recolored original. No proof was sent. Please try again." }, { status: 502 });
    }
  }
  const masterUrl = studioProof?.masterUrl;
  try {
    let proofAt: string | undefined;
    const saved = await addProofImages(request.id, urls, body.labels, {
      replaceCurrentReview: body.replaceCurrentReview === true,
      studioProof,
      onSavedAt: at => { proofAt = at.toISOString(); },
    });
    if (!saved) {
      // A confirmed stale write cannot own this new, randomly suffixed file.
      if (masterUrl) await del(masterUrl).catch(() => console.error("Unused recolor file", request.reference));
      return NextResponse.json({ error: "Check the current proofs before sending. Restore previous files individually and keep approved designs." }, { status: 409 });
    }
    const SITE = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
    const statusUrl = `${SITE}/design/status/${request.statusToken}`;

    // VERIFY the client was actually reached. Email is the only channel unless
    // they opted into texts, so a silent email failure = they got nothing.
    // Retry the email once, then surface the true outcome (a "proof_sent" flag
    // that isn't backed by a delivered notification is how clients slip through).
    const sendProof = () => emailProofReady({
      to: request.contactEmail, teamName: request.teamName, reference: request.reference, statusUrl,
    }).catch(() => false);
    const emailed = await sendProof() || await sendProof();
    if (proofAt) await recordNotificationEmail(request.contactEmail, emailed, { designRequestId: request.id, proofAt });
    const texted = await smsIfConsented({
      phone: request.contactPhone,
      optInAt: request.smsOptInAt,
      body: `Slugger Athletics: your ${request.teamName} design proof is ready! 🎨 Review + approve: ${statusUrl}`,
    });

    // Human-readable delivery outcome, shown to the staffer who sent it AND
    // logged in the Discord thread so nothing goes out unnoticed.
    const undelivered = !emailed && !texted;
    const notice = emailed
      ? texted
        ? "Emailed and texted the client."
        : "Emailed the client. No text backup - they are not opted into SMS, so follow up if you do not hear back."
      : texted
        ? "Email FAILED - reached the client by text only. Double-check the email address on file."
        : "NOT DELIVERED - the email failed and the client has no SMS opt-in. Send them the link manually.";

    // Log into the Discord thread so the team has a single timeline.
    const colorNotice = masterUrl
      ? "\n⚠️ Jersey colors changed. Earlier asset sheets may be outdated. Verify the approved colors before printing."
      : "";
    await postDesignThreadUpdate({
      threadId: request.discordThreadId ?? undefined,
      title: `${undelivered ? "⚠️" : "📤"} Proof sent - ${request.teamName} (${request.reference})`,
      description: `${urls.length} proof${urls.length === 1 ? "" : "s"} sent for review. ${notice}${colorNotice}${undelivered ? `\nClient link: ${statusUrl}` : ""}`,
      imageUrl: urls[urls.length - 1],
      username: "Slugger Design Requests",
    });
    scheduleDiscordThreadSummaryRefresh(request.discordThreadId);
    return NextResponse.json({ ok: true, emailed, texted, notice, masterUrl });
  } catch (e) {
    console.error("addProofImages failed:", e);
    return NextResponse.json({ error: "Could not save proof" }, { status: 500 });
  }
}

// Designer removes a single proof they'd previously sent (e.g. stale old ones).
export async function DELETE(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!dbEnabled()) return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  const { token } = await params;
  const request = await getByManageToken(token);
  if (!request) return NextResponse.json({ error: "Link not found" }, { status: 404 });
  let body: { url?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid request" }, { status: 400 }); }
  const url = (body.url ?? "").trim();
  if (!url) return NextResponse.json({ error: "No proof specified." }, { status: 400 });
  try {
    if (!await removeProofImage(request.id, url)) return NextResponse.json({ error: "This proof is locked or changed. Refresh and try again." }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("removeProofImage failed:", e);
    return NextResponse.json({ error: "Could not remove proof" }, { status: 500 });
  }
}

// Staff manage link only. Changing availability never sends a notification.
export async function PATCH(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!dbEnabled()) return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  const request = await getByManageToken((await params).token);
  if (!request) return NextResponse.json({ error: "Link not found" }, { status: 404 });
  const body = await req.json().catch(() => null);
  if (typeof body?.url !== "string" || typeof body.available !== "boolean")
    return NextResponse.json({ error: "Choose a proof and its availability." }, { status: 400 });
  const saved = await setProofAvailability(request, body.url, body.available);
  if (!saved) return NextResponse.json({ error: "Keep one proof active. Approved designs and closed orders are locked. Refresh to check the current set." }, { status: 409 });
  return NextResponse.json(saved);
}
