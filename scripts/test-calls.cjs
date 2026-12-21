// Run with node --require tsx/cjs scripts/test-calls.cjs. No provider or live DB.
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { PGlite } = require("@electric-sql/pglite");
const { drizzle } = require("drizzle-orm/pglite");
const { getTableColumns, getTableName } = require("drizzle-orm");
const schema = require("../src/db/schema");
const { classify, consolidate, matchesSearch, callPhone, callbackState } = require("../src/lib/call-state");

delete process.env.DATABASE_URL;
process.env.TWILIO_AUTH_TOKEN = "offline-fixture";
process.env.TWILIO_ACCOUNT_SID = "test";
process.env.NEXT_PUBLIC_SITE_URL = "https://example.invalid";
global.fetch = () => { throw new Error("Network disabled"); };
const phone = "+15555550123";
const sid = "CA" + "a".repeat(32);
const parent = { sid, direction: "inbound", from: phone, to: "+15555550124", status: "completed", duration: "53", start_time: "2026-12-01T18:30:00Z" };
const browser = { ...parent, sid: "client", parent_call_sid: sid, to: "client:slugger", status: "canceled" };
const cell = { ...browser, sid: "number", to: "+15555550125", status: "no-answer" };
const answered = { ...cell, status: "completed" };
function mock(path, exports) {
  const file = require.resolve(path);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}
