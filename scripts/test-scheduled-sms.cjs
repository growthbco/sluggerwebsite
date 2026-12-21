// node --require tsx/cjs scripts/test-scheduled-sms.cjs
// In-memory Postgres, fake auth, Blob metadata and Twilio transport. No network.
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { PGlite } = require("@electric-sql/pglite");
const { drizzle } = require("drizzle-orm/pglite");
const { shopDate, shopMinute } = require("../src/lib/sms-time");

delete process.env.DATABASE_URL;
Object.assign(process.env, {
  VERCEL_ENV: "production", CRON_SECRET: "fixture", SCHEDULED_SMS_ENABLED: "true",
  TWILIO_ACCOUNT_SID: "fixture", TWILIO_AUTH_TOKEN: "fixture", TWILIO_MESSAGING_SERVICE_SID: "fixture",
});
const calls = [];
let missing = false, fail = false, size = 100;
let session = { role: "staff", name: "Test" };
function stub(path, exports) {
  const file = require.resolve(path);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}
global.fetch = async (url, init) => {
  assert.equal(url, "https://api.twilio.com/2010-04-01/Accounts/fixture/Messages.json");
  calls.push(init.body);
  return Response.json(fail ? {} : { sid: "SM" + calls.length });
};
stub("@vercel/blob", {
  head: async url => {
    if (missing) throw Error("Missing");
    return { url, pathname: new URL(url).pathname.slice(1), contentType: "image/png", size };
  },
});
stub("../src/lib/admin-auth", {
  requireApiRole: async area => {
    assert.equal(area, "conversations");
    return session ? {ok:true, session} : {ok:false, status:401};
  },
});

const phone = "+12025550101";
const mediaUrls = ["one", "two"].map(file => "https://example.public.blob.vercel-storage.com/sms-media/" + file + ".png");
const future = shopMinute(new Date(Date.now() + 7 * 86400000)).slice(0,10) + "T09:00";
const create = (options = {}) => ({ id: crypto.randomUUID(), channel:"sms", phone, name:"Test Customer", body:"Test only", mediaUrls, sendAt:future, ...options });
const request = (body, method = "POST") => new Request("https://example.invalid/", {
  method, headers: {"Content-Type":"application/json"}, body:JSON.stringify(body),
});

