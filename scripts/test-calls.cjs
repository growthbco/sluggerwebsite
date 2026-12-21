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
  const { coleCallers, withColeCaller } = require("../src/lib/cole-caller");
  assert.equal(await coleCallers([sid]),null);
  await pg.exec("create table voice_calls (call_sid text primary key, caller_phone text, line_number text, status text, relay_claimed_at timestamptz)");
  for (const [id,from,status] of [[sid,phone,"completed"],["hidden",null,"transferred"],["miss",phone,"missed"],
    ["other","+442000000000","incomplete"],["self",parent.to,"completed"],["fail",phone,"fallback"]]) {
    await pg.query("insert into voice_calls values ($1,$2,$3,$4,now())", [id,from,parent.to,status]);
  }
  const cole = await coleCallers([sid,"hidden","miss","other","self","fail"]);
  assert.deepEqual([...cole.keys()].sort(),[sid,"hidden","other","self"].sort());
  assert.equal(cole.get("hidden"),null);
  assert.equal(cole.get("self"),null);
  await pg.exec("update voice_calls set status='claimed' where status='completed'");
  assert.equal((await coleCallers([sid])).get(sid),phone);
  const [incoming] = rows;
  const shop = "+15555550881", owner = "+15555550882", forwarded = "+15555550883";
  process.env.TWILIO_FROM = shop;
  process.env.VOICE_AI_OWNER_PHONE = owner;
  process.env.TWILIO_VOICE_FORWARD_TO = forwarded;
  for (const from of [shop,owner,forwarded,"(555) 555-0882"]) {
    const leg = {...parent,from};
    assert.equal(withColeCaller(incoming,leg,cole).phone,phone);
    assert.equal(withColeCaller(incoming,leg,new Map([[sid,owner]])).phone,null);
    assert.equal(withColeCaller(incoming,leg,null).phone,null);
    assert.equal(withColeCaller(incoming,leg,null,phone).phone,phone);
  }
  assert.equal(withColeCaller(incoming,{...parent,from:"+15555550177"},cole).phone,phone);
  assert.equal(withColeCaller(incoming,{...parent,from:"anonymous"},new Map([[sid,null]])).phone,null);
  assert.equal(withColeCaller(incoming,parent,cole).coleFrom,phone);
  assert.equal(withColeCaller({...incoming,phone:null},{...parent,from:""},cole).phone,phone);
  assert.equal(withColeCaller(incoming,{...parent,from:parent.to},cole).coleFrom,phone);
  assert.equal(withColeCaller(incoming,cell,cole),incoming);
  assert.equal(withColeCaller(out,parent,cole),out);
  assert.equal(withColeCaller(incoming,parent,null),incoming);
  assert.ok(matchesSearch("+442000000000",cole.get("other"),""));
  const recording = require("../src/app/api/voice/recording/route").POST;
  const recordingParams = {CallSid:sid,RecordingUrl:"https://example.invalid/audio",RecordingDuration:"22"};
  const network = global.fetch;
  const notices = [];
  process.env.DISCORD_ORDERS_WEBHOOK_URL = "https://example.invalid/fixture";
  global.fetch = async (url,init) => { assert.equal(url,"https://example.invalid/fixture"); notices.push(JSON.parse(init.body).content); return new Response(); };
  assert.equal((await recording(signed("recording",recordingParams,false))).status,403);
  assert.equal(notices.length,0);
  await recording(signed("recording",recordingParams));
  assert.ok(notices[0].includes("Cole · Called from "+phone));
  assert.ok(!notices[0].includes(parent.to));
  await pg.exec("update voice_calls set status='completed' where status='claimed'");
  await recording(signed("recording",{...recordingParams,CallSid:"CA"+"6".repeat(32),From:phone}));
  assert.ok(notices[1].includes("from "+phone) && !notices[1].includes("Cole"));
  global.fetch = network;
  delete process.env.DISCORD_ORDERS_WEBHOOK_URL;
  console.log("PASS Cole caller ID, hidden and international numbers, exact call matching and signed recording alerts");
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
  const recentCalls = async (inboundRows=[parent]) => {
    const previous = global.fetch;
    global.fetch = async url => Response.json({calls: url.includes("To=") ? inboundRows : []});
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
  assert.ok(inboundXml.includes('<Parameter name="OriginalCaller" value="'+phone+'"/>'));
  assert.ok(inboundXml.includes('callerId="'+parent.to+'"'));
  const hiddenXml = await (await inbound(signed("inbound",{...params,From:"anonymous"}))).text();
  assert.match(hiddenXml,/OriginalCaller" value="private"/);
  const returned = await recentCalls([{...parent,from:owner},cell,{...parent,sid:"no-id",from:forwarded}]);
  assert.deepEqual(returned.map(c=>[c.number,c.cole]),[[phone,true]]);
  for(const number of [shop,owner,forwarded]) {
    const denied = await preflight(new Request("https://example.invalid",{method:"POST",body:JSON.stringify({phone:number})}));
    assert.equal(denied.status,403);
    assert.doesNotMatch(await (await outbound(signed("outbound",{To:number}))).text(),/<Dial/);
  }
  console.log("PASS owner and forwarding numbers excluded from display, Recents and callback targets");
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
