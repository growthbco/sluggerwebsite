import { NextResponse } from "next/server";
import { postContactToDiscord } from "@/lib/discord";
import { emailContactSubmission } from "@/lib/email";
import { head } from "@vercel/blob";
import { CONTACT_ATTACHMENT_TYPES, MAX_CONTACT_ATTACHMENT_BYTES, parseContactAttachments } from "@/lib/contact-attachments";

export const runtime = "nodejs";

export async function POST(req: Request) {
  let body: {
    name?: string;
    email?: string;
    phone?: string;
    subject?: string;
    message?: string;
    attachments?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const message = typeof body?.message === "string" ? body.message.trim() : "";

  if (!name || !email || !message) {
    return NextResponse.json({ error: "Name, email, and message are required." }, { status: 400 });
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
  }
  if (name.length > 160 || email.length > 254 || message.length > 10000
    || (typeof body.phone === "string" && body.phone.length > 40)
    || (typeof body.subject === "string" && body.subject.length > 120)) {
    return NextResponse.json({ error: "Please shorten your contact details or message (10,000 characters maximum)." }, { status: 400 });
  }

  let attachments;
  try {
    attachments = parseContactAttachments(body.attachments);
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
  try {
    await Promise.all(attachments.map(async (attachment) => {
      // Resolve the pathname against OUR store, then require the returned URL
      // to match. Never fetch a caller-provided host with server credentials.
      const file = await head(new URL(attachment.url).pathname.slice(1));
      if (file.url !== attachment.url || file.size <= 0 || file.size > MAX_CONTACT_ATTACHMENT_BYTES
        || !CONTACT_ATTACHMENT_TYPES.includes(file.contentType)) throw new Error("Invalid attachment metadata");
    }));
  } catch {
    return NextResponse.json({ error: "We couldn't verify an attached file. Please retry, or remove it and upload it again." }, { status: 400 });
  }

  const payload = {
    name,
    email,
    phone: typeof body.phone === "string" ? body.phone.trim() : undefined,
    subject: typeof body.subject === "string" ? body.subject.trim() : undefined,
    message,
    attachments,
  };

  // Email to apparel@sluggerathletics.com is the primary delivery; Discord is
  // an optional secondary notification. Only confirm success when at least
  // one destination accepted the complete message and attachment links.
  const [emailResult, discordResult] = await Promise.allSettled([
    emailContactSubmission(payload),
    postContactToDiscord(payload),
  ]);

  const emailed = emailResult.status === "fulfilled" && emailResult.value;
  const posted = discordResult.status === "fulfilled" && discordResult.value;
  if (!emailed && !posted) {
    return NextResponse.json({ ok: false, error: "Your message could not be delivered. Your files are still attached here; please try again or email apparel@sluggerathletics.com." }, { status: 502 });
  }

  return NextResponse.json({ ok: true, emailed, notified: posted });
}
