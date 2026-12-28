import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./load-module";
import * as items from "../src/lib/order-items";
import * as pricing from "../src/lib/pricing";
import type { StoreItem } from "../src/lib/team-stores";

const product = (key: string, sizes = [...items.APPAREL_SIZES]): StoreItem => ({
  key, sizes, priceCents: 4150, label: key, weightOz: 14,
  designs: [{ label: "Home", image: "/home.png" }],
});

// Exercise the real token and slug read paths without accessing a database.
function fixture(snapshot: StoreItem[]) {
  const store = { id: "test", name: "Test", storeItems: snapshot, taxExempt: true, storeActive: true };
  const catalog = loadModule<typeof import("../src/lib/team-stores")>("src/lib/team-stores.ts", {
    "@/lib/order-items": items, "@/lib/pricing": pricing,
    "@/db/schema": { teams: { storeToken: "token", slug: "slug" } },
    "drizzle-orm": { eq: (field: string, input: string) => field === input },
    "@/db": { getDb: () => ({
      select: () => ({ from: () => ({ where: (matches: boolean) => ({ limit: () => matches ? [store] : [] }) }) }),
    }) },
  });
  return catalog;
}

test("both handles upgrade only stock pants sizes, preserving saved terms and custom lists", async () => {
  const stock = [product("knickers"), product("baseball_pants"), product("long_pants")];
  const unchanged = [
    product("microfiber_pants"), product("shorts"), product("knickers", ["S", "M"]),
    product("baseball_pants", [...items.APPAREL_SIZES].reverse()), product("knickers", [...items.KNICKER_SIZES]),
  ];
  const snapshot = [...stock, ...unchanged];
  const before = structuredClone(snapshot);
  const catalog = fixture(snapshot);
  for (const handle of ["token", "SLUG"]) {
    const resolved = await catalog.getStoreByHandle(handle);
    assert.deepEqual(resolved?.storeItems, [
      { ...stock[0], sizes: items.KNICKER_SIZES },
      { ...stock[1], sizes: items.LONG_PANTS_SIZES },
      { ...stock[2], sizes: items.LONG_PANTS_SIZES },
      ...unchanged,
    ]);
  }
  assert.deepEqual(snapshot, before);
  assert.equal(await catalog.getStoreByHandle("missing"), null);
});

type Session = { line_items: { price_data: { product_data: { name: string }, unit_amount: number } }[] };
for (const path of ["checkout", "add-checkout"]) {
  test(path + " refuses stale or partial baskets before Stripe and preserves valid sizes", async () => {
    const order = { id: "paid", teamId: "test", type: "team_store", shippingCents: 0 };
    const db = { select: () => ({ from: (table: string) => ({
      where: () => table === "orders" ? { limit: () => [order] } : [],
    }) }) };
    const sessions: Session[] = [];
    const catalog = fixture([product("knickers"), product("baseball_pants"), product("long_pants", ["Special"])]);
    const route = loadModule<typeof import("../src/app/api/store/[token]/checkout/route")>(
      "src/app/api/store/[token]/" + path + "/route.ts", {
        "@/db": { dbEnabled: () => true, getDb: () => db },
        "@/db/schema": { orders: "orders", orderItems: "items" },
        "drizzle-orm": { eq: () => true, sql: () => true },
        "@/lib/team-stores": catalog, "@/lib/pricing": pricing,
        "@/lib/stripe": { stripeEnabled: () => true, getStripe: () => ({
          checkout: { sessions: { create: async (s: Session) => { sessions.push(s); return { url: "https://test.invalid" }; } } },
        }) },
        "@/lib/referral-cookie": { refCodeFromCookie: async () => null },
        "@/lib/attribution": { attributionFromCookie: async () => null },
        "@/lib/operational-events": { recordOperationalFailure: () => assert.fail("unexpected checkout failure") },
        "@/lib/shipping-protection": { shippingProtectionCents: () => 0 },
      },
    );
    const post = (lines: unknown[]) => route.POST(new Request("https://test.invalid", {
      method: "POST", body: JSON.stringify({ items: lines, pickup: true, addToRef: "PAID" }),
    }), { params: Promise.resolve({ token: "token" }) });
    const valid = { key: "knickers", quantity: 1, size: "Youth XXS" };
    for (const invalid of [
      { ...valid, size: "3X-Large" }, { ...valid, size: "" }, { ...valid, size: undefined },
      { ...valid, key: "long_pants" }, { ...valid, key: "removed" }, null,
    ]) {
      const result = await post([valid, invalid]);
      assert.equal(result.status, 400);
      assert.match((await result.json()).error, /refresh/i);
    }
    assert.equal(sessions.length, 0);
    const response = await post([valid, { ...valid, key: "baseball_pants", size: "5X-Large" },
      { ...valid, key: "long_pants", size: "Special" }]);
    assert.equal(response.status, 200);
    assert.equal(sessions.length, 1);
    const lines = sessions[0].line_items;
    assert.deepEqual(lines.map(l => l.price_data.product_data.name), [
      "knickers - Home - Youth XXS", "baseball_pants - Home - 5X-Large", "long_pants - Home - Special",
    ]);
    assert.ok(lines.every(l => l.price_data.unit_amount === 4150));
  });
}