function signed(path, params, valid = true) {
  const url = process.env.NEXT_PUBLIC_SITE_URL + "/api/voice/" + path;
  const data = url + Object.keys(params).sort().map(k => k + params[k]).join("");
  const signature = createHmac("sha1", process.env.TWILIO_AUTH_TOKEN).update(data).digest("base64");
  return new Request(url, { method: "POST", headers: { "x-twilio-signature": valid ? signature : "invalid" }, body: new URLSearchParams(params) });
}
async function run(pg) {
  assert.equal(classify(parent, [], true), "Unverified");
  assert.equal(classify(parent, [browser], true), "Unverified");
  assert.equal(classify(parent, [browser, cell], true), "Missed");
  assert.equal(classify(parent, [browser, answered], true), "Answered");
  assert.equal(classify(parent, [browser, {...cell, status:"ringing"}], true), "In progress");
  assert.equal(classify(parent, [browser], true, "completed"), "Answered");
  assert.equal(classify(parent, [], true, "no-answer"), "Missed");
  assert.equal(classify({...parent,status:"busy"}, [], false), "Busy");
  assert.equal(classify({...parent,status:"no-answer"}, [], false), "No answer");
  assert.equal(classify({...parent,status:"failed"}, [], false), "Failed");
  const [out] = consolidate([{...parent,from:"client:slugger"}, cell], [], new Map());
  assert.equal(out.inbound, false);
  assert.equal(out.phone, cell.to);
  assert.equal(out.status, "No answer");
  const rows = consolidate([parent, browser, answered], [{call_sid:"number",sid:"audio",duration:"28"}], new Map());
  assert.equal(rows.length,1);
  assert.equal(rows[0].recordingSec,28);
  assert.equal(rows[0].durationSec,53);
  assert.equal(callPhone("+442000000000"),null);
  assert.equal(callPhone("client:5555550123"),null);
  for (const q of ["5555550123","+15555550123","(555) 555-0123","555.555.0123","1 555 555 0123","0123"]) assert.ok(matchesSearch(q,phone,""));
  assert.ok(matchesSearch("DR-TEST",phone,"dr-test"));
  assert.ok(!matchesSearch("5555550124",phone,""));
  assert.equal(callbackState({followUpStatus:"closed",followUpUpdatedAt:new Date(0)},new Date(1)),"Needs callback");
  assert.equal(callbackState({followUpStatus:"do_not_call"},new Date()),"Do not call");
  console.log("PASS classification, collapse, phone search and callback precedence");

  const db = drizzle(pg);
  for (const table of [schema.smsContacts,schema.smsMessages,schema.teamOrders,schema.orders,schema.designRequests,
    schema.customers,schema.designLabVisitors,schema.orderItems,schema.teamOrderRoster]) {
    const cols = Object.values(getTableColumns(table)).filter(c => c.name !== "call_outcome").map(c => {
      const type = c.enumValues ? "text" : c.getSQLType();
      return '"' + c.name + '" ' + type + (c.name === "id" ? " primary key default gen_random_uuid()" : "");
    });
    await pg.exec("create table " + getTableName(table) + " (" + cols.join(",") + ")");
  }
  await pg.exec("create unique index fixture_phone on sms_contacts(phone)");
  const migration = require("../drizzle/meta/_journal.json").entries.find(m => m.idx === 103);
  assert.equal(migration.tag, "0103_call_results");
  const sql = require("node:fs").readFileSync("drizzle/" + migration.tag + ".sql", "utf8");
  for (const statement of sql.split("--> statement-breakpoint")) await pg.exec(statement);
  db.batch = async statements => Promise.all(statements.map(s => s.execute()));
  let offline = false;
  mock("../src/db",{ dbEnabled: () => true, getDb: () => { if (offline) throw Error("fixture outage"); return db; } });
  let role = "owner";
  const { canAccessApi } = require("../src/lib/admin-auth");
  mock("../src/lib/admin-auth",{ requireApiRole: async area => canAccessApi(role,area) ? {ok:true,session:{name:"Test staff",role}} : {ok:false,status:403} });
  const inbound = require("../src/app/api/voice/inbound/route").POST;
  const dialResult = require("../src/app/api/voice/dial-result/route").POST;
  const outbound = require("../src/app/api/voice/outbound/route").POST;
  const preflight = require("../src/app/api/admin/voice/check/route").POST;
  const save = require("../src/app/api/admin/follow-ups/route").POST;
  const { getContactFollowUps } = require("../src/lib/contact-follow-ups");
  const { callContext } = require("../src/lib/call-context");
  mock("../src/lib/sms-crm", { namesByPhone: async () => new Map() });
  const recents = require("../src/app/api/admin/voice/recents/route").GET;
  const recentCalls = async () => {
    const previous = global.fetch;
    global.fetch = async url => Response.json({calls: url.includes("To=") ? [parent] : []});
    try { return (await (await recents()).json()).calls; }
    finally { global.fetch = previous; }
  };
  const log = async (outcome, extra = {}) => save(new Request("https://example.invalid", {method:"POST",
    body: JSON.stringify({phone,outcome,note:"Internal fixture",...extra})}));
  const check = () => preflight(new Request("https://example.invalid",{method:"POST",body:JSON.stringify({phone})}));
  const params = {CallSid:sid,From:phone,To:parent.to,DialCallStatus:"no-answer"};
  const inboundXml = await (await inbound(signed("inbound",params))).text();
  assert.match(inboundXml,/dial-result/);
  assert.match(inboundXml,/record-from-answer-dual/);
  assert.match(inboundXml,/recordingStatusCallback/);
  assert.equal((await dialResult(signed("dial-result",params,false))).status,403);
  assert.equal((await getContactFollowUps()).length,0);
  for (let i=0;i<2;i++) assert.equal((await dialResult(signed("dial-result",params))).status,200);
  assert.equal((await db.select().from(schema.callDialResults)).length,1);
  await dialResult(signed("dial-result",{...params,CallSid:"CA"+"c".repeat(32),From:cell.to,DialCallStatus:"completed"}));
  const queue = async () => (await getContactFollowUps()).find(c => c.phone === phone);
  assert.equal((await getContactFollowUps()).length,1);
  assert.equal((await queue()).category,"due");
  assert.equal((await callContext(rows))[phone].state,"Needs callback");
  console.log("PASS migration, signed provider results, replay protection and queue without orders");
  const dial = async () => (await outbound(signed("outbound",{To:phone}))).text();
  assert.equal((await check()).status,200);
  assert.equal((await recentCalls()).length,1);
  role = "follow_up";
  assert.equal((await log("callback",{phone:cell.to})).status,403);
  role = "owner";
  const xml = await dial();
  assert.match(xml,/<Dial /);
  assert.doesNotMatch(xml,/record/i);
  assert.equal((await outbound(signed("outbound",{To:phone},false))).status,403);
  assert.equal((await log("note",{name:"Sample"})).status,200);
  assert.equal((await queue()).notes[0].staff,"Test staff");
  assert.equal((await queue()).category,"due");
  assert.equal((await log("voicemail")).status,400);
  const nextFollowUpAt = new Date(Date.now()+86400000).toISOString();
  assert.equal((await log("voicemail",{nextFollowUpAt})).status,200);
  assert.equal((await queue()).category,"scheduled");
  assert.equal((await callContext(rows))[phone].state,"Attempted");
  assert.equal((await getContactFollowUps(new Date(Date.now()+172800000)))[0].category,"due");
  assert.equal((await log("spoke_follow_up",{nextFollowUpAt})).status,200);
  assert.equal((await callContext(rows))[phone].state,"Contacted");
  assert.equal((await log("needs_gary")).status,200);
  assert.equal((await queue()).category,"needs_gary");
  assert.equal((await log("completed")).status,200);
  assert.equal((await queue()).category,"closed");
  assert.equal((await callContext(rows))[phone].state,"Resolved");
  await dialResult(signed("dial-result",params));
  assert.equal((await queue()).category,"closed");
  await dialResult(signed("dial-result",{...params,CallSid:"CA"+"e".repeat(32)}));
  assert.equal((await queue()).category,"due");
  assert.equal((await getContactFollowUps()).length,1);
  assert.equal((await log("callback")).status,200);
  assert.equal((await queue()).category,"due");
  assert.equal((await queue()).name,"Sample");
  assert.equal((await callContext(rows))[phone].thread,false);
  assert.ok((await db.select().from(schema.smsMessages)).every(m => m.direction === "note"));
  console.log("PASS shared notes, schedules, overdue, escalation, resolution and manual reopening");
  assert.equal((await log("do_not_call")).status,200);
  await dialResult(signed("dial-result",{...params,CallSid:"CA"+"d".repeat(32)}));
  assert.equal((await recentCalls()).length,0);
  assert.equal((await check()).status,403);
  assert.doesNotMatch(await dial(),/<Dial/);
  assert.equal((await log("callback")).status,409);
  assert.equal((await callContext(rows))[phone].blocked,true);
  assert.ok(!(await queue()) || (await queue()).category === "closed");
  role = "follow_up";
  assert.equal((await log("reopen")).status,403);
  role = "designer";
  assert.equal((await check()).status,403);
  assert.equal((await log("callback")).status,403);
  role = "owner";
  offline = true;
  assert.equal((await check()).status,403);
  assert.doesNotMatch(await dial(),/<Dial/);
  console.log("PASS dialer preflight, server enforcement, auth, fail-closed behavior and outbound recording off");
}
const pg = new PGlite();
run(pg).catch(e => { console.error(e); process.exitCode=1; }).finally(() => pg.close());
