import { NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { dbEnabled } from "@/db";
import { getByManageToken, getByStatusToken, getById, addDesignMessage } from "@/lib/design-requests";
import { getByDesignRequestId, getRoster } from "@/lib/team-orders";
import { computeTeamOrderQuote } from "@/lib/team-order-pricing";
import { assistDesignThread } from "@/lib/design-assistant";
import { emailDesignerMessage } from "@/lib/email";
import { postDesignThreadUpdate } from "@/lib/discord";
import { smsIfConsented, textedRecently } from "@/lib/sms";
import { requireApiRole, type AdminSession } from "@/lib/admin-auth";
import { DESIGN_REPLY_LIMIT, needsTextReview } from "@/lib/customer-text-review";

export const runtime = "nodejs";
// Headroom for the human-like reply pause below (client's own message still
// returns instantly - the AI answer is posted after the delay in the
// background via waitUntil).
export const maxDuration = 300;

// The token doubles as auth AND identity: the private manage link belongs to
// the designer, the status link to the client.
async function resolve(token: string) {
  const asDesigner = await getByManageToken(token);
  if (asDesigner) return { request: asDesigner, from: "designer" as const };
  const asClient = await getByStatusToken(token);
  if (asClient) return { request: asClient, from: "client" as const };
  return null;
}

function safeMessagesForRole(
  messages: NonNullable<Awaited<ReturnType<typeof getById>>>["messages"],
  from: "designer" | "client",
) {
  if (from !== "designer") return messages ?? [];
  return (messages ?? []).map((message) =>
    message.from === "client" ? { ...message, name: "Customer" } : message,
  );
}

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!dbEnabled()) return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  const { token } = await params;
  const resolved = await resolve(token);
  if (!resolved) return NextResponse.json({ error: "Link not found" }, { status: 404 });
  if (resolved.from === "designer") {
    const gate = await requireApiRole("production");
    if (!gate.ok) return NextResponse.json({ error: gate.status === 403 ? "Forbidden" : "Unauthorized" }, { status: gate.status });
  }
  return NextResponse.json({ messages: safeMessagesForRole(resolved.request.messages, resolved.from) });
}

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!dbEnabled()) return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  const { token } = await params;
  const resolved = await resolve(token);
  if (!resolved) return NextResponse.json({ error: "Link not found" }, { status: 404 });
  let authenticatedSender: AdminSession | undefined;
  if (resolved.from === "designer") {
    const gate = await requireApiRole("production");
    if (!gate.ok) return NextResponse.json({ error: gate.status === 403 ? "Forbidden" : "Unauthorized" }, { status: gate.status });
    authenticatedSender = gate.session;
  }
  const { request, from } = resolved;

  let body: { text?: string; name?: string; attachments?: string[]; wordingReviewed?: boolean } = {};
  try {
    body = await req.json();
  } catch {}
  const draft = typeof body?.text === "string" ? body.text.trim() : "";
  if (authenticatedSender && needsTextReview(authenticatedSender) && draft) {
    if (body.wordingReviewed !== true) {
      return NextResponse.json({ error: "Review your reply before sending. Refresh this page if the preview is missing." }, { status: 409 });
    }
    if (draft.length > DESIGN_REPLY_LIMIT) {
      return NextResponse.json({ error: "Shorten your reply to 2,000 characters." }, { status: 400 });
    }
  }
  const text = draft.slice(0, DESIGN_REPLY_LIMIT);
  // Only accept our own Blob URLs, cap the count. A message can be just files.
  const attachments = (Array.isArray(body?.attachments) ? body.attachments : [])
    .filter((u): u is string => typeof u === "string" && /^https:\/\/[^ ]+\.public\.blob\.vercel-storage\.com\//.test(u))
    .slice(0, 10);
  if (!text && attachments.length === 0) {
    return NextResponse.json({ error: "Write a message or attach a file first." }, { status: 400 });
  }
  // A restricted designer is always attributed to their authenticated login
  // and cannot impersonate staff. Owner/staff retain the existing sender picker.
  const name = from === "designer"
    ? authenticatedSender?.role === "designer"
      ? authenticatedSender.name
      : (body.name ?? "").trim().slice(0, 40) || authenticatedSender?.name
    : undefined;

  try {
    const messages = await addDesignMessage(request.id, from, text, name, attachments);
    if (!messages) return NextResponse.json({ error: "Could not save" }, { status: 500 });

    // Notifications describe attachments even when there's no text.
    const attachNote = attachments.length ? `📎 ${attachments.length} attachment${attachments.length === 1 ? "" : "s"}` : "";
    const notifyText = [text, attachNote].filter(Boolean).join("\n") || attachNote;

    // Nudge the other side. Failures here shouldn't fail the send itself.
    const SITE = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
    const firstImage = attachments.find((u) => /\.(png|jpe?g|webp|gif)$/i.test(u));
    if (from === "designer") {
      // Debounce the text nudge: if the client already got a "new reply" text
      // in the last 20 min, don't send another (a burst of staff/AI replies
      // should be one text, not one each). Email + Discord still fire.
      const nudgeText = await textedRecently(request.contactPhone, "new reply on your", 20)
        ? null
        : smsIfConsented({
            phone: request.contactPhone,
            optInAt: request.smsOptInAt,
            body: `Slugger Athletics: new reply on your ${request.teamName} design (${request.reference}). Read + reply: ${SITE}/design/status/${request.statusToken}`,
          });
      await Promise.allSettled([
        ...(nudgeText ? [nudgeText] : []),
        emailDesignerMessage({
          to: request.contactEmail,
          teamName: request.teamName,
          reference: request.reference,
          text: notifyText,
          fromName: name,
          statusUrl: `${SITE}/design/status/${request.statusToken}`,
        }),
        postDesignThreadUpdate({
          threadId: request.discordThreadId ?? undefined,
          title: `💬 ${name ? `${name} messaged the client` : "Question sent to client"} - ${request.teamName} (${request.reference})`,
          description: notifyText.slice(0, 2000),
          imageUrl: firstImage,
          username: "Slugger Design Requests",
        }),
      ]);
    } else {
      await postDesignThreadUpdate({
        threadId: request.discordThreadId ?? undefined,
        title: `💬 Client replied - ${request.teamName} (${request.reference})`,
        description: notifyText.slice(0, 2000),
        imageUrl: firstImage,
        username: "Slugger Design Requests",
      });

      // AI assistant: answer routine questions; escalate anything sensitive
      // (discounts, refunds, complaints) to staff instead of replying. This
      // runs in the BACKGROUND after a human-like pause (30-60s) so it does
      // not reply the instant the client hits send, and so the client's own
      // message returns to them immediately. Best-effort - never fails the send.
      if (text) {
        waitUntil((async () => {
          try {
            // 2-3 minute pause: clients often send thoughts in bursts, and
            // staff deserve first crack at answering personally.
            await new Promise((r) => setTimeout(r, 120000 + Math.floor(Math.random() * 60000)));
            // Stand down if the thread moved on during the pause - staff
            // already answered, or the client added another message (whose own
            // run will reply with the full picture). Without this the bot
            // answers message 1 of 3 while the client is still typing.
            const fresh = await getById(request.id);
            if (!fresh || (fresh.messages ?? []).length !== messages.length) return;
            const order = await getByDesignRequestId(request.id);
            const roster = order ? await getRoster(order.id) : [];
            const result = await assistDesignThread({
              design: {
                reference: fresh.reference,
                teamName: fresh.teamName,
                sport: fresh.sport,
                status: fresh.status,
                revisionsUsed: fresh.revisionsUsed,
                maxRevisions: fresh.maxRevisions,
                proofCount: fresh.proofImages?.length ?? 0,
                rush: fresh.rush,
                neededBy: fresh.neededBy,
              },
              order: order
                ? {
                    reference: order.reference,
                    status: order.status,
                    items: order.items ?? ["jersey"],
                    rosterCount: roster.length,
                    estimateCents: roster.length ? computeTeamOrderQuote(order, roster).totalCents : null,
                    quotedTotalCents: order.quotedTotalCents,
                    depositPaidAt: order.depositPaidAt,
                    invoicePaidAt: order.invoicePaidAt,
                    shippedAt: order.shippedAt,
                    rushShipping: order.rushShipping,
                  }
                : null,
              messages,
            });
            if (result?.action === "answer" && result.reply) {
              // Clients see "Support · Slugger Athletics" - never an AI label.
              // Staff can tell it was the bot from the Discord log.
              await addDesignMessage(request.id, "designer", result.reply, "Support");
              // Tell the client a reply is waiting - without this, anyone who
              // closed the page never learns they got an answer.
              await emailDesignerMessage({
                to: request.contactEmail,
                teamName: request.teamName,
                reference: request.reference,
                text: result.reply,
                fromName: "Support",
                statusUrl: `${SITE}/design/status/${request.statusToken}`,
              }).catch((e) => console.error("AI reply email failed:", e));
              if (!(await textedRecently(request.contactPhone, "new reply on your", 20))) {
                await smsIfConsented({
                  phone: request.contactPhone,
                  optInAt: request.smsOptInAt,
                  body: `Slugger Athletics: new reply on your ${request.teamName} design (${request.reference}). Read + reply: ${SITE}/design/status/${request.statusToken}`,
                });
              }
              // Log the exchange to Discord so staff can correct a bad answer.
              // flagStaff (discount asks): the AI sent the holding reply per
              // policy, but the real number needs a human - ping for follow-up.
              await postDesignThreadUpdate({
                threadId: request.discordThreadId ?? undefined,
                title: result.flagStaff
                  ? `🤖🙋 AI sent a holding reply - follow up personally - ${request.teamName} (${request.reference})`
                  : `🤖 AI answered - ${request.teamName} (${request.reference})`,
                description: `**Q:** ${text.slice(0, 600)}\n**A:** ${result.reply.slice(0, 1200)}`,
                username: "Slugger Design Requests",
                mention: Boolean(result.flagStaff),
              });
            } else if (result?.action === "escalate") {
              await postDesignThreadUpdate({
                threadId: request.discordThreadId ?? undefined,
                title: `🙋 Needs a human reply - ${request.teamName} (${request.reference})`,
                description: `${result.reason ? `${result.reason}\n` : ""}**Client:** ${text.slice(0, 1000)}`,
                username: "Slugger Design Requests",
                mention: true,
              });
            }
          } catch (e) {
            console.error("design assistant hook failed:", e);
          }
        })());
      }
    }

    return NextResponse.json({ ok: true, messages: safeMessagesForRole(messages, from) });
  } catch (e) {
    console.error("addDesignMessage failed:", e);
    return NextResponse.json({ error: "Could not save" }, { status: 500 });
  }
}
