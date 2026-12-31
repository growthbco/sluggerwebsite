import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./load-module";

type Checks = typeof import("../src/lib/design-cleanup-checks");
const old = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const row = {
  id: "design", orderId: "order", email: "coach@example.invalid", reference: "DR-TEST01", orderRef: "TO-TEST02",
  thread: "123456789012345678", shipped: old(95), delivered: old(90), version: old(95), orderVersion: old(89),
};
const read = (feed = {}) => loadModule<Checks>("src/lib/design-cleanup-checks.ts", {
  "./discord-feed": { readDiscordFeed: async () => feed },
  "./design-cleanup": { archiveIfStillQuiet: () => { throw new Error("unexpected write"); } },
});

test("a design is only archived after both outside checks and a final local recheck", async () => {
  const {checkCompleted} = read();
  const events: string[] = [];
  const result = await checkCompleted(["held","offline","open","changed","clear"].map(id=>({...row,id})), "test", {
    mail: async c => { events.push("email-"+c.id); if (c.id==="offline") throw Error(); return c.id!=="held"; },
    discord: async c => { events.push("discord-"+c.id); return c.id!=="open"; },
    save: async c => { events.push("check-"+c.id); return c.id==="clear"; },
  });
  assert.deepEqual(result,{archived:1,unavailable:1});
  assert.deepEqual(events,["email-held","email-offline","email-open","discord-open","email-changed",
    "discord-changed","check-changed","email-clear","discord-clear","check-clear"]);
});

test("only a verified empty Gmail result clears a delivered request", async t => {
  const {quietMailbox}=read();
  let body: unknown;
  let query = "";
  t.mock.method(globalThis,"fetch",async (url:URL,init:RequestInit)=>{
    assert.equal(url.pathname,"/gmail/v1/users/me/messages");
    assert.equal(init.method??"GET","GET");
    query=url.searchParams.get("q")!;
    return Response.json(body);
  });
  for (body of [{},{resultSizeEstimate:1},{messages:[{id:"reply"}],resultSizeEstimate:0},
    {nextPageToken:"more",resultSizeEstimate:0}]) assert.equal(await quietMailbox(row,"test"),false);
  body={resultSizeEstimate:0};
  assert.equal(await quietMailbox(row,"test"),true);
  for (const term of ["from:"+row.email,"to:"+row.email,row.reference,row.orderRef,"after:","in:anywhere"])
    assert.ok(query.includes(term));
  assert.equal(await quietMailbox({...row,email:"unknown"},"test"),false);
});

test("automatic archiving cannot close a live, stale-looking or unreadable Discord conversation",async()=>{
  const msg={at:old(98),bot:false};
  const feed={threadId:row.thread,archived:true,messages:[msg]};
  for (const change of [{archived:false},{threadId:"different"},{notice:"hidden"},{messages:[]},
    {messages:[{...msg,at:old(80)}]}, {messages:[{...msg,at:old(14),bot:true}]},
    {messages:[{...msg,edited:true}]}, {messages:[{...msg,bot:true,edited:true,editedAt:old(1)}]}, {messages:[{...msg,at:old(89),bot:true}],before:"older"}]) {
    assert.equal(await read({...feed,...change}).quietDiscord(row),false);
  }
  assert.equal(await read(feed).quietDiscord(row),true);
  assert.equal(await read({...feed,messages:[{...msg,bot:true,edited:true,editedAt:old(82)}]}).quietDiscord(row),true);
});

test("design cleanup needs a verified owner session, live environment and Gmail connection", async t => {
  const environment = process.env.VERCEL_ENV;
  t.after(() => {
    if (environment == null) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = environment;
  });
  let owner = false;
  let connected = false;
  let writes = 0;
  const checked: string[] = [];
  class MailError extends Error { status = 403; }
  const { POST } = loadModule<typeof import("../src/app/api/admin/gmail/design-cleanup/route")>(
    "src/app/api/admin/gmail/design-cleanup/route.ts", {
      "@/lib/gmail/session": {
        authorize: () => {
          if (!owner) throw new MailError();
          return { cfg: {}, binding: "owner" };
        },
        connected: () => connected,
        credentials: async () => ({ access: "test", update() {} }), MailError,
      },
      "@/lib/design-cleanup": { archiveCandidates: async () => [row] },
      "@/lib/design-cleanup-checks": {
        checkCompleted: async (batch: typeof row[]) => {
          writes++;
          checked.push(...batch.map(c=>c.id));
          return { archived: batch.length, unavailable: 0 };
        },
      },
    });
  const req = { json: async () => ({id:"client-supplied-id"}) } as unknown as Parameters<typeof POST>[0];
  process.env.VERCEL_ENV = "preview";
  assert.equal((await (await POST(req)).json()).paused,true);
  process.env.VERCEL_ENV = "production";
  assert.equal((await POST(req)).status,403);
  owner = true;
  assert.equal((await (await POST(req)).json()).connect,true);
  assert.equal(writes,0);
  connected = true;
  assert.equal((await (await POST(req)).json()).archived,1);
  assert.deepEqual(checked,["design"]);
});