async function run(pg) {
  await pg.exec(`
    CREATE TABLE sms_contacts (phone text PRIMARY KEY, name text NOT NULL, do_not_call_at timestamptz, follow_up_status text);
    CREATE TABLE sms_messages (phone text, direction text, channel text, body text, media_count integer, media_urls jsonb, staff text, twilio_sid text);
  `);
  await pg.exec(readFileSync("drizzle/0104_scheduled_sms.sql","utf8"));
  const db = drizzle(pg);
  stub("../src/db", { getDb: () => db, dbEnabled: () => true });
  const api = require("../src/app/api/admin/sms/scheduled/route");
  const cron = require("../src/app/api/cron/scheduled-sms/route");
  const immediate = require("../src/app/api/admin/sms/route");
  const tick = async (token = "fixture") => cron.GET(new Request("https://example.invalid/", { headers:{authorization:"Bearer " + token} }));
  const post = async (payload, status = 202) => {
    const res = await api.POST(request(payload));
    const data = await res.json();
    assert.equal(res.status,status,JSON.stringify(data));
    return data.scheduled;
  };
  const list = async () => (await (await api.GET()).json()).messages;
  const cancel = async (id, action="cancel") => (await api.DELETE(request({ id, action }, "DELETE"))).status;
  const due = async id => pg.query("UPDATE scheduled_sms SET send_at=now()-interval '1 minute' WHERE id=$1",[id]);
  const history = async () => (await pg.query("SELECT * FROM sms_messages")).rows;
  assert.equal(shopDate("2027-03-14T02:30"), null);
  assert.equal(shopDate("2027-11-07T01:30"), null);
  assert.equal(shopDate("2027-02-30T12:00"), null);
  assert.equal(shopDate("2027-01-10T09:00").toISOString(), "2027-01-10T14:00:00.000Z");
  assert.equal(shopDate("2027-07-10T09:00").toISOString(), "2027-07-10T13:00:00.000Z");
  const staff = session;
  session = null;
  await post(create(), 401);
  assert.equal((await api.GET()).status,401);
  assert.equal(await cancel(crypto.randomUUID()),401);
  session = staff;
  process.env.SCHEDULED_SMS_ENABLED = "false";
  await post(create(),503);
  process.env.SCHEDULED_SMS_ENABLED = "true";
  assert.equal((await immediate.POST(request(create()))).status,400);
  for (const bad of [{phone:"123"}, {sendAt:"2020-01-01T12:00"}, {sendAt:""}, {body:"x".repeat(1501)},
    {body:" ",mediaUrls:[]}, {mediaUrls:Array(11).fill(mediaUrls[0])}, {channel:"whatsapp"}, {note:true},
    {mediaUrls:["https://example.invalid/a.public.blob.vercel-storage.com/sms-media/image.jpg"]},
    {mediaUrls:[mediaUrls[0].replace("sms-media","design-media")]}, {mediaUrls:["javascript:alert(1)"]}]) {
    await post(create(bad),400);
  }
  size = 3 * 1024 * 1024;
  await post(create(),400);
  size = 100;
  assert.deepEqual(await list(),[]);
  console.log("PASS Eastern time, DST, access, disabled mode, content and attachment validation");

  const draft = create();
  const queued = await post(draft);
  assert.equal(queued.sendAt,shopDate(future).toISOString());
  await post(draft);
  await post({...draft,body:"edited"},409);
  assert.equal((await list()).length,1);
  assert.equal((await pg.query("SELECT name FROM sms_contacts")).rows[0].name,"Test Customer");
  await tick();
  assert.deepEqual(await history(),[]);
  assert.equal(calls.length,0);
  session = {role:"designer",name:"Bonans"};
  assert.deepEqual(await list(),[]);
  assert.equal(await cancel(draft.id),409);
  await post(create(),409);
  const reviewed = await post(create({wordingReviewed:true}));
  await due(reviewed.id);
  assert.equal(await cancel(reviewed.id),200);
  session = staff;
  await due(draft.id);
  assert.equal((await tick("wrong")).status,401);
  assert.equal(cron.HEAD().status,405);
  process.env.VERCEL_ENV = "preview";
  assert.deepEqual(await list(),[]);
  assert.equal(await cancel(draft.id),503);
  await post(create(),503);
  await tick();
  assert.equal(calls.length,0);
  process.env.VERCEL_ENV = "production";
  await Promise.all([tick(), tick()]);
  await tick();
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].getAll("MediaUrl"),mediaUrls);
  assert.equal(calls[0].get("To"),phone);
  assert.equal(calls[0].get("Body"),draft.body);
  assert.equal(calls[0].get("MessagingServiceSid"),"fixture");
  assert.deepEqual(await history(),[{phone, direction:"out", channel:"sms", body:draft.body, media_count:2, media_urls:mediaUrls, staff:"Test", twilio_sid:"SM1"}]);
  assert.equal(await cancel(draft.id),409);
  assert.deepEqual(await list(),[]);
  console.log("PASS duplicate requests, review, cancellation, cron authentication, concurrency, Twilio payload and sent history");

  for (const options of [{body:""},{mediaUrls:[]}]) {
    const job = await post(create(options));
    await due(job.id);
    await tick();
  }
  assert.equal(calls.length,3);
  assert.equal(calls[1].get("Body"),"");
  assert.deepEqual(calls[2].getAll("MediaUrl"),[]);
  const lost = await post(create());
  await due(lost.id);
  missing = true;
  await tick();
  missing = false;
  const blocked = await post(create());
  await due(blocked.id);
  await pg.exec("UPDATE sms_contacts SET do_not_call_at=now()");
  await post(create(),409);
  await tick();
  await pg.exec("UPDATE sms_contacts SET do_not_call_at=null");
  const late = await post(create());
  await pg.query("UPDATE scheduled_sms SET send_at=now()-interval '16 minutes' WHERE id=$1",[late.id]);
  await tick();
  assert.equal(calls.length,3);
  const uncertain = await post(create());
  await due(uncertain.id);
  fail = true;
  await tick();
  await tick();
  assert.equal(calls.length,4);
  assert.equal((await history()).length,3);
  const remaining = await list();
  assert.equal(remaining.filter(r => r.status==="failed").length,3);
  assert.equal(remaining.find(r => r.id===uncertain.id).status,"unknown");
  assert.equal(await cancel(uncertain.id,"dismiss"),200);
  assert.equal((await list()).length,3);
  console.log("PASS image-only, text-only, blocked number, missing images, expiry, ambiguous provider response and no replay");
}
const pg = new PGlite();
run(pg).finally(() => pg.close()).catch(err => { console.error(err); process.exitCode = 1; });
