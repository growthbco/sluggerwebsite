/** Offline regression tests. The module loader rejects every dependency that
 * is not explicitly mocked; no database, notifications, or network is used. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";
import * as names from "../src/lib/name-placement";

function loadSource(path: string, dependencies: Record<string, unknown>): Record<string, (...args: any[]) => any> {
  const source = readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const evaluated = { exports: {} };
  runInNewContext(compiled, {
    module: evaluated, exports: evaluated.exports, console,
    require(name: string) {
      assert.ok(Object.hasOwn(dependencies, name), `Unmocked dependency: ${name}`);
      return dependencies[name];
    },
  });
  return evaluated.exports;
}

const fixture = (extra: Record<string, unknown> = {}) => ({
  id: "00000000-0000-4000-8000-000000000001", reference: "TO-OFFLINE", teamName: "Offline bowling",
  status: "collecting", sport: "bowling", namePlacement: null, requiresNames: true,
  depositPaidAt: null, invoicePaidAt: null, discordThreadId: null,
  specSnapshot: { approved: "keep me" }, ...extra,
});

function harness(extra: Record<string, unknown> = {}, concurrentChange = false) {
  const order = fixture(extra);
  const writes: { text: string; strings: string[]; values: unknown[] }[] = [];
  const inserts: Record<string, unknown>[] = [];
  const updates: { value: Record<string, unknown>; condition: unknown }[] = [];
  const fakeDb = {
    select: () => ({ from: () => ({ where: () => ({
      limit: async () => [order],
      orderBy: async () => [{ id: "roster-1", playerName: "Keep name", size: "L", printVerifiedAt: new Date(), quantity: 1 }],
    }) }) }),
    execute: async (query: { text: string; strings: string[]; values: unknown[] }) => {
      writes.push(query);
      return { rows: concurrentChange ? [] : [{ id: order.id, reset_count: 4 }] };
    },
    update: () => ({ set: (value: Record<string, unknown>) => ({ where: (condition: unknown) => {
      updates.push({ value, condition });
      return { returning: async () => concurrentChange ? [] : [{ id: order.id }] };
    } }) }),
    insert: () => ({ values: (value: Record<string, unknown>) => {
      inserts.push(value);
      return { returning: async () => [{ id: order.id }] };
    } }),
  };
  const api = loadSource("lib/team-orders.ts", {
    "@/lib/approved-design-options": {},
    "@/lib/design-requests": {},
    "@/lib/design-jersey": { approvedJerseyKey: () => null },
    "node:crypto": { randomUUID: () => "offline-token" },
    "drizzle-orm": {
      eq: (...args: unknown[]) => ({ eq: args }), and: (...args: unknown[]) => ({ and: args.filter(Boolean) }), ne: () => ({}), asc: () => ({}),
      isNull: (column: unknown) => ({ isNull: column }), inArray: (...args: unknown[]) => ({ inArray: args }),
      sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ text: strings.join("?"), strings: Array.from(strings), values }),
    },
    "@/db": { getDb: () => fakeDb },
    "@/db/schema": {
      teamOrders: {
        id: "team_orders.id", namePlacement: "team_orders.name_placement", requiresNames: "team_orders.requires_names", updatedAt: "team_orders.updated_at",
        status: "team_orders.status", depositPaidAt: "team_orders.deposit_paid_at", invoicePaidAt: "team_orders.invoice_paid_at",
        invoiceUrl: "team_orders.invoice_url", fullInvoiceUrl: "team_orders.full_invoice_url", rushShipping: "team_orders.rush_shipping",
      },
      teamOrderRoster: { id: "team_order_roster.id", teamOrderId: "team_order_roster.team_order_id" }, designRequests: {},
    },
    "@/lib/order-items": {
      defaultRequiresNames: (items?: string[]) => !items?.some((key) => key.startsWith("cheer")),
      resolveJerseyMaterial: () => "polyester", fabricFor: () => "polyester",
      notDesignerMade: () => false,
    },
    "@/lib/name-placement": names,
  });
  const route = loadSource("app/api/team-order/[token]/settings/route.ts", {
    "next/server": { NextResponse: { json: Response.json } },
    "@/db": { dbEnabled: () => true },
    "@/lib/team-orders": api,
    "@/lib/order-items": { resolveJerseyMaterial: () => undefined },
    "@/lib/name-placement": names,
  });
  const patch = (body: unknown) => route.PATCH(new Request("https://example.invalid/settings", {
    method: "PATCH", body: JSON.stringify(body), headers: { "Content-Type": "application/json" },
  }), { params: Promise.resolve({ token: "offline-only" }) });
  return { api, patch, writes, inserts, updates, order, fakeDb };
}

function assertExpectedGuard(condition: unknown, expected: { namePlacement: string | null; requiresNames: boolean; updatedAt?: Date }) {
  const captured = JSON.stringify(condition);
  assert.match(captured, /IS NOT DISTINCT FROM/);
  assert.match(captured, /team_orders\.name_placement/);
  assert.match(captured, /team_orders\.requires_names/);
  assert.ok(captured.includes(JSON.stringify(["team_orders.requires_names", expected.requiresNames])));
  assert.ok(captured.includes(JSON.stringify(["team_orders.name_placement", expected.namePlacement])));
  if (expected.updatedAt) {
    assert.match(captured, /date_trunc\('milliseconds'/);
    assert.match(captured, /team_orders\.updated_at/);
    assert.ok(captured.includes(expected.updatedAt.toISOString()));
  }
}

async function verifyGuardedHelpers() {
  const expected = { namePlacement: "front", requiresNames: true, updatedAt: new Date("2026-09-10T16:00:00.123Z") };
  const verification = { ok: true, summary: "Offline only", extracted: [], mismatches: [] };
  for (const stale of [false, true]) {
    const h = harness({}, stale);
    const save = h.api.savePrintFileVerification(h.order.id, ["https://example.invalid/print.png"], verification, expected);
    if (stale) await assert.rejects(() => save, /changed during print verification/);
    else await save;
    assertExpectedGuard(h.updates.at(-1)!.condition, expected);

    const submit = h.api.submitTeamOrder(h.order.id, new Date(), { version: 1, namePlacement: "front" }, false, expected);
    if (stale) await assert.rejects(() => submit, /order changed/i);
    else await submit;
    const submitCondition = h.updates.at(-1)!.condition;
    assertExpectedGuard(submitCondition, expected);
    assert.match(JSON.stringify(submitCondition), /team_orders\.deposit_paid_at/);
    assert.match(JSON.stringify(submitCondition), /team_orders\.invoice_paid_at/);
    assert.match(JSON.stringify(submitCondition), /team_orders\.rush_shipping/);

    const countBefore = h.updates.length;
    const rows = h.api.markJerseysVerified(h.order.id, ["roster-1"], "https://example.invalid/print.png", expected);
    if (stale) {
      await assert.rejects(() => rows, /changed during print verification/);
      assert.equal(h.updates.length, countBefore, "Rejected row verification cannot set the aggregate verified flag");
    } else {
      await rows;
      assertExpectedGuard(h.updates.at(-1)!.condition, expected);
    }
    assert.match(h.writes.at(-1)!.text, /FOR UPDATE/);
    assertExpectedGuard(h.writes.at(-1), expected);

    const addons = loadSource("lib/team-order-addons.ts", {
      "drizzle-orm": { eq: () => ({}), and: () => ({}), isNull: () => ({}), desc: () => ({}),
        sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ text: strings.join("?"), strings: Array.from(strings), values }) },
      "@/db": { getDb: () => h.fakeDb },
      "@/db/schema": { teamOrderAddons: {}, teamOrders: {} },
      "@/lib/team-orders": h.api,
      "@/lib/team-order-pricing": { itemPriceCents: () => 2800 },
      "@/lib/order-items": {},
    });
    const addonResult = addons.markAddonsPrintVerified(h.order.id, undefined, expected);
    if (stale) await assert.rejects(() => addonResult, /changed during add-on verification/);
    else await addonResult;
    const addonGuard = h.writes.at(-1)!;
    assert.match(addonGuard.text, /FOR UPDATE/);
    assert.match(addonGuard.text, /name_placement IS NOT DISTINCT FROM/);
    assert.match(addonGuard.text, /requires_names =/);
    assert.equal(addonGuard.values[1], expected.namePlacement);
    assert.equal(addonGuard.values[2], expected.requiresNames);
    assert.match(addonGuard.text, /team_order_id IN \(SELECT id FROM checked_order\)/);
  }
  const legacy = harness();
  await legacy.api.submitTeamOrder(legacy.order.id, new Date(), { version: 1 }, false, { namePlacement: null, requiresNames: true });
  assertExpectedGuard(legacy.updates[0].condition, { namePlacement: null, requiresNames: true });
}

/** Execute the real captured CTE inside ephemeral WASM Postgres, not a live
 * application database. This validates SQL syntax and all three atomic writes. */
