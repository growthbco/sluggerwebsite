import { test } from "node:test";
import assert from "node:assert/strict";
import { analyticsPayment } from "../src/lib/analytics-payment";
import { loadModule } from "./load-module";

const paid = {
  id: "cs_live_mockedCheckoutId1234", livemode: true, status: "complete",
  payment_status: "paid", amount_total: 10503, currency: "usd",
  metadata: { kind: "team_order_invoice", stage: "balance", teamName: "Private team" },
};

test("a paid checkout reports the charge and stage without buyer details or session ID", () => {
  const data = analyticsPayment(paid);
  assert.ok(data);
  assert.match(data.transaction_id, /^[a-f0-9]{32}$/);
  assert.deepEqual(data, {
    transaction_id: data.transaction_id, payment_stage: "balance",
    order_type: "team_order_invoice", currency: "USD", value: 105.03,
  });
  assert.deepEqual(analyticsPayment(paid), data);
  assert.notEqual(analyticsPayment({ ...paid, id: paid.id + "2" })?.transaction_id, data.transaction_id);
  for (const orderType of ["shop", "team_store", "store_order_add"]) {
    assert.equal(analyticsPayment({ ...paid, metadata: { orderType } })?.order_type, orderType);
  }
  for (const kind of ["team_order_addon", "custom_invoice"]) {
    assert.equal(analyticsPayment({ ...paid, metadata: { kind } })?.order_type, kind);
  }
});

test("unpaid, unsupported, test and incomplete sessions produce no conversion", () => {
  for (const patch of [
    { payment_status: "unpaid" }, { status: "open" }, { livemode: false },
    { amount_total: 0 }, { amount_total: null }, { amount_total: 12.5 },
    { currency: "eur" }, { metadata: null }, { metadata: { kind: "unknown" } },
  ]) assert.equal(analyticsPayment({ ...paid, ...patch }), null);
});

test("the payment endpoint requires an allowed origin and verifies the session with Stripe", async () => {
  const lookups: string[] = [];
  const { POST } = loadModule<{ POST: (req: Request) => Promise<Response> }>(
    "src/app/api/analytics/payment/route.ts", {
      "@/lib/stripe": { getStripe: () => ({ checkout: { sessions: {
        retrieve: async (id: string) => { lookups.push(id); return paid; },
      } } }) },
      "@/lib/analytics-payment": { analyticsPayment },
    });
  const site = "https://sluggerathletics.com";
  const send = (origin: string, sessionId: string) => POST(new Request(site + "/api/analytics/payment", {
    method: "POST", headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ sessionId, amount_total: 9999 }),
  }));
  assert.equal((await send("https://example.org", paid.id)).status, 403);
  assert.equal((await send(site, "cs_test_bad")).status, 400);
  assert.deepEqual(lookups, []);
  const res = await send(site, paid.id);
  assert.deepEqual(lookups, [paid.id]);
  assert.equal(res.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(await res.json(), { payment: analyticsPayment(paid) });
});
