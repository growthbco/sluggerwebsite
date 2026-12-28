// Offline only. Run with node --require tsx/cjs scripts/test-marketing.cjs
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { PGlite } = require("@electric-sql/pglite");
const { drizzle } = require("drizzle-orm/pglite");
const { generateDrizzleJson, generateMigration } = require("drizzle-kit/api");
const schema = require("../src/db/schema");
const { coverage, jobFromOrder, allowedArt } = require("../src/lib/marketing");
const { eq } = require("drizzle-orm");
const pg = new PGlite();
async function test() {
  const db = drizzle(pg);
  for (const ddl of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema)))
    await pg.exec(ddl);
  const sql = fs.readFileSync("scripts/migrations/2026-12-27-marketing-posts.sql", "utf8");
  await pg.exec(sql);
  await pg.exec(sql);
  require.cache[require.resolve("../src/db")] = { exports: { getDb: () => db } };
  let role = "owner";
  const security = await pg.query("SELECT relrowsecurity FROM pg_class WHERE oid='marketing_posts'::regclass");
  assert.equal(security.rows[0].relrowsecurity, true);
  const auth = require("../src/lib/admin-auth");
  require.cache[require.resolve("../src/lib/admin-auth")].exports = {
    ...auth,
    requireApiRole: async (area) =>
      auth.canAccessApi(role, area)
        ? { ok: true, session: { name: "Test user", role } }
        : { ok: false, status: 403 },
  };
  const { listMarketing } = require("../src/lib/marketing-store");
  const { saveMarketingPost } = require("../src/app/admin/marketing/actions");
  const team = {
    teamName: "Private Team",
    sport: "baseball",
    contactName: "Private Name",
    contactEmail: "private@example.invalid",
  };
  const url = "https://sample.public.blob.vercel-storage.com/";
  const main = url + "jersey.png",
    second = url + "hat.jpg",
    old = url + "old.png";
  const [design] = await db
    .insert(schema.designRequests)
    .values({
      ...team,
      reference: "DR-000",
      vision: "Example",
      status: "approved",
      approvedDesignUrl: main,
      approvedDesignUrls: [main, second, old],
      supersededProofUrls: [old],
    })
    .returning();
  const deliveredAt = new Date();
  const rows = await db
    .insert(schema.teamOrders)
    .values(
      [
        { designRequestId: design.id, approvedDesignUrl: old },
        { localPickup: true, shippingAddress: null },
        { deliveredAt: null },
        { whiteLabel: true },
        { archivedAt: deliveredAt },
        { status: "cancelled" },
        { status: "in_production" },
      ].map((delta, i) => ({
        ...team,
        reference: "TO-" + i,
        manageToken: "token-" + i,
        status: "shipped",
        deliveredAt,
        items: ["jersey", "fitted_hat"],
        jerseyStyle: "Full Button",
        quotedTotalCents: 54321,
        shippingAddress: { line1: "Private Street", city: "Austin", state: "TX" },
        ...delta,
      })),
    )
    .returning();
  const jobs = await listMarketing();
  assert.equal(jobs.length, 2);
  const orderId = rows[0].id;
  const job = jobs.find((e) => e.id === orderId);
  assert.equal(jobs.find((e) => e.pickup).market, "Ocala, FL");
  assert.deepEqual(job.images, [main, second]);
  assert.equal(job.market, "Austin, TX");
  assert.equal(new Set(Object.values(job.posts).map((p) => p.caption)).size, 3);
  for (const p of Object.values(job.posts)) {
    assert.doesNotMatch(p.caption, /private|543|token-|TO-0|@/i);
    assert.match(p.caption, /Austin, TX/);
  }
  assert.match(job.posts.facebook.caption, /\$35/);
  assert.equal(allowedArt("https://example.org/proof.png"), false);
  assert.equal(jobFromOrder({ ...job, deliveredAt, items: ["practice_jersey"] }).price.includes("$25"), true);
  assert.equal((await pg.query("select * from marketing_posts")).rows.length, 0);
  const save = (post, permission = false) => saveMarketingPost({ orderId, post, permission });
  const fb = job.posts.facebook;
  for (role of ["designer", "follow_up"]) {
    assert.equal(auth.canAccess(role, "/admin/marketing"), false);
    assert.ok((await save(fb)).error);
  }
  role = "staff";
  assert.ok((await save({ ...fb, stage: "posted" })).error);
  assert.ok((await save({ ...fb, stage: "ready" })).error);
  assert.ok((await save({ ...fb, market: "Atlanta, GA", stage: "ready" }, true)).error);
  assert.ok((await save({ ...fb, artwork: old }, true)).error);
  assert.ok((await save({ ...job.posts.instagram, artwork: null, stage: "ready" })).error);
  const results = await Promise.all([save(fb), save(fb)]);
  assert.equal(results.filter((r) => r.post).length, 1);
  const draft = results.find((r) => r.post).post;
  const ready = (await save({ ...draft, artwork: second, stage: "ready" }, true)).post;
  assert.equal(ready.revision, 2);
  assert.ok((await save({ ...ready, caption: ready.caption + " changed", stage: "posted" })).error);
  const posted = (await save({ ...ready, stage: "posted", postedAt: "fake" })).post;
  assert.ok(Date.parse(posted.postedAt));
  assert.ok((await save({ ...ready, stage: "posted" })).error);
  const [latest] = await listMarketing(orderId);
  assert.equal(latest.posts.facebook.artwork, second);
  assert.deepEqual(latest.posts.instagram, job.posts.instagram);
  assert.equal(coverage([latest])[0].posted, 1);
  assert.equal(coverage([latest])[0].draft, 2);
  assert.equal((await pg.query("select * from marketing_posts")).rows.length, 1);
  assert.deepEqual(await db.select().from(schema.teamOrders).where(eq(schema.teamOrders.id, orderId)), [
    rows[0],
  ]);
  console.log(
    "PASS: eligible orders, price, privacy, roles, proof consent, concurrent saves, manual posting and coverage",
  );
}
test()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pg.close());
