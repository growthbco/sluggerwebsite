// Offline integration test. node --require tsx/cjs scripts/test-designer-schedule.cjs
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { PGlite } = require("@electric-sql/pglite");
const { drizzle } = require("drizzle-orm/pglite");
const { eq } = require("drizzle-orm");
const { generateMigration, generateDrizzleJson } = require("drizzle-kit/api");
const schema = require("../src/db/schema");
const { automaticPriority } = require("../src/lib/designer-schedule");

function mock(name, exports) {
  const file = require.resolve(name);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

async function run(pg) {
  global.fetch = () => { throw Error("No external requests allowed"); };
  const db = drizzle(pg);
  for (const migration of await generateMigration(generateDrizzleJson({}),generateDrizzleJson(schema))) await pg.exec(migration);
  for (const file of ["2026-09-11-discord-project-summaries","2026-12-24-designer-schedules"]) {
    const sql = fs.readFileSync("scripts/migrations/" + file + ".sql","utf8");
    await pg.exec(sql);
    await pg.exec(sql);
  }
  const thread = "123456789012345678";
  const base = { contactEmail: "private@example.invalid", contactName: "Private Coach", teamName: "Test Team" };
  const [design] = await db.insert(schema.designRequests).values({
    ...base, statusToken: "private-token", reference: "DR-01", discordThreadId: thread, rush: true,
  }).returning();
  const [order] = await db.insert(schema.teamOrders).values({
    ...base, reference: "TO-01", designRequestId: design.id, manageToken: "secret", status: "collecting", rushShipping: true,
  }).returning();
  const [other] = await db.insert(schema.teamOrders).values({
    ...base, reference: "TO-02", manageToken: "secret-2", createdAt: new Date(Date.now() + 86400000),
  }).returning();
  let role = "staff";
  const auth = require("../src/lib/admin-auth");
  mock("../src/lib/admin-auth", { requireApiRole: async area => auth.canAccessApi(role, area)
    ? { ok:true, session:{role, name:"Test Staff"} } : {ok:false,status:403} });
  mock("../src/db", { getDb:()=>db, dbEnabled:()=>true });
  let deliver = true;
  const alerts = [], pins = new Map(), levels = [];
  mock("../src/lib/discord-bot", {
    discordBotEnabled:()=>true,
    upsertDiscordCurrentSummary:async input=>{
      if (!input.messageId) await input.beforeCreate();
      pins.set(input.projectKey, JSON.stringify(input.body.embeds));
      return {ok:true,pinned:true,messageId:input.messageId || String(100000000000000000n + BigInt(pins.size))};
    },
    setThreadStageTag:async (_thread, _stage, options) => { levels.push(options.serviceLevel);return true; },
    sendDesignerScheduleAlert:async (id,content,eventId)=>{ alerts.push({id,content,eventId});return deliver; },
  });
  const {GET,POST} = require("../src/app/api/admin/designer-schedule/route");
  const {getDesignerSchedule,loadDesignerSchedules} = require("../src/lib/designer-schedule-store");
  const {refreshDiscordThreadSummaries} = require("../src/lib/discord-project-summary");
  const to = {teamOrderId:order.id}, dr = {designRequestId:design.id};
  const get = target => GET(new Request("https://test.invalid/?" + new URLSearchParams(target)));
  const post = body => POST(new Request("https://test.invalid/", {method:"POST",body:JSON.stringify(body)}));
  const first = (await (await get(to)).json()).schedule;
  assert.equal(first.linked,true);
  assert.equal(first.priority,"pending");
  assert.equal(first.version,(await getDesignerSchedule(dr)).version);
  assert.equal(automaticPriority({order:{turnaroundTier:"priority",priorityFeeCents:35000}}),"priority");
  assert.equal(automaticPriority({order:{turnaroundTier:"priority",priorityFeeCents:0}}),"pending");
  assert.equal(automaticPriority({order:{turnaroundTier:"rush",invoicePaidAt:new Date()}}),"rush");
  assert.equal(automaticPriority({design:{rush:true}}),"pending");
  assert.equal(automaticPriority({order:{turnaroundTier:"standard",manualEntryAt:new Date()},design:{rush:true}}),"standard");
  assert.equal(automaticPriority({order:{turnaroundTier:"rush",manualEntryAt:new Date()}}),"pending");
  assert.equal(automaticPriority({order:{turnaroundTier:"standard",depositPaidAt:new Date()},design:{rush:true}}),"standard");
  const edit = { ...dr, version:first.version, priority:"rush", mockupDue:"2027-01-02", printFilesDue:"2027-01-04" };
  role="designer";
  assert.equal((await post(edit)).status,403);
  assert.equal((await get(to)).status,404);
  assert.equal((await get(dr)).status,200);
  role="follow_up";
  assert.equal((await get(dr)).status,403);
  role="owner";
  for (const invalid of [{...to}, {priority:"fast"}, {mockupDue:"2027-02-29"}, {printFilesDue:"2027-01-01"}, {rushShipping:true}]) {
    assert.equal((await post({...edit,...invalid})).status,400);
  }
  assert.equal((await refreshDiscordThreadSummaries(thread)).ok,true);
  assert.equal(alerts.length,0);
  assert.equal(levels.at(-1),"pending");
  const saved = await (await post(edit)).json();
  assert.equal(saved.synced,true,JSON.stringify(saved));
  assert.equal(pins.size,2);
  for (const pin of pins.values()) {
    assert.match(pin,/🟠 RUSH/);
    assert.match(pin,/Mockup due: Jan 2, 2027/);
    assert.match(pin,/Print files due: Jan 4, 2027/);
    assert.doesNotMatch(pin,/example.invalid|secret|private-token/);
  }
  assert.equal(levels.at(-1),"rush");
  assert.equal(alerts.length,1);
  assert.equal(alerts[0].id,thread);
  assert.doesNotMatch(alerts[0].content,/Private Coach|@here|@everyone|private-token|secret/);
  assert.equal((await getDesignerSchedule(to)).priority,"rush");
  assert.equal((await post(edit)).status,409);
  assert.equal((await (await post({...edit,version:saved.schedule.version})).json()).synced,true);
  assert.equal(alerts.length,1);
  const next = { ...to, version:saved.schedule.version, priority:"rush", mockupDue:edit.mockupDue, printFilesDue:"2027-01-05" };
  deliver = false;
  const failed = await (await post(next)).json();
  assert.equal(failed.synced,false);
  assert.equal((await getDesignerSchedule(dr)).printFilesDue,"2027-01-05");
  deliver = true;
  const retry = await (await post({...next,version:failed.schedule.version})).json();
  assert.equal(retry.synced,true);
  assert.equal(alerts.length,3);
  assert.equal(alerts[1].eventId,alerts[2].eventId);
  const clear = await (await post({...to,version:retry.schedule.version,priority:null,mockupDue:null,printFilesDue:null})).json();
  assert.equal(clear.schedule.priority,"pending");
  assert.equal(clear.synced,true);
  assert.match(alerts.at(-1).content,/Print files due: Unassigned/);
  assert.deepEqual((await db.select().from(schema.teamOrders).where(eq(schema.teamOrders.id,order.id)))[0],order);
  assert.deepEqual((await db.select().from(schema.designRequests))[0],design);
  await db.update(schema.designRequests).set({rushApprovedAt:new Date()});
  await refreshDiscordThreadSummaries(thread);
  assert.equal(levels.at(-1),"rush");
  assert.equal(alerts.length,5);
  const detached = await getDesignerSchedule({teamOrderId:other.id});
  const standalone = await (await post({...to, teamOrderId:other.id,version:detached.version,priority:"priority",mockupDue:null,printFilesDue:"2027-01-10"})).json();
  assert.equal(standalone.schedule.discordLinked,false);
  assert.equal(standalone.synced,false);
  assert.equal(alerts.length,5);
  await db.update(schema.teamOrders).set({designRequestId:design.id}).where(eq(schema.teamOrders.id,other.id));
  const siblings = await loadDesignerSchedules({teamOrderIds:[order.id,other.id]});
  assert.equal(siblings.get(order.id).priority,"rush");
  assert.equal(siblings.get(other.id).priority,"priority");
  assert.equal((await getDesignerSchedule({teamOrderId:other.id})).linked,false);
  await refreshDiscordThreadSummaries(thread);
  assert.equal(levels.at(-1),"priority");
  assert.equal(alerts.length,6);
  await db.update(schema.teamOrders).set({status:"shipped"}).where(eq(schema.teamOrders.id,other.id));
  await refreshDiscordThreadSummaries(thread);
  assert.equal(levels.at(-1),"rush");
  console.log("Passed schedule API, staff access, linked queues, date validation, holds, isolated reorders, quiet retries and automatic alerts.");
}
const pg = new PGlite();
run(pg).catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>pg.close());
