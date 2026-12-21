// Offline only. Run with node --require tsx/cjs scripts/test-invoice-review.cjs
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { generateDrizzleJson, generateMigration } = require("drizzle-kit/api");
const { drizzle } = require("drizzle-orm/pglite");
const { eq } = require("drizzle-orm");
const schema = require("../src/db/schema");
const { teamOrders, crmCosts, crmActivity, designRequests } = schema;

function mock(path, exports) {
  const file = require.resolve(path);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}
async function run(pg) {
  const db = drizzle(pg);
  for (const ddl of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))) await pg.exec(ddl);
  const outputs = [];
  const save = value => { outputs.push(value); return { id:"test", url:"https://example.invalid/test" }; };
  let credit = 0;
  let allowed = true;
  let roster = [];
  const fakeStripe = {
    prices: { create: save }, products: { create: save },
    paymentLinks: { list: () => [], create: save, update: save },
  };
  mock("../src/db", { getDb: () => db, dbEnabled: () => true });
  mock("../src/lib/team-orders", { getRoster: () => roster, invoiceRosterEntries: () => [] });
  mock("../src/lib/admin-auth", { requireApiRole: async area => allowed && area === "money"
    ? { ok: true, session: { name: "Invoice reviewer" } } : { ok: false, status: 403 } });
  mock("../src/lib/customers", { getCustomer: () => ({ referralCreditCents:credit }) });
  mock("../src/lib/stripe", { getStripe: () => fakeStripe, stripeEnabled: () => true });
  mock("../src/lib/email", { emailTeamOrderInvoice: data => { save(data); return true; } });
  mock("../src/lib/sms", { smsIfConsented: save });
  // The invoice schedules the Discord projection via a dynamic ESM import.
  require("node:module").registerHooks({ resolve(specifier, context, next) {
    if (specifier === "@/lib/discord-project-summary") return {
      shortCircuit: true, url: "data:text/javascript,export function scheduleDiscordOrderSummaryRefresh(){}",
    };
    return next(specifier,context);
  } });
  mock("../src/lib/ship-quote", { quoteShippingCents: async () => ({ chargedCents: 999 }) });
  const { sendTeamOrderInvoice } = require("../src/lib/team-order-invoicing");
  const { POST } = require("../src/app/api/admin/team-order/invoice/route");
  const { computeTeamOrderPricing, computeTeamOrderQuote } = require("../src/lib/team-order-pricing");
  const { reviewTeamPricing } = require("../src/lib/team-order-profit");
  const check = (o, r, context) => reviewTeamPricing(o, computeTeamOrderPricing(o, r), context);
  const kit = { items: ["flag_football_jersey","shorts"] };
  const sizes = [{ sizes: { flag_football_jersey: "M", shorts: "S" }, quantity:10 }];
  const flag = check(kit, [...sizes, { ...sizes[0], filledBy:"addon" }]);
  assert.equal(flag.costCents, 28000);
  assert.match(flag.holds.join(" "), /below list/);
  assert.equal(flag.goodsCents, 53000);
  assert.equal(flag.listGapCents, 3000);
  assert.equal(flag.marginCents, 25000);
  assert.equal(flag.material, "Stretch spandex");
  const publicQuote = computeTeamOrderQuote(kit, sizes);
  assert.equal(publicQuote.totalCents, 53000);
  assert.doesNotMatch(JSON.stringify(publicQuote), /cost|warning|profit|key/i);
  const crew = { items: ["jersey"], jerseyStyle:"Standard Crew Neck", jerseyMaterial:"mesh" };
  assert.match(check({ ...crew, jerseyMaterial:"microfiber" }, [{size:"S"}]).holds.join(" "), /fabric/);
  const mixed = check({ ...crew, items:["jersey","fitted_hat"], designerCostCents:1100 },
    [{sizes:{jersey:"M", fitted_hat:"S"}}]);
  assert.equal(mixed.goodsCents, 5800);
  assert.equal(mixed.costCents, null);
  assert.equal(mixed.marginCents, null);
  const pair = [{ size:"S", quantity:2 }];
  const negotiated = check({ ...crew, customJerseyCents:1000, whiteLabel:true, rushShipping:true, rushFeeOverrideCents:0 }, pair);
  assert.equal(negotiated.goodsCents,2000);
  assert.deepEqual(negotiated.holds,[]);
  assert.deepEqual(check({ ...crew, localPricing:true }, pair).holds,[]);
  assert.deepEqual(check({ ...crew, rushShipping:true, rushFeeOverrideCents:0 }, pair).holds,[]);
  assert.deepEqual(check({ items:["jacket"] },[{sizes:{jacket:"M"}}]).holds,[]);
  assert.deepEqual(check(crew,pair,{bankedCredit:5400}).holds,[]);
  assert.match(check(crew,pair,{production:5700}).holds.join(" "), /exceeds/);
  assert.match(check(crew,pair,{request:{jerseyStyle:"Full Button"}}).holds.join(" "), /Full Button/);
  assert.match(check({ ...crew, items:["jersey","shorts"] },pair).holds.join(" "), /Shorts/);
  assert.match(check({ ...crew, specSnapshot:{pieceCount:3, merchandiseSubtotalCents:8400} },pair).holds.join(" "), /3 pieces/);
  assert.match(check({ ...crew,items:["jersey","other"] },[{sizes:{jersey:"M",other:"M"}}]).holds.join(" "), /other/);
  assert.equal(negotiated.marginCents,-200);
  assert.match(negotiated.warnings.join(" "),/Rush fee/);
  assert.equal(check({ ...crew, designerCostCents:0 }, pair).costCents,0);
  assert.equal(check({ ...crew, quotedTotalCents:4800 }, pair, { locked:true }).marginCents, null);
  assert.equal(check({ ...crew, jerseyStyle:"Full Button", jerseyMaterial:"microfiber" },pair).costCents,4200);
  assert.equal(check({ ...crew, jerseyStyle:"Full Button", jerseyMaterial:"polyester" },pair).costCents,2800);
  assert.equal(check({ items:["polo"] }, [{ sizes:{jersey:"S"} }]).marginCents,null);
  assert.match(check({ ...crew, specSnapshot: { jerseyStyle:"Two Button", merchandiseSubtotalCents:6400 } },pair).warnings.join(" "), /confirmed/);
  const common = { contactEmail:"test@example.invalid",contactName:"Example",teamName:"test" };
  const [design] = await db.insert(designRequests).values({
    ...common, reference:"TEST-DR",statusToken:"none",productTypes:["Polo"],
  }).returning();
  const [order] = await db.insert(teamOrders).values({
    ...common,...crew,designRequestId:design.id,reference:"TEST-INV",localPickup:true,taxExempt:true,
  }).returning();
  const update = fields => db.update(teamOrders).set(fields).where(eq(teamOrders.id,order.id));
  async function invoice(fields = {}, status = 200) {
    const res = await POST(new Request("https://example.invalid", { method:"POST", body:JSON.stringify({
      teamOrderId:order.id,stage:"deposit",...fields,
    }) }));
    const data = await res.json();
    assert.equal(res.status,status,JSON.stringify(data));
    return data;
  }
  roster = pair;
  allowed = false;
  await invoice({preview:true},403);
  allowed = true;
  credit = 600;
  const { review } = await invoice({ preview:true });
  assert.equal(review.taxCents,0);
  assert.equal(review.dueCents,2800);
  assert.equal(review.fullPaymentCents,5000);
  assert.equal(review.profit.marginCents,2800);
  assert.match(review.profit.warnings.join(" "), /polo/);
  assert.equal((await db.select().from(crmActivity)).length,0);
  // The background retry shares this entry point with initial submission.
  const auto = () => sendTeamOrderInvoice({teamOrderId:order.id,stage:"deposit"});
  const held = await auto();
  assert.equal(held.status,409);
  assert.doesNotMatch(held.error,/polo|cost|margin|\$/i);
  assert.equal((await auto()).status,409);
  assert.equal((await db.select().from(crmActivity)).length,1);
  assert.equal((await db.select().from(teamOrders))[0].invoiceUrl,null);
  assert.equal(outputs.length,0);
  await invoice({},409);
  await invoice({ revision:review.revision,reason:"  " },400);
  await db.insert(crmCosts).values({kind:"team",recordId:order.id,production:5400,shipping:0,other:0});
  await invoice({ revision:review.revision,reason:"old price" },409);
  const fresh = (await invoice({preview:true})).review;
  assert.equal(fresh.profit.marginCents,-400);
  assert.equal(fresh.profit.source,"CRM");
  assert.equal(outputs.length,0);
  const sent = await invoice({ revision:fresh.revision,reason:"Approved exception for sponsor" });
  assert.equal(sent.emailed,true);
  assert.equal(sent.totalCents,5600);
  assert.doesNotMatch(JSON.stringify(outputs),/sponsor|marginCents|costCents|reviewer/i);
  const log = await db.select().from(crmActivity);
  assert.equal(log.find(row=>row.action==="Invoice pricing reviewed").detail.reason,"Approved exception for sponsor");
  assert.ok(log.some(row=>row.action==="Invoice email accepted"));
  await update({depositPaidAt:new Date(),shippingChargedCents:1123,localPickup:false,taxExempt:false});
  const balance = (await invoice({stage:"balance",ship:"auto",preview:true})).review;
  assert.equal(balance.shippingCents,1123);
  assert.equal(balance.taxCents,154);
  assert.equal(balance.creditCents,600);
  assert.equal(balance.dueCents,2800);
  await invoice({stage:"balance",ship:"pickup",revision:balance.revision,reason:"changed delivery"},409);
  await update({depositPaidAt:null, rushShipping:true, jerseyMaterial:"microfiber"});
  await invoice({ preview:true },409);
  await update({jerseyMaterial:"mesh"});
  const rush = (await invoice({preview:true})).review;
  assert.equal(rush.stage,"full");
  assert.equal(rush.shippingCents,0);
  assert.equal(rush.fullPaymentCents,null);
  assert.equal(rush.dueCents,15600);
  await update({designRequestId:null,rushShipping:false,quotedTotalCents:null,invoiceUrl:null,fullInvoiceUrl:null,localPickup:true});
  await db.delete(crmCosts);
  roster=sizes;
  await update(kit);
  const previous = outputs.length;
  assert.equal((await auto()).status,409);
  assert.equal(outputs.length,previous);
  const reviewed = (await invoice({preview:true})).review;
  await invoice({revision:reviewed.revision,reason:"Reviewed the listed shorts rate"});
  assert.equal((await auto()).ok,true,"matching staff exception allows a delivery reissue");
  roster=[{...sizes[0],quantity:11}];
  assert.equal((await auto()).status,409,"another quantity needs a new review");
  await update({...crew,localPricing:true,quotedTotalCents:null,invoiceUrl:null,fullInvoiceUrl:null});
  roster=pair;
  assert.equal((await auto()).totalCents,5000,"approved local rate");
  await update({localPricing:false,customJerseyCents:2400});
  assert.equal((await auto()).totalCents,4800,"negotiated rate");
  await update({customJerseyCents:null});
  assert.equal((await auto()).totalCents,5600,"routine order");
  console.log("Passed team invoice review, roster pricing, stale review, exception, access and privacy checks.");
}
const pg = new PGlite();
run(pg).catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>pg.close());