async function verifyResetSql() {
  const h = harness();
  await h.api.setNamePlacement(h.order.id, "front");
  const captured = h.writes[0];
  const statement = captured.strings.map((part, index) => part + (index < captured.values.length ? `$${index + 1}` : "")).join("");
  const memory = new PGlite();
  try {
    await memory.exec(`
      CREATE TABLE team_orders (
        id uuid PRIMARY KEY, name_placement text, requires_names boolean NOT NULL,
        status text NOT NULL, deposit_paid_at timestamptz, invoice_paid_at timestamptz,
        print_file_verification jsonb, print_file_verified_at timestamptz, updated_at timestamptz,
        spec_snapshot jsonb
      );
      CREATE TABLE team_order_roster (
        id text PRIMARY KEY, team_order_id uuid REFERENCES team_orders(id), player_name text,
        print_verified_at timestamptz, print_verified_sheet text
      );
      CREATE TABLE team_order_addons (
        id text PRIMARY KEY, team_order_id uuid REFERENCES team_orders(id),
        print_verified_at timestamptz, print_file_urls jsonb
      );
      INSERT INTO team_orders VALUES
        ('00000000-0000-4000-8000-000000000001', NULL, true, 'collecting', NULL, NULL, '{"ok":true}', now(), now(), '{"approved":"keep me"}'),
        ('00000000-0000-4000-8000-000000000002', 'back', true, 'paid', now(), now(), '{"ok":true}', now(), now(), '{"approved":"other order"}');
      INSERT INTO team_order_roster VALUES
        ('row-target', '00000000-0000-4000-8000-000000000001', 'Keep name', now(), 'keep-source-file'),
        ('row-other', '00000000-0000-4000-8000-000000000002', 'Other player', now(), 'other-source-file');
      INSERT INTO team_order_addons VALUES
        ('addon-target', '00000000-0000-4000-8000-000000000001', now(), '["keep-file-history"]'),
        ('addon-other', '00000000-0000-4000-8000-000000000002', now(), '["other-file-history"]');
    `);
    const beforeOther = await memory.query("SELECT * FROM team_orders WHERE id = '00000000-0000-4000-8000-000000000002'");
    const result = await memory.query(statement, captured.values);
    assert.equal(result.rows.length, 1);
    const state = (await memory.query<Record<string, unknown>>("SELECT * FROM team_orders WHERE id = $1", [h.order.id])).rows[0];
    assert.equal(state.name_placement, "front");
    assert.equal(state.requires_names, true);
    assert.equal(state.print_file_verification, null);
    assert.equal(state.print_file_verified_at, null);
    assert.deepEqual(state.spec_snapshot, { approved: "keep me" });
    const targetRow = (await memory.query<Record<string, unknown>>("SELECT * FROM team_order_roster WHERE id = 'row-target'")).rows[0];
    assert.equal(targetRow.player_name, "Keep name");
    assert.equal(targetRow.print_verified_at, null);
    assert.equal(targetRow.print_verified_sheet, null);
    const targetAddon = (await memory.query<Record<string, unknown>>("SELECT * FROM team_order_addons WHERE id = 'addon-target'")).rows[0];
    assert.equal(targetAddon.print_verified_at, null);
    assert.deepEqual(targetAddon.print_file_urls, ["keep-file-history"]);
    assert.deepEqual((await memory.query("SELECT * FROM team_orders WHERE id = '00000000-0000-4000-8000-000000000002'")).rows, beforeOther.rows);
    assert.notEqual((await memory.query<Record<string, unknown>>("SELECT * FROM team_order_roster WHERE id = 'row-other'")).rows[0].print_verified_at, null);
    assert.notEqual((await memory.query<Record<string, unknown>>("SELECT * FROM team_order_addons WHERE id = 'addon-other'")).rows[0].print_verified_at, null);
    assert.equal((await memory.query(statement, captured.values)).rows.length, 0, "Stale expected legacy placement cannot overwrite Front");
    for (const status of ["cancelled", "shipped", "in_production", "paid"]) {
      await memory.query("UPDATE team_orders SET name_placement = NULL, status = $1 WHERE id = $2", [status, h.order.id]);
      assert.equal((await memory.query(statement, captured.values)).rows.length, 0, `Locked ${status} order must not mutate`);
    }
    await memory.query("UPDATE team_orders SET status = 'collecting', deposit_paid_at = now() WHERE id = $1", [h.order.id]);
    assert.equal((await memory.query(statement, captured.values)).rows.length, 0, "Deposit arriving after the read prevents mutation");
  } finally { await memory.close(); }
}

