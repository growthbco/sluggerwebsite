// Offline only. node --require tsx/cjs scripts/test-branding-invoice.cjs
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { generateDrizzleJson, generateMigration } = require("drizzle-kit/api");
const { drizzle } = require("drizzle-orm/pglite");
const { eq } = require("drizzle-orm");
const schema = require("../src/db/schema");
const { teamOrders, teamOrderRoster } = schema;
function mock(path, exports) {
  const file = require.resolve(path);
  require.cache[file] = { id:file, filename:file, loaded:true, exports };
}
async function run(pg) {
  const db = drizzle(pg);
  for (const ddl of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))) await pg.exec(ddl);
  const tasks=[], emails=[], handoffs=[], links=[], prices=[], descriptions=[];
  let credit=0, beforeCreate;
  global.fetch = () => { throw Error("Unexpected external request"); };
  const stripe = {
    products:{ create:async product => {descriptions.push(product.description);return {id:"item"+descriptions.length};} },
    prices:{ create:async price => {prices.push(price);return {id:String(prices.length-1)};} },
    paymentLinks:{
      list:()=>links.filter(l=>l.active),
      create:async data=>{
        if(beforeCreate){const invoke=beforeCreate;beforeCreate=undefined;await invoke();}
        const link={...data,id:"link"+links.length,url:"https://example.invalid/pay/"+links.length,active:true};
        links.push(link);
        return link;
      },
      update:async (id,fields)=>Object.assign(links.find(l=>l.id===id),fields),
    },
    checkout:{sessions:{list:async()=>({data:[]})}},
  };
  const noOp=()=>{};
  mock("@vercel/functions",{waitUntil:task=>tasks.push(task)});
  mock("../src/db",{getDb:()=>db,dbEnabled:()=>true});
  mock("../src/lib/stripe",{getStripe:()=>stripe,stripeEnabled:()=>true});
  mock("../src/lib/customers",{getCustomer:()=>({referralCreditCents:credit})});
  mock("../src/lib/admin-auth",{requireApiRole:async()=>({ok:true,session:{name:"Test"}})});
  mock("../src/lib/sms",{smsIfConsented:noOp});
  mock("../src/lib/discord",{postTeamOrderToDiscord:order=>handoffs.push(order),postDesignThreadUpdate:noOp});
  mock("../src/lib/discord-project-summary",{scheduleDiscordOrderSummaryRefresh:noOp,scheduleDiscordThreadSummaryRefresh:noOp});
  const { renderTeamOrderInvoice }=require("../src/lib/email");
  mock("../src/lib/email",{renderTeamOrderInvoice,emailTeamOrderInvoice:async content=>{
    emails.push({...content,html:renderTeamOrderInvoice(content).html});
    return true;
  }});
  require("node:module").registerHooks({resolve(spec,context,next){
    if(context.conditions.includes("import")){
      const substitute={
        "@/lib/stripe":"export const stripeEnabled=()=>true;",
        "@/lib/discord":"export function postDesignThreadUpdate(){}",
        "@/lib/discord-project-summary":"export function scheduleDiscordOrderSummaryRefresh(){}",
      }[spec];
      if(substitute)return {shortCircuit:true,url:"data:text/javascript,"+substitute};
    }
    return next(spec,context);
  }});
  const { POST: submit }=require("../src/app/api/team-order/[token]/submit/route");
  const { POST: manual }=require("../src/app/api/admin/team-order/invoice/route");
  const { sendTeamOrderInvoice: send,autoInvoiceOnSubmit }=require("../src/lib/team-order-invoicing");
  const {computeTeamOrderQuote}=require("../src/lib/team-order-pricing");
  const { getRoster, getById }=require("../src/lib/team-orders");
  const common = {teamName:"Sample",contactName:"Test",contactEmail:"sample@example.invalid",items:["jersey"],jerseyStyle:"Standard Crew Neck",jerseyMaterial:"mesh",localPickup:true,taxExempt:true,approvedDesignUrl:"https://example.invalid/proof.png",discordThreadId:"test"};
  const create=async(reference,attrs={},quantities=[6,6])=>{
    const [o]=await db.insert(teamOrders).values({...common,reference,manageToken:"test-"+reference,whiteLabel:true,...attrs}).returning();
    await db.insert(teamOrderRoster).values(quantities.map((quantity,i)=>({teamOrderId:o.id,size:"S",quantity,design:i?"Away":"Home"})));
    return o;
  };
  const update=(o,fields)=>db.update(teamOrders).set(fields).where(eq(teamOrders.id,o.id));
  const request=body=>new Request("https://example.invalid",{method:"POST",body:JSON.stringify(body)});
  const rosterSubmit=async(o,reviewedTotalCents,reviewedWhiteLabel)=>{
    const res=await submit(request({deliveryTermsAccepted:true,specConfirmed:true,reviewedTotalCents,reviewedWhiteLabel,rushShipping:o.rushShipping}),{params:Promise.resolve({token:o.manageToken})});
    await Promise.all(tasks.splice(0));
    return res;
  };
  const invoice=async(o,extra={})=>manual(request({teamOrderId:o.id,stage:"deposit",...extra}));
  const charged=l=>l.line_items.reduce((sum,line)=>sum+prices[Number(line.price)].unit_amount*line.quantity,0);
  const active=o=>links.filter(l=>l.active&&l.metadata.teamOrderId===o.id);
  const checkout=(order,stage)=>active(order).find(l=>l.metadata.stage===stage);
  const assertFee=(email,amount)=>{
    const lines=email.lines.filter(l=>l.label.startsWith("White-label"));
    assert.equal(lines.length,amount?1:0);
    assert.equal(lines[0]?.totalCents??0,amount);
    assert.equal((email.html.match(/remove all Slugger branding/g)??[]).length,amount?1:0);
    assert.equal(email.lines.reduce((sum,line)=>sum+line.totalCents,0),email.totalCents);
  };
  const small=await create("SMALL");
  assert.equal((await rosterSubmit(small,33600,true)).status,409);
  assert.equal((await rosterSubmit(small,38600,false)).status,409);
  assert.equal((await rosterSubmit(small,38600,undefined)).status,409);
  assert.equal(links.length,0);
  const success=await rosterSubmit(small,38600,true);
  assert.equal(success.status,200,await success.text());
  assert.equal(handoffs.at(-1).whiteLabel,true);
  const locked=await getById(small.id);
  assert.equal(locked.quotedTotalCents,38600);
  assert.equal(locked.specSnapshot.priceLines.at(-1).totalCents,5000);
  assert.equal(charged(checkout(small,"deposit")),19300);
  assert.equal(charged(checkout(small,"full")),38600);
  assertFee(emails.at(-1),5000);
  assert.equal(descriptions.filter(s=>s.includes("$50.00 for Slugger branding removal")).length,2);
  await autoInvoiceOnSubmit(small.id);
  assert.equal(active(small).length,2);
  const replacement=await send({teamOrderId:small.id,stage:"deposit",changeDelivery:true});
  assert.equal(replacement.totalCents,38600);
  assert.equal(active(small).length,2);
  assertFee(emails.at(-1),5000);
  await update(small,{depositPaidAt:new Date()});
  await db.insert(teamOrderRoster).values({teamOrderId:small.id,size:"L",quantity:22,filledBy:"addon"});
  assert.equal(computeTeamOrderQuote(small,await getRoster(small.id)).totalCents,38600);
  const final=await send({teamOrderId:small.id,stage:"balance"});
  assert.equal(final.dueCents,19300);
  assert.equal(charged(checkout(small,"balance"))+charged(checkout(small,"deposit")),38600);
  assert.equal(emails.at(-1).lines.length,0);
  await update(small,{invoicePaidAt:new Date()});
  assert.equal((await send({teamOrderId:small.id,stage:"balance"})).status,409);
  const standard=await create("REGULAR",{whiteLabel:false});
  assert.equal((await rosterSubmit(standard,33600,undefined)).status,200);
  assertFee(emails.at(-1),0);
  assert.equal(charged(checkout(standard,"deposit")),16800);
  assert(!("orderBrandingFeeCents" in checkout(standard,"full").metadata));

  // 30 pieces, negotiated pricing and a store credit. Only the optional full
  // payment redeems the credit. The customer never pays it on both links.
  const large=await create("LARGE",{customJerseyCents:2400},[11,19]);
  credit=300;
  const {review}=await (await invoice(large,{preview:true})).json();
  assert.equal(review.brandingFeeCents,7500);
  assert.equal(review.dueCents,39750);
  assert.equal(review.fullPaymentCents,79200);
  assert.equal((await invoice(large,{revision:review.revision,reason:"Approved rate"})).status,200);
  assert.equal(charged(checkout(large,"full")),79200);
  assert.equal(charged(checkout(large,"deposit")),39750);
  assertFee(emails.at(-1),7500);
  credit=0;
  const rush=await create("RUSH",{rushShipping:true,taxExempt:false},[21]);
  assert.equal((await rosterSubmit(rush,74050,true)).status,200);
  assert.equal(active(rush).length,1);
  assert.equal(charged(checkout(rush,"full")),74050+Math.round(74050*.07));
  assertFee(emails.at(-1),5250);
  const mixed=computeTeamOrderQuote({...large,items:["jersey","shorts"]},[{sizes:{jersey:"M",shorts:"S"},quantity:13}]);
  assert.equal(mixed.pieces,26);
  assert.equal(mixed.lines.at(-1).totalCents,6500);
  assert.equal(mixed.lines.length,3);

  // Stale approval and simultaneous editing both fail before any email.
  const stale=await create("STALE",{specSnapshot:locked.specSnapshot,whiteLabel:false});
  const messages=emails.length;
  assert.equal((await send({teamOrderId:stale.id,stage:"deposit"})).status,409);
  assert.equal(active(stale).length,0);
  const race=await create("RACE");
  beforeCreate=()=>update(race,{whiteLabel:false});
  assert.equal((await send({teamOrderId:race.id,stage:"deposit"})).status,409);
  assert.equal(active(race).length,0);
  assert.equal((await getById(race.id)).invoiceUrl,null);
  assert.equal(emails.length,messages);
  console.log("PASS roster confirmation, $50 minimum, $75 on 30 pieces, regular & Rush billing, bundled items, paid add-ons, credits, Stripe totals, invoice email, retries, balance and stale choices");
}
const pg=new PGlite();
run(pg).catch(err=>{console.error(err); process.exitCode=1;}).finally(()=>pg.close());
