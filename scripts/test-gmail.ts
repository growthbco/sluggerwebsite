import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { makeSessionValue, type AdminRole } from "../src/lib/admin-auth";
import { GET, POST } from "../src/app/api/admin/gmail/route";
import { GET as callback } from "../src/app/api/admin/gmail/callback/route";
import { DELETE as logout } from "../src/app/api/admin/login/route";
import { compose, detail, summary, singleAddress, type GmailMessage } from "../src/lib/gmail/messages";
import { MAILBOX } from "../src/lib/gmail/session";

const origin = "http://localhost:3068";
const root = origin + "/api/admin/gmail";
const to = "casey@example.com";
const message: GmailMessage = {
  id: "aa1",
  threadId: "aa",
  internalDate: "1750000000000",
  labelIds: ["INBOX", "UNREAD"],
  snippet: "Artwork &amp; sizes",
  payload: {
    headers: [
      { name: "From", value: '"Lee, Casey" <' + to + ">" },
      { name: "To", value: MAILBOX },
      { name: "Message-ID", value: "<one@mail.example>" },
      { name: "Subject", value: "Artwork – jerseys" },
    ],
    parts: [
      {
        mimeType: "text/html",
        body: {
          data: Buffer.from(
            '<script>alert("no")</script><img src="https://example.org/tracker"><b>Hi &amp; thanks!</b>',
          ).toString("base64url"),
        },
      },
      { mimeType: "image/png", filename: "jersey.png", body: { size: 4, attachmentId: "art" } },
    ],
  },
};
const thread = { id: "aa", messages: [message] };
const reply = {
  to,
  text: "Hi Casey, thanks!",
  latest: message.id,
  files: [new File(["demo"], "sample.png", { type: "image/png" })],
};
const sent = {
  ...message,
  id: "aa2",
  internalDate: "1750000000001",
  labelIds: ["SENT"],
  payload: {
    headers: [
      { name: "From", value: MAILBOX },
      { name: "To", value: to },
    ],
  },
};
test("thread display, needs reply and sender parsing", () => {
  const opened = detail(thread);
  assert.equal(opened.matchEmail, to);
  assert.equal(opened.messages[0].text, "Hi & thanks!");
  assert.equal(opened.messages[0].files[0].name, "jersey.png");
  assert.equal(opened.preview, "Artwork & sizes");
  assert.equal(opened.needsReply, true);
  assert.equal(summary({ id: "aa", messages: [sent, message] })?.needsReply, false);
  assert.equal(summary({ id: "aa", messages: [message, { ...sent, labelIds: ["DRAFT"] }] })?.latest, "aa1");
  assert.equal(summary({ id: "aa", messages: [{ ...message, labelIds: ["TRASH"] }] }), null);
  for (const value of [
    "abc@example.com, b@example.com",
    "A <a@example.com>, B <b@example.com>",
    "x@z.tld\r\nBcc: other@x.tld",
  ])
    assert.equal(singleAddress(value), "");
  const auto = {
    ...message,
    payload: { headers: [...message.payload!.headers!, { name: "Auto-Submitted", value: "auto-generated" }] },
  };
  assert.equal(summary({ id: "aa", messages: [auto] })?.needsReply, false);
});
test("MIME stays in thread with a single verified recipient and attached file", async () => {
  const data = await compose(thread, reply);
  assert.equal(data.threadId, "aa");
  const raw = Buffer.from(data.raw, "base64url").toString();
  assert.ok(raw.includes("To: " + to + "\r\n"));
  assert.ok(raw.includes("In-Reply-To: <one@mail.example>"));
  assert.ok(raw.includes("References: <one@mail.example>"));
  assert.ok(raw.includes(Buffer.from("Re: Artwork – jerseys").toString("base64")));
  assert.ok(raw.includes("sample.png") && raw.includes("ZGVtbw=="));
  await assert.rejects(compose(thread, { ...reply, to: "elsewhere@example.com" }), /recipient changed/);
  await assert.rejects(compose({ id: "aa", messages: [message, sent] }, reply), /recipient changed/);
});
test("owner session, OAuth, mailbox lock, attachments, and send checks use mocked Google only", async (t) => {
  process.env.ADMIN_PASSWORD = randomBytes(32).toString("hex");
  process.env.GMAIL_ORIGIN = origin;
  process.env.GMAIL_CLIENT_ID = "local-test";
  process.env.GMAIL_CLIENT_SECRET = "fictional";
  process.env.GMAIL_SESSION_KEY = randomBytes(32).toString("base64");
  delete process.env.DATABASE_URL;
  const cookie = (role: AdminRole) => "sa_admin=" + makeSessionValue(role, role);
  const owner = cookie("owner");
  const status = (cookies: string) => GET(new NextRequest(root, { headers: { cookie: cookies } }));
  const post = (cookies: string, payload: object, source = origin) =>
    POST(
      new NextRequest(root, {
        method: "POST",
        headers: {
          cookie: cookies,
          origin: source,
          ...(payload instanceof FormData ? {} : { "Content-Type": "application/json" }),
        },
        body: payload instanceof FormData ? payload : JSON.stringify(payload),
      }),
    );
  const form = () => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ action: "send", id: "aa", latest: "aa1", to, text: "Hello" }))
      f.set(k, v);
    return f;
  };
  let account = "wrong@example.com",
    requests = 0,
    sends = 0,
    refreshes = 0,
    allowSend = false;
  let current = thread;
  const real = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = real;
  });
  globalThis.fetch = async (input, init) => {
    requests++;
    const url = new URL(String(input));
    if (url.href === "https://oauth2.googleapis.com/token") {
      const fields = init?.body as URLSearchParams;
      if (fields.get("grant_type") === "refresh_token") {
        assert.equal(fields.get("refresh_token"), "refresh-test");
        refreshes++;
        return Response.json({ access_token: "access-test", expires_in: 3600 });
      }
      assert.ok(fields.get("code_verifier"));
      return Response.json({
        access_token: "access-test",
        refresh_token: "refresh-test",
        expires_in: 30,
        scope:
          "https://www.googleapis.com/auth/gmail.readonly" +
          (allowSend ? " https://www.googleapis.com/auth/gmail.send" : ""),
      });
    }
    assert.equal(url.origin, "https://gmail.googleapis.com");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer access-test");
    if (url.pathname.endsWith("/profile")) return Response.json({ emailAddress: account });
    if (url.pathname.endsWith("/threads")) {
      assert.equal(url.searchParams.get("q"), "cardinals");
      return Response.json({ threads: [{ id: "aa" }] });
    }
    if (url.pathname.endsWith("/threads/aa")) return Response.json(current);
    if (url.pathname.endsWith("/messages/aa1")) return Response.json(message);
    if (url.pathname.endsWith("/attachments/art")) return Response.json({ data: "ZGVtbw" });
    if (url.pathname.endsWith("/messages/send")) {
      sends++;
      return Response.json({ id: "aa2", threadId: "aa" });
    }
    throw new Error("Unexpected request");
  };
  assert.equal(status("").status, 401);
  for (const role of ["designer", "staff", "follow_up"] as const) {
    assert.equal(status(cookie(role)).status, 403);
    assert.equal((await post(cookie(role), form())).status, 403);
  }
  assert.equal((await post(owner, form(), "https://other.example")).status, 403);
  assert.equal((await post(owner, { action: "list", query: "team" })).status, 401);
  const connect = await POST(
    new NextRequest(root + "?action=connect", {
      method: "POST",
      headers: { cookie: owner, origin, "Content-Type": "application/x-www-form-urlencoded" },
      body: "",
    }),
  );
  assert.equal(connect.status, 303);
  const url = new URL(connect.headers.get("location")!);
  assert.equal(url.searchParams.get("redirect_uri"), root + "/callback");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  const flow = connect.cookies.get("sa_gmail_flow")!;
  const cb = (state: string) =>
    callback(
      new NextRequest(root + "/callback?code=demo&state=" + state, {
        headers: { cookie: owner + "; sa_gmail_flow=" + flow.value },
      }),
    );
  assert.match((await cb("bad")).headers.get("location")!, /gmailError/);
  assert.equal(requests, 0);
  const state = url.searchParams.get("state")!;
  const missingScope = await cb(state);
  assert.match(missingScope.headers.get("location")!, /gmailError/);
  assert.equal(missingScope.cookies.get("sa_gmail"), undefined);
  allowSend = true;
  const wrong = await cb(state);
  assert.match(wrong.headers.get("location")!, /gmailError=account/);
  assert.equal(wrong.cookies.get("sa_gmail"), undefined);
  account = MAILBOX;
  const done = await cb(state);
  const grant = done.cookies.get("sa_gmail")!;
  assert.ok(grant.httpOnly && !grant.value.includes("refresh-test"));
  let cookies = owner + "; sa_gmail=" + grant.value;
  assert.equal((await status(cookies).json()).connected, true);
  assert.equal((await status(owner + "; sa_gmail=x" + grant.value).json()).connected, false);
  assert.equal(
    (await status("sa_admin=" + makeSessionValue("owner", "new owner") + "; sa_gmail=" + grant.value).json())
      .connected,
    false,
  );
  const refreshed = await post(cookies, { action: "list", query: "cardinals" });
  assert.equal(refreshes, 1);
  cookies = owner + "; sa_gmail=" + refreshed.cookies.get("sa_gmail")!.value;
  const result = await refreshed.json();
  assert.equal(result.rows[0].needsReply, true);
  const view = await post(cookies, { action: "open", id: "aa" });
  assert.match(view.headers.get("cache-control")!, /no-store/);
  assert.equal((await view.json()).target, to);
  const file = await post(cookies, { action: "download", id: "aa1", path: "0.1" });
  assert.equal(await file.text(), "demo");
  assert.equal(file.headers.get("content-type"), "application/octet-stream");
  const altered = form();
  altered.set("to", "elsewhere@example.com");
  assert.equal((await post(cookies, altered)).status, 409);
  current = { ...thread, messages: [message, sent] };
  assert.equal((await post(cookies, form())).status, 409);
  assert.equal(sends, 0);
  current = thread;
  assert.equal((await post(cookies, form())).status, 200);
  assert.equal(sends, 1);
  const off = await post(cookies, { action: "disconnect" });
  assert.equal(off.cookies.get("sa_gmail")?.value, "");
  assert.equal(refreshes, 1);
  const end = await logout();
  for (const key of ["sa_admin", "sa_gmail", "sa_gmail_flow"]) assert.equal(end.cookies.get(key)?.value, "");
});
