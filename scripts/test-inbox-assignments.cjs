// node --require tsx/cjs scripts/test-inbox-assignments.cjs
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { PGlite } = require("@electric-sql/pglite");
const { drizzle } = require("drizzle-orm/pglite");
const { getTableColumns, getTableName } = require("drizzle-orm");
const { adminUsers, smsMessages, smsContacts, designRequests } = require("../src/db/schema");
const { canAccessApi } = require("../src/lib/admin-auth");
function mock(path, exports) {
  const file = require.resolve(path);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

async function check(pg) {
  const db = drizzle(pg);
  for (const table of [adminUsers, smsMessages, smsContacts, designRequests]) {
    const cols = Object.values(getTableColumns(table)).map(c => {
      const type = c.enumValues ? "text" : c.getSQLType();
      return '"' + c.name + '" ' + type + (c.name === "id" ? " primary key default gen_random_uuid()" : "");
    });
    await pg.exec("create table " + getTableName(table) + " (" + cols.join(",") + ")");
  }
  const owner = { role: "owner", name: "Gary" };
  let session = owner;
  mock("../src/db", { dbEnabled: () => true, getDb: () => db });
  mock("../src/lib/sms", {});
  mock("../src/lib/sms-crm", { namesByPhone: async () => new Map() });
  mock("../src/lib/design-requests", { designNeedsAction: () => true });
  mock("../src/lib/admin-auth", {
    requireApiRole: async area => !session ? {ok:false, status:401}
      : canAccessApi(session.role, area) ? {ok:true, session} : {ok:false, status:403},
  });
  const { shopDate } = require("../src/lib/inbox-assignments");
  const { assignmentView } = require("../src/components/inbox-assignment");
  const put = require("../src/app/api/admin/inbox-assignments/route").PUT;
  const sms = require("../src/app/api/admin/sms/route").GET;
  const mail = require("../src/app/api/admin/emails/route").GET;
  const url = "https://example.invalid/";
  const get = async handler => (await handler(new Request(url))).json();
  const [staff, designer, caller, inactive] = await db.insert(adminUsers).values(
    ["staff","designer","follow_up","designer"].map((role,i) =>
      ({ name:"Person"+i, role, active:i !== 3, passwordHash:"private" }))
  ).returning();

  const phone = "+15555550101";
  await db.insert(smsMessages).values({
    phone, body:"Old thread", createdAt:new Date("2026-12-01"), channel:"whatsapp", direction:"in",
  });
  await db.insert(smsContacts).values({ phone, name:"Test", followUpStatus:"do_not_call" });
  const [design] = await db.insert(designRequests).values({
    teamName:"Test", contactEmail:"private", manageToken:"private",
    messages:[{ from:"client", at:"2026-12-18", name:"Test", text:"Hi" }],
  }).returning();
  const original = { channel:"sms", thread:phone, due:"2026-12-20", assignee:staff.id, revision:null };
  const update = (changes = {}) => put(new Request(url, {
    method:"PUT", body:JSON.stringify({ ...original, ...changes }),
  }));
  const expect = async (changes, status) => assert.equal((await update(changes)).status, status);
  assert.equal((await get(sms)).conversations.length,1);
  assert.equal((await get(mail)).threads.length,1);
  assert.ok((await get(sms)).assignments.error);
  await expect({},503);
  await pg.exec(fs.readFileSync("drizzle/0102_inbox_assignments.sql", "utf8"));
  assert.equal((await pg.query("select relrowsecurity from pg_class where relname='inbox_assignments'")).rows[0].relrowsecurity, true);
  session = null;
  await expect({},401);
  session = caller;
  await expect({},403);
  session = owner;
  await expect({ due:"2026-02-29" },400);
  await expect({ thread:"+19995550101" },404);
  await expect({ channel:"email" },400);
  await expect({ assignee:inactive.id },400);
  await expect({ assignee:caller.id },400);
  await expect({ updatedBy:staff.id },400);
  const response = await update();
  assert.equal(response.status,200);
  const saved = await response.json();
  await expect({},409);
  await pg.exec("insert into sms_messages (phone,body,created_at) select '+1555666' || (1000+i), 'new', '2026-12-18' from generate_series(1,401) i");
  session = staff;
  const list = await get(sms);
  assert.equal(list.conversations.length,151);
  assert.equal(list.conversations.at(-1).last.channel,"whatsapp");
  assert.deepEqual(list.assignments.byThread[phone],saved);
  assert.equal(list.assignments.viewer,staff.id);
  assert.ok(!JSON.stringify(list.assignments).includes("private"));
  assert.equal(list.assignments.people[inactive.id],undefined);
  assert.equal(list.assignments.people[caller.id],undefined);
  const sample = { ...list.assignments, today:"2026-12-20", byThread:{
    [phone]:saved, older:{due:"2026-12-19"}, future:{due:"2026-12-21"}, archived:{assignee:staff.id},
  }};
  const filters = assignmentView(sample,[phone,"older","future"]);
  assert.equal(filters.mine,"Mine · 1");
  assert.equal(filters.due,"Due · 2");
  assert.equal(filters.matches(phone,"mine"),true);
  assert.equal(filters.matches(phone,"due"),true);
  assert.equal(filters.matches("future","due"),false);
  assert.ok(filters.compare("older",phone)<0);
  assert.equal(shopDate(new Date("2026-12-21T04:30Z")),"2026-12-20");
  assert.equal(shopDate(new Date("2026-06-21T04:30Z")),"2026-06-21");
  session = designer;
  await expect({ assignee:designer.id, revision:saved.revision },409);
  const email = { channel:"email", thread:design.id };
  await expect(email,403);
  await expect({ ...email, assignee:designer.id },200);
  const inbox = await get(mail);
  assert.ok(!JSON.stringify(inbox).includes("private"));
  assert.equal(inbox.assignments.byThread[phone],undefined);
  const current = inbox.assignments.byThread[design.id];
  assert.equal(current.assignee,designer.id);
  await expect({ ...email, assignee:designer.id, due:null, revision:current.revision },200);
  session = owner;
  await expect({ assignee:null, due:null, revision:saved.revision },200);
  await expect({ revision:saved.revision },409);
  const cleared = (await get(sms)).assignments;
  assert.equal(cleared.viewer,"owner");
  assert.equal(cleared.byThread[phone],undefined);
  assert.equal((await db.select().from(smsContacts))[0].followUpStatus,"do_not_call");
  console.log("PASS Inbox assignment migration, roles, isolation, dates, filters, revision conflicts, older threads and opt-outs");
}
const pg = new PGlite();
check(pg).finally(()=>pg.close()).catch(error=>{console.error(error);process.exitCode=1});
