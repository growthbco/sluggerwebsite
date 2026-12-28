/** Offline only: execute the real helper and route with a fake database and
 * mocked Discord. The module loader refuses every unlisted dependency. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as limits from "../src/lib/design-revision-limits";
import * as locks from "../src/lib/design-revision-locks";

type Design = {
  id: string;
  status: string;
  revisionsUsed: number;
  maxRevisions: number | null;
  changeRequests: Array<{ at: string; generalNote: string }>;
  approvedAt: Date | null;
  approvedDesignUrls: string[];
  archivedAt: Date | null;
  archivedNote: string | null;
  reference: string;
  teamName: string;
  discordThreadId: string;
};
type Order = { status: string; depositPaidAt?: Date | null; invoicePaidAt?: Date | null };
type RevisionResult = { ok: boolean; reason?: string; message?: string; used: number; max: number };
type RevisionModule = {
  requestChanges: (id: string, payload?: { generalNote?: string }) => Promise<RevisionResult>;
  getByStatusToken: (token: string) => Promise<Design | null>;
};
type RouteModule = {
  POST: (request: Request, context: { params: Promise<{ token: string }> }) => Promise<Response>;
};

function loadSource<T>(path: string, dependencies: Record<string, unknown>): T {
  const source = readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    fileName: path,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const evaluatedModule = { exports: {} };
  runInNewContext(compiled, {
    module: evaluatedModule,
    exports: evaluatedModule.exports,
    require(name: string) {
      assert.ok(Object.hasOwn(dependencies, name), `Unexpected dependency: ${name}`);
      return dependencies[name];
    },
    console,
  }, { filename: path });
  return evaluatedModule.exports as T;
}

function designFixture(overrides: Partial<Design> = {}): Design {
  return {
    id: "offline-design",
    status: "proof_sent",
    revisionsUsed: 5,
    maxRevisions: 10,
    changeRequests: Array.from({ length: 5 }, (_, index) => ({ at: `saved-${index}`, generalNote: `Earlier round ${index + 1}` })),
    approvedAt: new Date("2026-09-01T12:00:00Z"),
    approvedDesignUrls: ["https://example.invalid/previously-approved-hat.png"],
    archivedAt: null,
    archivedNote: null,
    reference: "DR-OFFLINE",
    teamName: "Offline partial-approval fixture",
    discordThreadId: "offline-thread",
    ...overrides,
  };
}

function harness(design: Design, orders: Order[] = []) {
  const writes: Array<Record<string, unknown>> = [];
  const discord: unknown[] = [];
  const tables = {
    designRequests: { id: "design.id", status: "design.status", statusToken: "design.statusToken" },
    teamOrders: { status: "order.status", depositPaidAt: "order.depositPaidAt", invoicePaidAt: "order.invoicePaidAt", designRequestId: "order.designRequestId" },
  };
  const fakeDb = {
    select() {
      return { from(table: unknown) {
        assert.ok(table === tables.designRequests || table === tables.teamOrders);
        return { where(condition: { column: string; value: string }) {
          if (table === tables.teamOrders) {
            assert.deepEqual(condition, { column: "order.designRequestId", value: design.id }, "Check every order linked to this exact design");
          }
          const rows = table === tables.designRequests ? [design] : orders;
          return Object.assign(Promise.resolve(rows), { limit: (count: number) => Promise.resolve(rows.slice(0, count)) });
        } };
      } };
    },
    update(table: unknown) {
      assert.equal(table, tables.designRequests);
      return { set(patch: Record<string, unknown>) {
        writes.push(patch);
        return { where: () => Promise.resolve() };
      } };
    },
  };
  const revisionModule = loadSource<RevisionModule>("lib/design-requests.ts", {
    "node:crypto": { randomUUID: () => "offline-only" },
    "drizzle-orm": { eq: (column: string, value: string) => ({ column, value }) },
    "@/db": { getDb: () => fakeDb },
    "@/db/schema": tables,
    "@/lib/design-revision-limits": limits,
    "@/lib/design-revision-locks": locks,
    // Appearance-approval constants are unrelated to revision-lock paths.
    "@/lib/ai-concept-handoff": {},
    "@/lib/branding-choice": {},
    "@/lib/approved-design-options": {},
    "@/lib/garment-price-guard": {},
    "@/lib/proof-follow-up-policy": { isUnresponsiveArchiveNote: (note: string) => note === "unresponsive" },
    "@/lib/discord-bot": {
      unarchiveDiscordThread: async (...args: unknown[]) => { discord.push(args); },
      setThreadStageTag: async (...args: unknown[]) => { discord.push(args); },
    },
  });
  const routeModule = loadSource<RouteModule>("app/api/design-request/[token]/request-changes/route.ts", {
    "next/server": { NextResponse: { json: Response.json } },
    "@/db": { dbEnabled: () => true },
    "@/lib/design-requests": revisionModule,
    "@/lib/discord": { postDesignThreadUpdate: async (payload: unknown) => { discord.push(payload); } },
  });
  const submit = () => routeModule.POST(new Request("https://example.invalid/offline", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ generalNote: "Make the requested update" }),
  }), { params: Promise.resolve({ token: "offline-token" }) });
  return { writes, discord, submit, requestChanges: revisionModule.requestChanges };
}

async function main() {
  const lockedCases: Array<{ design?: Partial<Design>; orders?: Order[] }> = [
    ...["approved", "ordered", "cancelled"].map((status) => ({ design: { status } })),
    ...["paid", "in_production", "shipped"].map((status) => ({ orders: [{ status }] })),
    { orders: [{ status: "quoted", depositPaidAt: new Date() }] },
    { orders: [{ status: "submitted", invoicePaidAt: new Date() }] },
    { orders: [{ status: "cancelled", depositPaidAt: new Date() }] },
    { orders: [{ status: "quoted" }, { status: "in_production" }] },
    { design: { status: "approved", revisionsUsed: 10 } },
    { design: { status: "ordered", maxRevisions: 20 } },
  ];
  for (const fixture of lockedCases) {
    // This would trigger reactivation writes/Discord if the guard ran too late.
    const design = designFixture({ archivedAt: new Date(), archivedNote: "unresponsive", ...fixture.design });
    const before = JSON.stringify(design);
    const test = harness(design, fixture.orders);
    const response = await test.submit();
    const body = await response.json();
    assert.equal(response.status, 409);
    assert.equal(body.reason, "locked");
    assert.match(body.error, /locked/);
    assert.doesNotMatch(body.error, /used all .* revisions/);
    assert.equal(body.used, design.revisionsUsed);
    assert.equal(body.max, limits.getDesignRevisionLimit(design.maxRevisions));
    assert.equal(test.writes.length, 0, "Locked attempts cannot reset archives, counters, status, or history");
    assert.equal(test.discord.length, 0, "Locked attempts cannot unarchive, retag, or notify Discord");
    assert.equal(JSON.stringify(design), before);
  }

  // Fire-like reopened proof: retained approval history is not current approval.
  for (const orders of [[], [{ status: "quoted" }], [{ status: "cancelled" }]]) {
    const design = designFixture();
    assert.equal(locks.getDesignRevisionLockMessage(design, orders), null);
    const test = harness(design, orders);
    const response = await test.submit();
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, used: 6, max: 10 });
    assert.equal(test.writes.length, 1);
    const patch = test.writes[0];
    assert.equal(patch.status, "changes_requested");
    assert.equal(patch.revisionsUsed, 6);
    const history = patch.changeRequests as Array<Record<string, unknown>>;
    assert.equal(history.length, design.changeRequests.length + 1);
    assert.equal(JSON.stringify(history.slice(0, -1)), JSON.stringify(design.changeRequests));
    assert.equal(history.at(-1)?.generalNote, "Make the requested update");
    for (const key of ["approvedAt", "approvedDesignUrls", "maxRevisions", "proofImages"]) {
      assert.equal(Object.hasOwn(patch, key), false, `${key} must not be cleared or replaced`);
    }
    assert.equal(test.discord.length, 1);
    assert.match(JSON.stringify(test.discord[0]), /6 of 10 revisions used/);
  }

  for (const [used, max, expectedOk] of [[9, 10, true], [10, 10, false], [5, 5, false], [0, 0, false], [10, 15, true]] as const) {
    const design = designFixture({ revisionsUsed: used, maxRevisions: max });
    const test = harness(design);
    const response = await test.submit();
    assert.equal(response.status, expectedOk ? 200 : 409);
    const body = await response.json();
    assert.equal(body.used, expectedOk ? used + 1 : used);
    assert.equal(test.writes.length, expectedOk ? 1 : 0);
    assert.equal(test.discord.length, expectedOk ? 1 : 0);
    if (!expectedOk) assert.match(body.error, new RegExp(`used all ${max} free revisions`));
  }

  const defaultAllowance = harness(designFixture({ revisionsUsed: 9, maxRevisions: null }));
  const defaultResponse = await defaultAllowance.submit();
  assert.equal(defaultResponse.status, 200);
  assert.deepEqual(await defaultResponse.json(), { ok: true, used: 10, max: 10 });
  console.log("PASS: real revision helper/route offline tests — approval/payment/production locks, no blocked writes or Discord, partial approval remains revisable, cap/history preserved.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
