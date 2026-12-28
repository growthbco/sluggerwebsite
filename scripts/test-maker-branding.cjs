// node --require tsx/cjs scripts/test-maker-branding.cjs
// In-memory Postgres and fake transports only. The two intake handlers, persisted
// approval, notifications, order provisioning and quote calculation are real.
/* eslint-disable @typescript-eslint/no-require-imports */
// The intake loads the order helper with a dynamic import.
require("tsx/esm/api").register();
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { drizzle } = require("drizzle-orm/pglite");
const { getTableColumns, getTableName } = require("drizzle-orm");
const { designRequests, teamOrders } = require("../src/db/schema");
const { BRANDING_PRICE, BRANDING_CONSENT_VERSION, brandingConsent } = require("../src/lib/branding-choice");
const { AI_CONCEPT_CONSENT_VERSION } = require("../src/lib/ai-concept-handoff");
const { computeTeamOrderQuote } = require("../src/lib/team-order-pricing");
const MASTER = "https://images.invalid/clean.png";
const SITE = "https://app.invalid";
const HOOK = "https://notify.invalid/mock";
const EMAIL = "qa@example.invalid";
const pending = [], messages = [], emails = [];
function mock(path, exports) {
  const filename = require.resolve(path);
  require.cache[filename] = { id:filename, filename, loaded:true, exports };
}
async function test(pg) {
  const db = drizzle(pg);
  for (const table of [designRequests, teamOrders]) {
    const columns = Object.values(getTableColumns(table)).map(c =>
      '"' + c.name + '" ' + (c.enumValues ? 'text' : c.getSQLType()) +
      (c.name === "id" ? " primary key default gen_random_uuid()" : c.name === "white_label" ? " not null default false" : ""));
    await pg.exec("create table " + getTableName(table) + " (" + columns.join(",") + ")");
  }
  global.fetch = async (url, init) => {
    if (url === MASTER) return new Response("mock-image");
    if (url === "https://api.brevo.com/v3/smtp/email") {
      emails.push(JSON.parse(init.body));
      return Response.json({ok:true});
    }
    if (url.startsWith(HOOK + "?")) {
      messages.push(JSON.parse(init.body));
      return Response.json({channel_id:"test-thread", id:"mock-id"});
    }
    throw Error("No network allowed");
  };
  Object.assign(process.env, {
    NEXT_PUBLIC_SITE_URL:SITE, DESIGN_LAB_PUBLIC:"true",
    BREVO_API_KEY:"test", DISCORD_DESIGN_REQUESTS_WEBHOOK_URL:HOOK, CONTACT_TO_EMAIL:"staff@example.invalid",
  });
  mock("../src/db", { getDb: () => db, dbEnabled: () => true });
  mock("../src/lib/design-lab", { decryptCleanUrl: token => token === "verified" ? MASTER : null });
  mock("../src/lib/attribution", { attributionFromCookie: async () => "Maker test", designAttributionFromCookie: async ai => ai ? "AI Design Lab · Maker test" : "Maker test" });
  mock("../src/lib/referral-cookie", { refCodeFromCookie: async () => null });
  mock("../src/lib/admin-auth", { isAdmin: async () => false });
  mock("../src/lib/discord-project-summary", { scheduleDiscordThreadSummaryRefresh: () => {} });
  mock("../src/lib/jersey-image", { watermarkImage: async () => "c3RhbXA=" });
  mock("../src/lib/design-lab-assets", { extractAsset: async () => "c2hlZXQ=", SHEET_LABELS:{}, SHEET_PROMPTS:{} });
  mock("@vercel/functions", { waitUntil: p => pending.push(p) });
  mock("@vercel/blob", { put: async name => ({url:"https://assets.invalid/" + name}) });
  const submit = require("../src/app/api/design-lab/submit/route").POST;
  for (const whiteLabel of [true, false]) {
    emails.length = messages.length = pending.length = 0;
    await db.delete(teamOrders);
    await db.delete(designRequests);
    const result = await submit(new Request(SITE + "/api/design-lab/submit", {
      method: "POST", body: JSON.stringify({
        teamName:"QA Comets", contactName:"Coach", contactEmail:EMAIL, sport:"baseball",
        product:"jersey", style:"Full Button", estimatedPieces:"8",
        decision:"approve", consentVersion:AI_CONCEPT_CONSENT_VERSION, cleanToken:"verified",
        whiteLabel, brandingConsentVersion:BRANDING_CONSENT_VERSION, feeCents:1, quantity:1,
      }),
    }));
    await Promise.all(pending);
    const response = await result.json();
    assert.equal(result.status,200,JSON.stringify(response));
    assert.equal(response.whiteLabel,whiteLabel);
    assert.equal(response.appearanceApproved,true);
    const [design] = await db.select().from(designRequests);
    const [order] = await db.select().from(teamOrders);
    assert.equal(design.whiteLabel,whiteLabel);
    assert.equal(order.whiteLabel,whiteLabel);
    assert.equal(order.designRequestId,design.id);
    assert.equal(order.status,"collecting");
    assert.equal(order.discordThreadId,"test-thread");
    assert.equal(order.invoicePaidAt,null);
    assert.equal(order.invoiceUrl,null);
    assert.equal(design.estimatedPieces,"8");
    assert.equal(design.source,"AI Design Lab · Maker test");
    assert.ok(design.messages[0].text.includes(brandingConsent(whiteLabel)));
    assert.ok(design.messages[0].text.includes(BRANDING_CONSENT_VERSION));
    for (const [quantity,fee] of [[1,5000],[12,5000],[20,5000],[21,5250],[30,7500]]) {
      const quote = computeTeamOrderQuote(order,[{quantity,sizes:{jersey:"M"}}]);
      assert.equal(quote.pieces,quantity);
      assert.deepEqual(quote.lines.filter(row => /brand|white.label/i.test(row.label)).map(row => row.totalCents),whiteLabel?[fee]:[]);
    }
    assert.equal(emails.length,2);
    assert.equal(messages.length,2);
    const customerMail = emails.find(e => e.to[0].email === EMAIL).htmlContent;
    const staffMail = emails.find(e => e.to[0].email !== EMAIL).htmlContent;
    assert.equal(customerMail.includes(BRANDING_PRICE),whiteLabel);
    assert.equal(customerMail.includes("remove the SA logo"),whiteLabel);
    for (const body of [...messages.map(m => JSON.stringify(m)), staffMail]) {
      assert.equal(body.includes("Omit the SA logo"),whiteLabel);
      if (whiteLabel) assert.doesNotMatch(body,/apply official branding|verify official SA logo/i);
    }
  }
  console.log("PASS AI maker approvals, both branding choices, stored consent, linked order, email and Discord wording, fees from final quantities 1/12/20/21/30");
}
const pg = new PGlite();
test(pg).catch(error => { console.error(error);process.exitCode=1; }).finally(()=>pg.close());
