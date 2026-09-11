/** Offline tests only: no credentials, database, Stripe, or real Discord calls. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { postTeamOrderPaidToDiscord, postTeamOrderToDiscord } from "../src/lib/discord";
import { resolveTeamOrderInvoicePickup, shouldChargeAdditionalTeamOrderShipping } from "../src/lib/team-order-shipping";
import {
  buildTeamOrderDiscordShippingField,
  buildTeamOrderDiscordTimingFields,
  getAddonDiscordDelivery,
  getCheckoutLocalPickup,
  getCheckoutShippingAddress,
  isTeamOrderDiscordShippingConfirmed,
  type TeamOrderDiscordDelivery,
} from "../src/lib/team-order-discord-shipping";

const shipping = {
  name: "  Shipping Recipient  ",
  address: { line1: "123 Example Road", line2: "Unit 7", city: "Example City", state: "FL", postal_code: "32000", country: "us" },
};
const billing = {
  name: "Different Billing Person",
  address: { line1: "999 Billing Street", city: "Billing City", state: "CA", postal_code: "90000", country: "US" },
};
const modernSession = { id: "cs_test_modern", collected_information: { shipping_details: shipping }, customer_details: billing };
const legacySession = { id: "cs_test_legacy", shipping_details: shipping, customer_details: billing };
const modern = getCheckoutShippingAddress(modernSession)!;
const legacy = getCheckoutShippingAddress(legacySession)!;
assert.equal(modern.name, "Shipping Recipient");
assert.equal(modern.confirmationSource, "stripe_checkout_shipping");
assert.equal(modern.checkoutSessionId, modernSession.id);
assert.equal(modern.country, "US");
assert.equal(legacy.name, modern.name);
assert.equal(legacy.line1, modern.line1);
assert.equal(legacy.checkoutSessionId, legacySession.id);
assert.equal(getCheckoutShippingAddress({ id: "cs_test_billing", ...{ customer_details: billing } }), undefined);
assert.equal(getCheckoutShippingAddress({ id: "cs_test_none" }), undefined);
assert.equal(getCheckoutShippingAddress({ ...legacySession, collected_information: modernSession.collected_information })?.name, "Shipping Recipient");
assert.equal(getCheckoutShippingAddress({ ...legacySession, collected_information: { shipping_details: { name: "New recipient" } } })?.line1, undefined,
  "Incomplete newer shipping details must not borrow a legacy address");
assert.equal(getCheckoutShippingAddress({ ...modernSession, collected_information: { shipping_details: { ...shipping, name: null } } })?.name, undefined,
  "Do not substitute the billing/customer name for a missing shipping recipient");
assert.equal(getCheckoutLocalPickup({ metadata: { deliveryMethod: "pickup" } }), true);
assert.equal(getCheckoutLocalPickup({ metadata: { deliveryMethod: "direct" } }), false);
for (const metadata of [undefined, null, {}, { deliveryMethod: "other" }, { stage: "deposit", ship: "pickup" }]) {
  assert.equal(getCheckoutLocalPickup({ metadata }), undefined, "Missing, invalid, and old placeholder metadata cannot change the delivery method");
}
for (const rushShipping of [true, false]) {
  for (const localPickup of [true, false]) {
    assert.equal(resolveTeamOrderInvoicePickup({ stage: "deposit", localPickup, ship: "pickup" }), localPickup,
      "The deposit button's pickup placeholder must not change the actual order delivery method");
    assert.equal(resolveTeamOrderInvoicePickup({ stage: "deposit", localPickup, ship: "auto" }), localPickup);
    assert.equal(resolveTeamOrderInvoicePickup({ stage: "balance", localPickup }), localPickup);
    assert.equal(resolveTeamOrderInvoicePickup({ stage: "balance", localPickup, ship: "invalid" as "auto" }), localPickup,
      "Unvalidated JSON must not switch a saved delivery method");
    const depositPickup = resolveTeamOrderInvoicePickup({ stage: "deposit", localPickup, ship: "pickup" });
    assert.equal(shouldChargeAdditionalTeamOrderShipping({ rushShipping, localPickup: depositPickup }), !rushShipping && !localPickup,
      "Deposit placeholder must not suppress Standard pay-in-full shipping or add shipping to Rush");
    for (const ship of ["pickup", "auto"] as const) {
      const selected = resolveTeamOrderInvoicePickup({ stage: "balance", localPickup, ship });
      assert.equal(selected, ship === "pickup", "Validated balance override applies in either direction");
      assert.equal(shouldChargeAdditionalTeamOrderShipping({ rushShipping, localPickup: selected }), !rushShipping && !selected,
        "Rush shipping stays included; Standard shipping remains chargeable only for direct delivery");
      const metadata = { deliveryMethod: selected ? "pickup" : "direct" };
      assert.equal(getCheckoutLocalPickup({ metadata }), selected, "Invoice and webhook agree on the chosen delivery method");
    }
  }
}

const confirmed: TeamOrderDiscordDelivery = { localPickup: false, rushShipping: true, shippingAddress: modern };
assert.equal(isTeamOrderDiscordShippingConfirmed(confirmed), true);
const confirmedField = buildTeamOrderDiscordShippingField(confirmed);
assert.equal(confirmedField.inline, false);
assert.match(confirmedField.value, /Direct shipping is included with Rush/);
assert.match(confirmedField.value, /Shipping Recipient\n123 Example Road\nUnit 7\nExample City, FL 32000\nUS/);
assert.match(confirmedField.value, /Use the latest order shipping details before buying a label/);
assert.doesNotMatch(confirmedField.value, /Different Billing Person|Billing Street/);
assert.doesNotMatch(buildTeamOrderDiscordShippingField({ ...confirmed, rushShipping: false }).value, /included with Rush/);
assert.equal(buildTeamOrderDiscordShippingField({ ...confirmed, shippingAddress: { ...modern, line2: undefined } }).value.includes("\n\nExample City"), false);

for (const shippingAddress of [
  undefined,
  null,
  { ...modern, confirmationSource: undefined },
  { ...modern, checkoutSessionId: undefined },
  ...["name", "line1", "city", "state", "postalCode", "country"].map((key) => ({ ...modern, [key]: " " })),
  { ...modern, line1: "a".repeat(1000) },
]) {
  const delivery = { ...confirmed, shippingAddress };
  assert.equal(isTeamOrderDiscordShippingConfirmed(delivery), false);
  const warning = buildTeamOrderDiscordShippingField(delivery);
  assert.match(warning.value, /DO NOT SHIP/);
  assert.doesNotMatch(warning.value, /123 Example Road/, "Unconfirmed or partial destinations are not shipping instructions");
}
const pickup = buildTeamOrderDiscordShippingField({ ...confirmed, localPickup: true });
assert.match(pickup.name, /local pickup/);
assert.doesNotMatch(JSON.stringify(pickup), /Shipping Recipient|Example Road|Rush/);
assert.equal(isTeamOrderDiscordShippingConfirmed({ ...confirmed, localPickup: true }), false);
assert.match(buildTeamOrderDiscordShippingField({ shippingAddress: modern }).value, /Delivery method is not confirmed.*DO NOT SHIP/);

const balanceSession = { id: "cs_test_balance", customer_details: billing };
const savedAfterBalance = getCheckoutShippingAddress(balanceSession) ?? modern;
assert.equal(savedAfterBalance, modern, "A balance payment without shipping must retain the saved confirmed destination");
assert.equal(isTeamOrderDiscordShippingConfirmed({ ...confirmed, shippingAddress: savedAfterBalance }), true);

const separateAddon = getAddonDiscordDelivery({ ...modernSession, shipping_cost: { shipping_rate: "shr_test_paid", amount_total: 1800 } }, confirmed);
assert.equal(separateAddon.localPickup, false);
assert.equal(separateAddon.rushShipping, false, "Separate add-on postage is not covered merely because the original order was Rush");
assert.equal(separateAddon.shippingAddress?.checkoutSessionId, modernSession.id);
assert.doesNotMatch(buildTeamOrderDiscordShippingField(separateAddon).value, /included with Rush/);
const addonPickup = getAddonDiscordDelivery({ ...modernSession, shipping_cost: { shipping_rate: "shr_test_pickup", amount_total: 0 } }, confirmed);
assert.deepEqual(addonPickup, { localPickup: true });
const addonMissingAddress = getAddonDiscordDelivery({ id: "cs_test_addon_no_address", shipping_cost: { shipping_rate: "shr_test_paid", amount_total: 1800 } }, confirmed);
assert.equal(addonMissingAddress.shippingAddress, undefined, "Separate add-ons cannot borrow the original order's destination");
assert.match(buildTeamOrderDiscordShippingField(addonMissingAddress).value, /DO NOT SHIP/);
assert.deepEqual(getAddonDiscordDelivery(balanceSession, confirmed), confirmed, "Combined add-ons use the original confirmed delivery instructions");
assert.deepEqual(getAddonDiscordDelivery(modernSession, confirmed), {}, "Address collection alone cannot confirm separate add-on shipping versus pickup");

const dates = buildTeamOrderDiscordTimingFields({ requestedInHandAt: new Date("2026-09-18T00:00:00.000Z"), promisedInHandAt: "2026-09-19" });
assert.match(dates[0].value, /Sep 18, 2026/);
assert.match(dates[0].value, /not a promised date/);
assert.equal(dates[1].value, "Sep 19, 2026");
assert.equal(buildTeamOrderDiscordTimingFields({}).length, 1);
assert.match(buildTeamOrderDiscordTimingFields({})[0].value, /Not provided/);
assert.match(buildTeamOrderDiscordTimingFields({ requestedInHandAt: "invalid" })[0].value, /Not provided/);

type PostedMessage = { embeds: Array<{ description?: string; fields?: Array<{ name: string; value: string; inline?: boolean }> }> };
async function verifyNotificationPayloads() {
  const oldFetch = globalThis.fetch;
  const oldWebhook = process.env.DISCORD_DESIGN_REQUESTS_WEBHOOK_URL;
  const oldForum = process.env.DISCORD_DESIGN_REQUESTS_FORUM;
  const oldDatabase = process.env.DATABASE_URL;
  const posts: Array<{ url: string; body: PostedMessage }> = [];
  process.env.DISCORD_DESIGN_REQUESTS_WEBHOOK_URL = "https://example.invalid/test-only-webhook";
  process.env.DISCORD_DESIGN_REQUESTS_FORUM = "true";
  delete process.env.DATABASE_URL;
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    assert.match(url, /^https:\/\/example\.invalid\/test-only-webhook/);
    assert.equal(init?.method, "POST");
    posts.push({ url, body: JSON.parse(String(init?.body)) });
    return new URL(url).searchParams.has("wait") ? Response.json({ channel_id: "test-fallback-thread" }) : new Response(null, { status: 204 });
  }) as typeof fetch;
  try {
    const base = { reference: "TO-TEST", teamName: "TEST ONLY", totalCents: 21614, designThreadId: "test-existing-thread", stage: "balance" as const };
    const roster = { items: ["jersey"], roster: [{ name: "Player", number: "7", sizes: { jersey: "L" } }] };
    assert.equal(await postTeamOrderPaidToDiscord({ ...base, delivery: confirmed, finalRoster: roster, requestedInHandAt: "2026-09-18" }), true);
    const paid = posts[0];
    assert.match(paid.url, /thread_id=test-existing-thread/);
    assert.match(paid.body.embeds[0].description!, /Balance received:.*216\.14.*Verify the approved proof/);
    assert.doesNotMatch(paid.body.embeds[0].description!, /Clear to ship|Clear to START/);
    assert.ok(paid.body.embeds[0].fields!.some((field) => /Final roster snapshot.*customer edits locked/.test(field.name)));
    assert.match(posts.flatMap((post) => post.body.embeds).map((embed) => embed.description ?? "").join("\n"), /Player.*#7/);
    assert.match(paid.body.embeds[0].fields![0].value, /Shipping Recipient\n123 Example Road/);
    assert.match(paid.body.embeds[0].fields![1].value, /Sep 18, 2026/);

    for (const delivery of [
      { ...confirmed, shippingAddress: undefined },
      { ...confirmed, shippingAddress: { ...modern, name: undefined } },
      { ...confirmed, shippingAddress: { ...modern, confirmationSource: undefined } },
    ]) {
      await postTeamOrderPaidToDiscord({ ...base, delivery });
      const body = posts.at(-1)!.body;
      assert.doesNotMatch(body.embeds[0].description!, /Clear to ship/);
      assert.match(body.embeds[0].fields![0].value, /DO NOT SHIP/);
      assert.match(body.embeds[0].fields![1].value, /Not provided/);
    }

    await postTeamOrderPaidToDiscord({ ...base, delivery: { ...confirmed, localPickup: true } });
    const pickupBody = posts.at(-1)!.body;
    assert.match(JSON.stringify(pickupBody), /local pickup/);
    assert.doesNotMatch(JSON.stringify(pickupBody), /Shipping Recipient|Example Road|Clear to ship/);

    await postTeamOrderPaidToDiscord({ ...base, designThreadId: null, delivery: confirmed });
    const fallback = posts.at(-1)!.body;
    assert.doesNotMatch(JSON.stringify(fallback), /Shipping Recipient|Example Road|Clear to ship/);
    assert.match(fallback.embeds[0].fields![0].value, /DO NOT SHIP/);

    await postTeamOrderPaidToDiscord({ ...base, stage: "deposit", delivery: confirmed });
    assert.match(posts.at(-1)!.body.embeds[0].description!, /Deposit received:.*Verify the approved proof/);
    assert.doesNotMatch(posts.at(-1)!.body.embeds[0].description!, /Clear to START|Clear to ship/);
    assert.match(posts.at(-1)!.body.embeds[0].fields![0].value, /Shipping Recipient/);

    await postTeamOrderPaidToDiscord({ ...base, delivery: separateAddon, details: "Goods $100 + shipping $18 = $118" });
    assert.match(posts.at(-1)!.body.embeds[0].fields!.find((field) => field.name === "Payment details")!.value, /shipping \$18/);
    assert.doesNotMatch(JSON.stringify(posts.at(-1)!.body), /included with Rush/);

    posts.length = 0;
    await postTeamOrderToDiscord({ reference: base.reference, teamName: base.teamName, contactName: billing.name, ...roster, localPickup: false, requestedInHandAt: "2026-09-18", promisedInHandAt: "2026-09-19" }, { designThreadId: base.designThreadId });
    const initial = posts[0].body;
    assert.match(initial.embeds[0].fields!.find((field) => field.name === "Delivery")!.value, /Direct shipping/);
    assert.match(initial.embeds[0].fields!.find((field) => field.name.includes("Customer requested"))!.value, /Sep 18, 2026/);
    assert.equal(initial.embeds[0].fields!.find((field) => field.name.includes("Promised in-hand"))!.value, "Sep 19, 2026");
    assert.doesNotMatch(JSON.stringify(initial), /Different Billing Person|Shipping Recipient|Example Road/);
  } finally {
    globalThis.fetch = oldFetch;
    if (oldWebhook === undefined) delete process.env.DISCORD_DESIGN_REQUESTS_WEBHOOK_URL;
    else process.env.DISCORD_DESIGN_REQUESTS_WEBHOOK_URL = oldWebhook;
    if (oldForum === undefined) delete process.env.DISCORD_DESIGN_REQUESTS_FORUM;
    else process.env.DISCORD_DESIGN_REQUESTS_FORUM = oldForum;
    if (oldDatabase === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = oldDatabase;
  }
}

// Keep the extraction -> saved JSON -> notifier integration intact without
// importing the live webhook, which has payment/database side effects.
const webhook = readFileSync(new URL("../src/app/api/stripe/webhook/route.ts", import.meta.url), "utf8");
const invoiceBranch = webhook.slice(webhook.indexOf('session.metadata?.kind === "team_order_invoice"'), webhook.indexOf('// Confirm payment to the customer'));
assert.match(invoiceBranch, /const shippingAddress = getCheckoutShippingAddress\(session\)/);
assert.match(invoiceBranch, /const addressPatch = shippingAddress \? \{ shippingAddress \} : \{\}/);
assert.match(invoiceBranch, /const checkoutLocalPickup = getCheckoutLocalPickup\(session\)/);
assert.match(invoiceBranch, /const deliveryPatch = checkoutLocalPickup === undefined \? \{\} : \{ localPickup: checkoutLocalPickup \}/);
assert.equal((invoiceBranch.match(/\.\.\.deliveryPatch/g) ?? []).length, 2, "Both deposit and full/balance paths retain the confirmed fulfillment method");
assert.doesNotMatch(invoiceBranch, /customer_details\?\.address|contactName/);
assert.match(invoiceBranch, /shippingAddress: teamOrders\.shippingAddress/);
assert.match(invoiceBranch, /delivery: \{\s*localPickup: row\.localPickup,\s*rushShipping: row\.rushShipping,\s*shippingAddress: row\.shippingAddress/);
assert.match(invoiceBranch, /requestedInHandAt: row\.requestedInHandAt \?\? design\?\.neededBy/);
assert.match(invoiceBranch, /promisedInHandAt: row\.promisedInHandAt/);
assert.match(webhook, /delivery: getAddonDiscordDelivery\(session, result\.order\)/);
const invoicing = readFileSync(new URL("../src/lib/team-order-invoicing.ts", import.meta.url), "utf8");
assert.match(invoicing, /const needsAddress = !order\.localPickup && !isTeamOrderDiscordShippingConfirmed\(order\)/,
  "New direct-shipping links must collect a shipping recipient for legacy address-only orders");
assert.match(invoicing, /needsAddress \? \{ shipping_address_collection:/);
assert.match(invoicing, /resolveTeamOrderInvoicePickup\(/);
assert.match(invoicing, /const chargeAdditionalShipping = shouldChargeAdditionalTeamOrderShipping\(\{\s*rushShipping: order\.rushShipping,\s*localPickup: order\.localPickup,\s*\}\)/,
  "Shipping charges must use resolved delivery, not the raw deposit-modal placeholder");
assert.match(invoicing, /deliveryMethod: order\.localPickup \? "pickup" : "direct"/);
assert.match(invoicing, /balanceInvoiceUrl: link\.url, shippingChargedCents: shipCents, localPickup: order\.localPickup/);
const staffPayment = readFileSync(new URL("../src/app/api/admin/team-order/record-payment/route.ts", import.meta.url), "utf8");
assert.match(staffPayment, /shippingAddress: order\.shippingAddress/);
assert.match(staffPayment, /requestedInHandAt: order\.requestedInHandAt \?\? linkedDesign\?\.neededBy/);
for (const path of [
  "../src/app/api/team-order/route.ts",
  "../src/app/api/team-order/[token]/submit/route.ts",
  "../src/app/api/admin/team-order/link-design/route.ts",
]) {
  const initialCall = readFileSync(new URL(path, import.meta.url), "utf8");
  assert.match(initialCall, /requestedInHandAt: .*requestedInHandAt \?\?.*neededBy/);
  assert.match(initialCall, /promisedInHandAt: .*promisedInHandAt/);
}

verifyNotificationPayloads().then(() => {
  console.log("Passed offline team-order shipping extraction, safety, addon delivery, date, webhook integration contract, and mocked Discord payload tests.");
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
