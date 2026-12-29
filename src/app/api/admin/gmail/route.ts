import { NextRequest, NextResponse } from "next/server";
import { desc, sql } from "drizzle-orm";
import { z } from "zod";
import { dbEnabled, getDb } from "@/db";
import { designRequests as d, teamOrders as o } from "@/db/schema";
import {
  authorize,
  connected,
  credentials,
  disconnect,
  MailError,
  MAILBOX,
  start,
} from "@/lib/gmail/session";
import { recordGmailReplies, type ReplySignal } from "@/lib/proof-contact";
import { detail, download, inbox, proofReplies, send, threadFor, type LinkMatch } from "@/lib/gmail/messages";
import { polishText } from "@/lib/polish-text";
import { DESIGN_REPLY_LIMIT } from "@/lib/customer-text-review";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const json = (value: unknown, status = 200) => NextResponse.json(value, { status, headers });
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const actions = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("list"),
    query: z.string().trim().max(500),
    page: z.string().max(1000).optional(),
  }),
  z.strictObject({ action: z.literal("open"), id }),
  z.strictObject({
    action: z.literal("download"),
    id,
    path: z
      .string()
      .max(200)
      .regex(/^0(?:\.\d+)*$/),
  }),
  z.strictObject({ action: z.literal("polish"), text: z.string().trim().min(1).max(DESIGN_REPLY_LIMIT) }),
  z.strictObject({ action: z.literal("disconnect") }),
]);
const formSchema = z.strictObject({
  action: z.literal("send"),
  id,
  latest: id,
  to: z.string().min(3).max(254),
  text: z.string().trim().min(1).max(30000),
});

async function matches(email: string): Promise<LinkMatch[] | null> {
  if (!email || email === MAILBOX) return [];
  if (!dbEnabled()) return null;
  const db = getDb();
  const [orders, designs] = await Promise.all([
    db
      .select({ id: o.id, team: o.teamName, reference: o.reference, status: o.status })
      .from(o)
      .where(sql`lower(trim(${o.contactEmail})) = ${email}`)
      .orderBy(desc(o.createdAt))
      .limit(8),
    db
      .select({ id: d.id, team: d.teamName, reference: d.reference, status: d.status })
      .from(d)
      .where(sql`lower(trim(${d.contactEmail})) = ${email}`)
      .orderBy(desc(d.createdAt))
      .limit(8),
  ]);
  return [
    ...orders.map((row) => ({ ...row, kind: "order" as const })),
    ...designs.map((row) => ({ ...row, kind: "design" as const })),
  ];
}

function failure(error: unknown) {
  if (error instanceof MailError) return json({ error: error.message }, error.status);
  if (error instanceof z.ZodError || error instanceof SyntaxError)
    return json({ error: "Check your request and try again." }, 400);
  return json({ error: "Gmail could not confirm this request. Check Sent before retrying a reply." }, 502);
}
export function GET(req: NextRequest) {
  try {
    const { cfg, binding } = authorize(req);
    return json({
      mailbox: MAILBOX,
      configured: !!cfg,
      connected: !!cfg && connected(req, { cfg, binding }),
    });
  } catch (error) {
    return failure(error);
  }
}
export async function POST(req: NextRequest) {
  try {
    const { cfg, binding } = authorize(req);
    if (!cfg) throw new MailError("Google setup is incomplete.", 503);
    const session = { cfg, binding };
    if (Number(req.headers.get("content-length")) > 4400000)
      throw new MailError("Use up to 4 MB of attachments.", 413);
    const type = req.headers.get("content-type")?.split(";")[0];
    if (type === "application/x-www-form-urlencoded" && req.nextUrl.searchParams.get("action") === "connect")
      return start(session, (url) => NextResponse.redirect(url, { status: 303, headers }));
    if (type !== "application/json" && type !== "multipart/form-data")
      throw new MailError("Unsupported request.", 415);
    if (type === "multipart/form-data") {
      const form = await req.formData();
      const files = form.getAll("file").filter((f): f is File => typeof f !== "string");
      if (
        files.length > 8 ||
        files.some((f) => !f.size) ||
        files.reduce((n, f) => n + f.size, 0) > 4 * 1024 * 1024
      )
        throw new MailError("Use up to 8 files with a combined size of 4 MB.", 413);
      form.delete("file");
      const input = formSchema.parse(Object.fromEntries(form));
      const auth = await credentials(req, session);
      const result = await send(auth.access, input.id, { ...input, files });
      const res = json(result);
      auth.update(res);
      return res;
    }
    const input = actions.parse(await req.json());
    if (input.action === "disconnect") {
      const res = json({ connected: false });
      disconnect(res);
      return res;
    }
    const auth = await credentials(req, session);
    let res: NextResponse;
    const replies: ReplySignal[] = [];
    if (input.action === "list") {
      res = json(await inbox(auth.access, input.query, input.page, thread => replies.push(...proofReplies(thread))));
    } else if (input.action === "open") {
      const thread = await threadFor(auth.access, input.id);
      const data = detail(thread);
      replies.push(...proofReplies(thread));
      res = json({ ...data, matches: await matches(data.matchEmail).catch(() => null) });
    } else if (input.action === "download") {
      const file = await download(auth.access, input.id, input.path);
      res = new NextResponse(
        new ReadableStream({
          start(controller) {
            controller.enqueue(file.bytes);
            controller.close();
          },
        }),
        {
          headers: {
            ...headers,
            "Content-Type": "application/octet-stream",
            "Content-Security-Policy": "sandbox",
            "Content-Disposition":
              "attachment; filename*=UTF-8''" + encodeURIComponent(file.name).replaceAll("'", "%27"),
          },
        },
      );
    } else {
      // Only an owner-authored reply is processed. Never include the thread, files, or matched records.
      const suggestion = await polishText(input.text, "gmail").catch(() => null);
      res = suggestion
        ? json({ suggestion })
        : json({ error: "Couldn’t verify a rewrite. Your draft is unchanged." }, 503);
    }
    if (replies.length && dbEnabled()) {
      await recordGmailReplies(replies).catch(() => console.error("Could not record proof reply dates."));
    }
    auth.update(res);
    return res;
  } catch (error) {
    return failure(error);
  }
}