async function main() {
  assert.equal(names.defaultNamePlacement("Bowling"), "front");
  assert.equal(names.defaultNamePlacement("baseball"), "back");
  assert.equal(names.defaultNamePlacement("Bowling", false), "none");
  assert.equal(names.resolveNamePlacement({ requiresNames: true, namePlacement: null }), null);
  assert.equal(names.resolveNamePlacement({ requiresNames: false }), "none");
  assert.equal(names.resolveNamePlacement({ namePlacement: "front" }), "front");
  assert.match(names.namePlacementInstructions({ namePlacement: null }), /do not assume front or back/);

  for (const namePlacement of ["none", "front", "back"] as const) {
    const h = harness();
    const before = JSON.stringify(h.order);
    const response = await h.patch({ namePlacement });
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.namePlacement, namePlacement);
    assert.equal(payload.requiresNames, namePlacement !== "none");
    assert.equal(h.writes.length, 1);
    const statement = h.writes[0].text;
    assert.match(statement, /deposit_paid_at IS NULL AND invoice_paid_at IS NULL/);
    assert.match(statement, /status NOT IN \('cancelled', 'shipped', 'in_production', 'paid'\)/);
    assert.match(statement, /name_placement IS NOT DISTINCT FROM/);
    assert.match(statement, /print_file_verification = NULL, print_file_verified_at = NULL/);
    assert.match(statement, /print_verified_at = NULL, print_verified_sheet = NULL/);
    assert.match(statement, /WHERE team_order_id IN \(SELECT id FROM changed\)/);
    assert.match(statement, /UPDATE team_order_addons SET print_verified_at = NULL/);
    assert.doesNotMatch(statement, /SET player_name|spec_snapshot\s*=/);
    assert.equal(JSON.stringify(h.order), before, "No roster names, approved snapshot, or payment facts rewritten");
  }
  for (const extra of [
    { depositPaidAt: new Date() }, { invoicePaidAt: new Date() },
    ...["paid", "in_production", "shipped", "cancelled"].map((status) => ({ status })),
  ]) {
    const h = harness(extra);
    assert.equal((await h.patch({ namePlacement: "front" })).status, 409);
    assert.equal(h.writes.length, 0);
    await assert.rejects(() => h.api.setNamePlacement(h.order.id, "front"), /locked/);
    assert.equal(h.writes.length, 0, "The shared helper also enforces payment locks");
  }
  const race = harness({}, true);
  assert.equal((await race.patch({ namePlacement: "front" })).status, 409);
  assert.equal(race.writes.length, 1);
  const unchanged = harness({ namePlacement: "front" });
  assert.equal((await unchanged.patch({ namePlacement: "front" })).status, 200);
  assert.equal(unchanged.writes.length, 0);
  for (const body of [null, [], { namePlacement: "both" }, { namePlacement: null }, { namePlacement: "front", requiresNames: false }]) {
    const h = harness();
    assert.equal((await h.patch(body)).status, 400);
    assert.equal(h.writes.length, 0);
  }
  const legacyFront = harness({ namePlacement: "front" });
  assert.equal((await legacyFront.patch({ requiresNames: true })).status, 200);
  assert.equal(legacyFront.writes.length, 0, "Old boolean clients must not move existing front names");
  for (const [input, expected] of [
    [{ sport: "Bowling" }, "front"], [{ sport: "Baseball" }, "back"],
    [{ sport: "Bowling", requiresNames: false }, "none"],
    [{ sport: "Cheer", items: ["cheer_uniform"] }, "none"],
    [{ sport: "Bowling", namePlacement: "back" }, "back"],
  ] as const) {
    const h = harness();
    await h.api.createTeamOrder({ teamName: "Offline only", contactName: "Test", contactEmail: "test@example.invalid", ...input });
    assert.equal(h.inserts[0].namePlacement, expected);
    assert.equal(h.inserts[0].requiresNames, expected !== "none");
  }
  await verifyGuardedHelpers();
  await verifyResetSql();
  console.log("PASS: name placement defaults, legacy preservation, settings validation, guarded submission and QA saves, stale-write rejection, and actual CTE payment locks/QA resets in ephemeral WASM Postgres. No live side effects.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
