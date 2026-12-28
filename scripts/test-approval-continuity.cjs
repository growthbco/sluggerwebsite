// node --require tsx/cjs scripts/test-approval-continuity.cjs
// Disposable in-memory Postgres and local-only side effects.
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { drizzle } = require("drizzle-orm/pglite");
const { getTableColumns, getTableName, eq } = require("drizzle-orm");
const { teamOrders: o, designRequests: d, teamOrderRoster: r } = require("../src/db/schema");

function mock(path, exports) {
  const file = require.resolve(path);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

async function run(pg) {
  const db = drizzle(pg);
  for (const table of [o, d, r]) {
    const cols = Object.values(getTableColumns(table)).map(c => {
      const type = c.enumValues ? "text" : c.getSQLType();
      return '"' + c.name + '" ' + type + (c.name === "id" ? " primary key default gen_random_uuid()" : "");
    });
    await pg.exec("create table " + getTableName(table) + " (" + cols.join(",") + ")");
  }

  let staffLoggedIn = true;
  mock("../src/lib/admin-auth", { requireApiRole: async () => staffLoggedIn ? { ok: true } : { ok: false, status: 401 } });
  const announcements = [];
  mock("../src/db", { dbEnabled: () => true, getDb: () => db });
  mock("../src/lib/discord", {
    postDesignThreadUpdate: async data => announcements.push(data),
    postDesignRequestToDiscord: async () => ({}),
  });
  mock("../src/lib/discord-project-summary", { scheduleDiscordThreadSummaryRefresh: () => {} });
  mock("../src/lib/design-lab-assets", { hasAssetSheets: () => true });

  const approve = require("../src/app/api/design-request/[token]/approve/route").POST;
  const staff = require("../src/app/api/design-request/[token]/set-approved/route").POST;
  const meta = require("../src/app/api/design-request/[token]/design-meta/route").POST;
  const lib = require("../src/lib/design-requests");
  const readDesign = async () => (await db.select().from(d))[0];
  const readOrder = async () => (await db.select().from(o))[0];
  const post = async (route, body, expected = 200) => {
    const req = new Request("https://example.invalid", { method: "POST", body: JSON.stringify(body) });
    const res = await route(req, { params: Promise.resolve({ token: route === approve ? "client" : "staff" }) });
    const data = await res.json();
    assert.equal(res.status, expected, JSON.stringify(data));
    return data;
  };
  await db.insert(d).values({
    reference: "DR-TEST", statusToken: "client", manageToken: "staff", status: "proof_sent",
    teamName: "Test", productTypes: ["jersey"], jerseyStyle: "Full Button",
    proofImages: ["a", "b", "old"], proofReviewUrls: ["a", "b"], supersededProofUrls: ["old"],
  });
  await post(approve, { approvedUrls: ["b", "a"] });
  const order = await readOrder();
  assert.equal(order.approvedDesignUrl, "b");
  await db.insert(r).values({ teamOrderId: order.id, design: "Design 1" });
  await lib.addProofImages(order.designRequestId, ["c"]);
  assert.equal((await readOrder()).approvedDesignUrl, "b");
  const beforeRetire = await readDesign();
  assert.ok(await lib.setProofAvailability(beforeRetire, "c", false));
  assert.equal((await readDesign()).status, "approved");
  assert.equal(await lib.toggleApprovedDesign(beforeRetire, "c", true, "New"), null);
  await post(staff, { url: "c", approved: true, label: "New" }, 409);
  assert.ok(await lib.setProofAvailability(await readDesign(), "c", true));
  const result = await post(staff, { url: "c", approved: true, label: "New" });
  assert.deepEqual(result.urls, ["b", "a", "c"]);
  assert.equal(result.sku, "DR-TEST-01");
  assert.equal((await readOrder()).approvedDesignUrl, "b");
  assert.equal((await db.select().from(o)).length, 1);
  await post(staff, { url: "b", approved: false }, 409);
  await post(meta, { url: "b", label: "Reassigned" }, 409);
  await post(meta, { url: "c", label: "Updated", sku: "custom" });
  await post(staff, { url: "c", approved: false });
  await db.update(o).set({ depositPaidAt: new Date() }).where(eq(o.id, order.id));
  const before = await readDesign();
  await post(staff, { url: "c", approved: true, label: "After payment" }, 409);
  await post(meta, { url: "a", label: "Different" }, 409);
  assert.deepEqual(await readDesign(), before);
  assert.equal(announcements.length, 3);
  await post(meta, { url: "a", sku: "2026" });
  assert.equal((await readDesign()).designSkus.a, "2026");

  await db.update(d).set({ status: "ordered" });
  await db.update(o).set({ depositPaidAt: null, status: "submitted" });
  await post(approve, { approvedUrl: "c" }, 409);
  await post(staff, { url: "c", label: "Approved by coach" });
  assert.equal((await readDesign()).status, "ordered");
  assert.equal((await readOrder()).status, "submitted");
  await db.update(o).set({ status: "quoted" });
  await post(staff, { url: "b", approved: false }, 409);
  await post(staff, { url: "c", approved: false });
  assert.equal((await readDesign()).status, "ordered");
  assert.equal((await readOrder()).status, "quoted");

  // Existing fulfillment without an attached final. Never replace a paid
  // primary, even when the linked design row itself has no approval.
  await db.delete(r);
  await db.update(d).set({ approvedDesignUrl: null, approvedDesignUrls: [] });
  await db.update(o).set({ status: "paid", invoicePaidAt: new Date() });
  const url = "https://offline.public.blob.vercel-storage.com/design-proofs/final.png";
  const body = { attachFinal: true, url, label: "Final" };
  await post(staff, body, 409);
  await db.update(o).set({ approvedDesignUrl: null });
  staffLoggedIn = false;
  await post(staff, body, 401);
  staffLoggedIn = true;
  await post(staff, { ...body, url: "https://example.invalid/file.png" }, 400);
  await post(staff, body);
  assert.equal((await readOrder()).approvedDesignUrl, url);
  assert.equal((await readOrder()).status, "paid");
  assert.deepEqual((await readDesign()).approvedDesignUrls, [url]);
  assert.equal((await readDesign()).status, "ordered");
  await post(staff, { ...body, url: url.replace("final", "replacement") }, 409);
  await post(staff, { url, approved: false }, 409);
  await post(meta, { url, label: "Final", sku: "NEW" });
  assert.equal((await readDesign()).designSkus[url], "NEW");
  assert.equal((await db.select().from(o)).length, 1);
  console.log("PASS approval order, optional proof retirement, retained roster, submitted/quoted staff reconciliation, missing paid final and SKU updates");

  // Compare intake and both approval paths to the customer design link.
  mock("../src/lib/email", { emailDesignRequestToDesigner: async () => {}, emailDesignRequestConfirmation: async () => {} });
  const profileSource = "Google (organic / google_business_profile) → homepage";
  mock("../src/lib/attribution", { attributionFromCookie: async () => null, designAttributionFromCookie: async () => profileSource });
  mock("../src/lib/referral-cookie", { refCodeFromCookie: async () => null });
  mock("../src/lib/design-lab", {});
  mock("../src/lib/team-order-invoicing", { autoInvoiceOnSubmit: async () => {} });
  mock("../src/components/team-order-form", { TeamOrderForm: () => null });
  const intake = require("../src/app/api/design-request/create/route").POST;
  const selfEntry = require("../src/app/api/team-order/create/route").POST;
  const manual = require("../src/app/api/team-order/route").POST;
  const page = require("../src/app/team-order/page").default;
  const { computeTeamOrderQuote } = require("../src/lib/team-order-pricing");
  const { garmentPriceIssue } = require("../src/lib/garment-price-guard");
  const contact = { teamName: "Offline", contactName: "Coach", contactEmail: "coach@example.invalid" };
  for (const [sport, jerseyStyle, items, totalCents, route] of [
    ["Football", "Football (Regular Fit)", ["jersey"], 3500, approve],
    ["Football", "Football (Over Pads)", ["jersey"], 4500, staff],
    ["Hockey", "Hockey Jersey", ["hockey_jersey"], 5500, approve],
    ["Flag Football", "Flag Football Jersey", ["flag_football_jersey", "shorts"], 5600, staff],
    ["Bowling", "Crew neck", ["jersey"], 2800, approve],
    ["Bowling", "Bowling Shirt (Camp Collar)", ["jersey"], 4200, staff],
  ]) {
    await db.delete(o);
    await db.delete(d);
    const productTypes = items.length === 2 ? ["Jersey / Shirt", "Shorts"] : ["Jersey / Shirt"];
    const brief = { ...contact, productTypes, jerseyStyle, sport, vision: "Use the colors of our hockey and bowling logos." };
    if (sport !== "Bowling") {
      const mismatch = await post(intake, { ...brief, sport: "Bowling" }, 400);
      assert.equal(mismatch.code, "GARMENT_REVIEW_REQUIRED");
    }
    await post(intake, brief);
    assert.deepEqual(await db.select({ source: d.source }).from(d), [{ source: profileSource }]);
    await db.update(d).set({ status: "proof_sent", statusToken: "client", manageToken: "staff", proofImages: ["a"], proofReviewUrls: ["a"] });
    await post(route, route === approve ? { approvedUrl: "a" } : { url: "a", approved: true, label: "Home" });
    const current = await readOrder();
    assert.deepEqual(current.items, items);
    assert.equal(current.jerseyStyle, jerseyStyle);
    assert.equal(garmentPriceIssue(current), null);
    const sizes = Object.fromEntries(items.map(item => [item, "Large"]));
    assert.equal(computeTeamOrderQuote(current, [{ sizes }]).totalCents, totalCents);
    const view = await page({ searchParams: Promise.resolve({ design: "client" }) });
    const prefill = view.props.children.at(-1).props.children.props.prefill;
    assert.deepEqual(prefill.items, items);
    assert.equal(prefill.designJerseyStyle, jerseyStyle);
    if (sport === "Bowling") continue;
    const stale = { designToken: "client", items: ["jersey"], jerseyStyle: "Crew neck", jerseyMaterial: "mesh",
      roster: [{ name: "Player", sizes: { jersey: "Large" } }], deliveryTermsAccepted: true, specConfirmed: true };
    for (const submit of [manual, selfEntry]) {
      const err = await post(submit, stale, 409);
      assert.equal(err.code, "GARMENT_REVIEW_REQUIRED");
      assert.deepEqual(await readOrder(), current);
    }
    // Model the collecting default explicitly in the disposable test schema.
    await db.update(o).set({ status: "collecting" });
    const link = await post(selfEntry, { designToken: "client", items,
      ...(items.includes("jersey") ? { jerseyStyle, jerseyMaterial: "dry-fit" } : {}) });
    assert.equal(link.reference, current.reference);
    assert.equal((await db.select().from(o)).length, 1);
    const reused = await readOrder();
    assert.deepEqual(reused.items, items);
    assert.equal(reused.jerseyStyle, jerseyStyle);
    assert.equal(garmentPriceIssue(reused), null);
  }
  console.log("PASS football, flag kits, hockey and bowling intake, proof approvals, roster links, specialty cut protection and quotes");
}

const pg = new PGlite();
run(pg).catch(error => { console.error(error); process.exitCode = 1; }).finally(() => pg.close());
