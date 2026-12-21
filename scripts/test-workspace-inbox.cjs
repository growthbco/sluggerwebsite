// node --require tsx/cjs scripts/test-workspace-inbox.cjs
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { drizzle } = require("drizzle-orm/pglite");
const { getTableColumns, getTableName } = require("drizzle-orm");
const { smsMessages, teamOrders, designRequests } = require("../src/db/schema");
function mock(path, exports) {
  const file = require.resolve(path);
  require.cache[file] = { id:file, filename:file, loaded:true, exports };
}

async function check(pg) {
  const db = drizzle(pg);
  for (const table of [smsMessages, teamOrders, designRequests]) {
    const cols = Object.values(getTableColumns(table)).map(c => {
      const type = c.enumValues ? "text" : c.getSQLType();
      return '"' + c.name + '" ' + type + (c.name === "id" ? " primary key default gen_random_uuid()" : "");
    });
    await pg.exec("create table " + getTableName(table) + " (" + cols.join(",") + ")");
  }
  mock("../src/db", { dbEnabled: () => true, getDb: () => db });
  mock("../src/lib/sms", {});
  let role = "staff";
  mock("../src/lib/admin-auth", { requireApiRole: async area =>
    role === "staff" || area === "conversations" ? {ok:true,session:{role}} : {ok:false,status:403} });
  const get = require("../src/app/api/admin/sms/route").GET;
  const snapshot = require("../src/app/api/admin/order-snapshot/route").GET;
  const base = "https://example.invalid/?phone=15555550101";
  await pg.exec("insert into sms_messages (phone,body,created_at) select '15555550101', i, '2026-12-18'::timestamp + i * interval '1 minute' from generate_series(1,503) i");
  const recent = await (await get(new Request(base))).json();
  assert.equal(recent.more,true);
  assert.equal(recent.messages.at(-1).body,"503");
  const older = await (await get(new Request(base+"&before="+recent.messages[0].id))).json();
  assert.deepEqual(older.messages.map(m=>m.body),["1","2","3"]);
  assert.equal(older.more,false);
  const [design] = await db.insert(designRequests).values({
    approvedDesignUrls:["/home","/away","/old"],supersededProofUrls:["/old"],
    neededBy:new Date("2026-12-25"),manageToken:"private",
  }).returning();
  const values = {createdAt:new Date("2026-12-15"),designRequestId:design.id,turnaroundTier:"priority",teamName:"Test",status:"collecting",manageToken:"private"};
  await db.insert(teamOrders).values([values,{...values,archivedAt:new Date()}]);
  const req = new Request("https://example.invalid/?design="+design.id);
  const rows = await (await snapshot(req)).json();
  assert.equal(rows.length,1);
  assert.equal(rows[0].tier,"priority");
  assert.equal(rows[0].approvedCount,2);
  assert.equal(rows[0].artwork,"/home");
  assert.ok(rows[0].warning && rows[0].requested);
  assert(!JSON.stringify(rows).includes("private"));
  role = "designer";
  assert.equal((await snapshot(req)).status,403);
  assert.equal((await get(new Request(base+"&context=1"))).status,403);
  console.log("PASS SMS newest page and earlier history, linked orders, proof count, role restrictions and priority review");
}
const pg = new PGlite();
check(pg).finally(()=>pg.close()).catch(error=>{console.error(error);process.exitCode=1});
