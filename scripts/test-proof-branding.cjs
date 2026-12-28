// Run with node --require tsx/cjs scripts/test-proof-branding.cjs
// Real staff-proof approval, persisted roster order and invoice quote. Local only.
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { drizzle } = require("drizzle-orm/pglite");
const { getTableColumns, getTableName, eq } = require("drizzle-orm");
const { teamOrders: o, designRequests: d, teamOrderRoster: r } = require("../src/db/schema");
const { computeTeamOrderQuote } = require("../src/lib/team-order-pricing");
const { BRANDING_CONSENT_VERSION, brandingConsent } = require("../src/lib/branding-choice");

function mock(path, exports) {
  const filename = require.resolve(path);
  require.cache[filename] = { id: filename, filename, loaded: true, exports };
}
async function run(pg) {
  global.fetch = async () => { throw new Error("Unexpected external request"); };
  const db = drizzle(pg), announcements = [];
  for (const table of [d, o, r]) {
    const columns = Object.values(getTableColumns(table)).map(c =>
      '"' + c.name + '" ' + (c.enumValues ? 'text' : c.getSQLType()) +
      (c.name === "id" ? " primary key default gen_random_uuid()" : c.name === "white_label" ? " not null default false" : ""));
    await pg.exec("create table " + getTableName(table) + " (" + columns.join(",") + ")");
  }
  mock("../src/db", { dbEnabled: () => true, getDb: () => db });
  mock("../src/lib/discord", { postDesignThreadUpdate: async data => announcements.push(data) });
  mock("../src/lib/discord-project-summary", { scheduleDiscordThreadSummaryRefresh: () => {} });
  mock("../src/lib/design-lab-assets", { hasAssetSheets: () => true });
  const approve = require("../src/app/api/design-request/[token]/approve/route").POST;
  const { approveDesign, addDesignMessage } = require("../src/lib/design-requests");
  const design = async () => (await db.select().from(d))[0];
  const order = async () => (await db.select().from(o))[0];
  const request = async (body, expected = 200, token = "client") => {
    const before = [await design(), await order(), announcements.length];
    const res = await approve(new Request("https://example.invalid", { method:"POST", body: JSON.stringify(body) }), {
      params: Promise.resolve({ token }),
    });
    const result = await res.json();
    assert.equal(res.status, expected, JSON.stringify(result));
    if (res.status !== 200 || result.alreadyApproved) assert.deepEqual([await design(), await order(), announcements.length], before);
    return result;
  };
  const choice = (whiteLabel, ...approvedUrls) => ({ whiteLabel, approvedUrls, brandingConsentVersion: BRANDING_CONSENT_VERSION });
  const seed = async (values = {}) => {
    await db.delete(o);
    await db.delete(d);
    await db.insert(d).values({
      teamName: "Hawks", statusToken: "client", manageToken: "designer", reference: "DR-OFFLINE",
      contactEmail: "example@example.invalid", contactName: "Coach", status: "proof_sent",
      productTypes: ["Jersey / Shirt"], jerseyStyle: "Full Button",
      proofImages: ["a","b","c","d","old"], proofReviewUrls: ["a","b","c","d"], supersededProofUrls: ["old"],
      messages: [{ from:"designer", text:"Here are the jerseys.", at:new Date().toISOString() }],
      ...values,
    });
  };
  const fees = async (quantity) => {
    const quote = computeTeamOrderQuote(await order(), [
      { sizes:{jersey:"L"}, quantity: quantity-2, design:"a" },
      { sizes:{jersey:"M"}, quantity:2, design:"b" },
      { sizes:{jersey:"S"}, quantity:10, filledBy:"addon" },
    ]);
    assert.equal(quote.pieces, quantity);
    return quote.lines.filter(line => /white.label|brand/i.test(line.label)).map(line => line.totalCents);
  };
  await seed();
  await request(choice(true,"a"), 404, "designer");
  await request(choice(true,"old"),409);
  for (const malformed of [
    { whiteLabel:true }, { whiteLabel:false }, { brandingConsentVersion:BRANDING_CONSENT_VERSION },
    { ...choice(true), brandingConsentVersion:"old" }, choice("true"), choice(1), choice(null),
  ]) await request({ ...malformed, approvedUrls:["a"] },400);
  await request({ ...choice(true,"b","a","a"), feeCents:1, quantity:1 });
  const approved = await design();
  assert.equal(approved.whiteLabel,true);
  assert.deepEqual(approved.approvedDesignUrls,["b","a"]);
  assert.equal(approved.messages.length,2);
  assert.equal(approved.messages[0].text,"Here are the jerseys.");
  assert.ok(approved.messages[1].text.includes(brandingConsent(true)));
  assert.ok(approved.messages[1].text.includes(BRANDING_CONSENT_VERSION));
  assert.equal(approved.messages[1].from,"client");
  assert.equal((await order()).whiteLabel,true);
  assert.match(announcements.at(-1).description,/WHITE-LABEL.*Omit/);
  assert.deepEqual(await fees(12),[5000]);
  assert.deepEqual(await fees(20),[5000]);
  assert.deepEqual(await fees(30),[7500]);
  assert.equal((await request(choice(true,"b","a"))).alreadyApproved,true);
  await request(choice(false,"a"),409);
  await request({ approvedUrl:"c" });
  assert.equal((await order()).whiteLabel,true);
  assert.equal((await design()).messages.length,2);
  await addDesignMessage(approved.id,"designer","Another option");
  await request(choice(false,"d"));
  assert.equal((await design()).messages.length,4);
  assert.equal((await design()).messages[2].text,"Another option");
  assert.ok((await design()).messages.at(-1).text.includes(brandingConsent(false)));
  assert.equal((await design()).whiteLabel,false);
  assert.equal((await order()).whiteLabel,false);
  assert.deepEqual(await fees(12),[]);
  assert.equal((await db.select().from(o)).length,1);
  assert.equal((await order()).approvedDesignUrl,"b");
  await seed({ productTypes:["Hat"], jerseyStyle:null });
  await request(choice(true,"a"),400);
  await seed({ whiteLabel:true });
  await request({ ...choice(false,"a"), expectedWhiteLabel:false },409);
  await request({ approvedUrl:"a" });
  assert.equal((await order()).whiteLabel,true);
  await request(choice(false,"b"));
  assert.deepEqual(await fees(10),[]);
  await request(choice(true,"c"));
  assert.equal((await order()).whiteLabel,true);
  assert.deepEqual(await fees(25),[6250]);
  const snapshot = await design(), linked = await order();
  for(const field of ["invoiceUrl","balanceInvoiceUrl","fullInvoiceUrl","invoicePaidAt","depositPaidAt","quotedTotalCents"]) {
    await db.update(o).set({ [field]:field.endsWith("At") ? new Date() : field === "quotedTotalCents" ? 45000 : "https://example.invalid/invoice" });
    await request(choice(false,"d"),409);
    if(field.endsWith("At")) await request(choice(true,"d"),409);
    // Simulate an invoice being issued between route validation and save.
    assert.equal(await approveDesign(snapshot.id,["d"],snapshot,{whiteLabel:false,order:linked}),null);
    assert.deepEqual(await design(),snapshot);
    await db.update(o).set({ [field]:null });
  }
  await db.update(o).set({ status:"submitted" });
  await request(choice(false,"d"),409);
  await db.update(o).set({ status:"collecting",whiteLabel:false });
  assert.equal(await approveDesign(snapshot.id,["d"],snapshot,{whiteLabel:false,order:linked}),null);
  assert.deepEqual(await design(),snapshot);
  await db.update(o).set({ whiteLabel:true, invoiceUrl:"https://example.invalid/invoice" });
  await request(choice(true,"d"));
  assert.equal((await order()).invoiceUrl,"https://example.invalid/invoice");
  assert.equal((await order()).whiteLabel,true);
  await seed();
  const before = await design();
  await db.update(d).set({ whiteLabel:true }).where(eq(d.id,before.id));
  assert.equal(await approveDesign(before.id,["a"],before,{whiteLabel:false,order:null}),null);
  await request(choice(false,"a"));
  assert.deepEqual(await fees(30),[]);
  await db.insert(o).values({ designRequestId:before.id, status:"collecting" });
  await request(choice(true,"b"),409);
  await db.update(o).set({ archivedAt:new Date() }).where(eq(o.designRequestId,before.id));
  await request(choice(true,"b"));
  const all = await db.select().from(o);
  assert.ok(all.filter(row=>row.archivedAt).every(row=>!row.whiteLabel));
  assert.equal(all.find(row=>!row.archivedAt).whiteLabel,true);
  await seed();
  const { saveStaffBranding } = require("../src/lib/staff-branding");
  const base = await design();
  assert.equal(await saveStaffBranding(base, null, true), true);
  assert.equal((await design()).whiteLabel, true);
  await db.insert(o).values({designRequestId:base.id, status:"collecting", whiteLabel:true});
  const linkedDesign = await design(), linkedOrder = await order();
  assert.equal(await saveStaffBranding(linkedDesign, null, false), false);
  assert.equal(await saveStaffBranding(linkedDesign, linkedOrder, false), true);
  assert.equal(await saveStaffBranding(linkedDesign, linkedOrder, true), false);
  assert.equal((await design()).whiteLabel, false);
  assert.equal((await order()).whiteLabel, false);
  await db.update(o).set({invoiceUrl:"https://example.invalid/already-billed"});
  assert.equal(await saveStaffBranding(await design(), await order(), true), false);
  assert.equal((await design()).whiteLabel, false);
  assert.equal((await order()).whiteLabel, false);
  await db.update(o).set({invoiceUrl:null, designRequestId:null});
  assert.equal(await saveStaffBranding(null, await order(), true), true);
  assert.equal((await order()).whiteLabel, true);
  console.log("PASS staff override on linked and standalone jobs, stale edits and invoice protection");
  console.log("PASS customer proof branding, consent, 12/20/25/30-piece fees, multi-design and paid add-ons, legacy approvals, retries, invoice locks, stale choices and duplicates");
}
const pg = new PGlite();
run(pg).catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>pg.close());
