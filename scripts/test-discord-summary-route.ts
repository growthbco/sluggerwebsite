/** Offline route checks. Only explicitly listed mocks and the pure formatter
 * are loadable; database writes and live network requests fail immediately. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as formatter from "../src/lib/discord-project-summary-format";
import type * as route from "../src/app/api/admin/discord-summary/route";

const ORDER = "11111111-1111-4111-8111-111111111111";
const DESIGN = "22222222-2222-4222-8222-222222222222";
const THREAD = "333333333333333333";
const GUILD = "444444444444444444";
const MESSAGE = "555555555555555555";
const DATE = new Date("2026-09-11T16:00:00Z");
const source = ts.transpileModule(readFileSync(new URL("../src/app/api/admin/discord-summary/route.ts", import.meta.url), "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

type Condition = { column: string; value: unknown } | { all: Condition[] };
type RecordRow = Record<string, unknown>;
function harness(options: {
  denied?: 401 | 403; database?: boolean; bot?: boolean; storage?: boolean;
  missingOrder?: boolean; missingDesign?: boolean; missingThread?: boolean;
  readFailure?: boolean; formatterFailure?: boolean; refreshFailure?: boolean;
  reason?: string; guild?: string; orderThread?: string; messageId?: string;
} = {}) {
  const authRoles: string[] = [];
  const reads: string[] = [];
  const refreshes: string[] = [];
  const table = (name: string, keys: string[]) => ({ name, ...Object.fromEntries(keys.map((key) => [key, `${name}.${key}`])) });
  const orders = table("orders", ["id"]);
  const designs = table("designs", ["id"]);
  const roster = table("roster", ["teamOrderId", "position"]);
  const summaries = table("summaries", ["threadId", "projectKey", "messageId"]);
  const proof = "https://assets.example/approved-current.png";
  const order: RecordRow = {
    id: ORDER, reference: "TO-ROUTE", teamName: "Route Fixture", status: "quoted", designRequestId: DESIGN,
    discordThreadId: options.missingThread ? null : options.orderThread ?? THREAD, updatedAt: DATE,
    items: ["jersey"], jerseyStyle: "Full Button", jerseyMaterial: "polyester", namePlacement: "back",
    quotedTotalCents: 144600, depositCents: 72400, depositPaidAt: DATE, submittedAt: DATE, localPickup: true,
    contactEmail: "private-customer@example.com", contactPhone: "352-555-9999", manageToken: "SECRET-ORDER-TOKEN", selfEntryToken: "SECRET-ENTRY-TOKEN", paymentNote: "SECRET-PAYMENT-NOTE", designerCostCents: 456,
  };
  const design: RecordRow = {
    id: DESIGN, reference: "DR-ROUTE", teamName: "Route Fixture", status: "approved", discordThreadId: options.missingThread ? null : THREAD, updatedAt: DATE,
    proofImages: [proof], proofReviewUrls: [proof], approvedDesignUrls: [proof], approvedAt: DATE,
    contactEmail: "private-designer@example.com", manageToken: "SECRET-DESIGN-TOKEN", statusToken: "SECRET-STATUS-TOKEN",
  };
  const saved: RecordRow = { threadId: THREAD, projectKey: `order:${ORDER}`, messageId: options.messageId ?? MESSAGE, pinned: true, syncedAt: DATE, sourceUpdatedAt: DATE, lastError: null, createPending: false, lockOwner: "SECRET-LEASE-OWNER" };
  const rowsByTable: Record<string, RecordRow[]> = {
    orders: options.missingOrder ? [] : [order], designs: options.missingDesign ? [] : [design],
    roster: [{ id: "row-1", teamOrderId: ORDER, position: 0, sizes: { jersey: "Large" }, quantity: 12 }],
    summaries: [saved],
  };
  const matches = (row: RecordRow, condition: Condition): boolean => "all" in condition ? condition.all.every((part) => matches(row, part)) : row[condition.column.split(".")[1]] === condition.value;
  const fakeDb = {
    select() {
      return { from(selected: { name: string }) {
        const query = { where(condition: Condition) {
          const result = async () => {
            reads.push(selected.name);
            if (options.readFailure || (selected.name === "summaries" && options.storage === false)) throw new Error("SECRET database connection string");
            return rowsByTable[selected.name].filter((row) => matches(row, condition));
          };
          return { limit: result, orderBy: result };
        } };
        return query;
      } };
    },
    insert() { assert.fail("The endpoint must not directly insert any data"); },
    update() { assert.fail("The endpoint must not directly update any data"); },
    delete() { assert.fail("The endpoint must not directly delete any data"); },
  };
  let dbCalls = 0;
  const dependencies: Record<string, unknown> = {
    "next/server": { NextResponse: { json: Response.json } },
    "drizzle-orm": { eq: (column: string, value: unknown) => ({ column, value }), and: (...all: Condition[]) => ({ all }), asc: (column: string) => column },
    "@/db": { dbEnabled: () => options.database !== false, getDb: () => { dbCalls++; return fakeDb; } },
    "@/lib/designer-schedule-store": { getScheduleContext: async () => null },
    "@/db/schema": { teamOrders: orders, designRequests: designs, teamOrderRoster: roster },
    "@/db/discord-summary-schema": { discordProjectSummaries: summaries },
    "@/lib/admin-auth": { requireApiRole: async (role: string) => { authRoles.push(role); return options.denied ? { ok: false, status: options.denied } : { ok: true, role: "owner" }; } },
    "@/lib/discord-bot": { discordBotEnabled: () => options.bot !== false },
    "@/lib/discord-project-summary-format": { buildDiscordProjectSummary(input: formatter.DiscordProjectSummaryInput) {
      if (options.formatterFailure) throw new Error("SECRET formatter record contents");
      return formatter.buildDiscordProjectSummary(input);
    } },
    "@/lib/discord-project-summary": { refreshDiscordThreadSummaries: async (thread: string) => {
      refreshes.push(thread);
      if (options.refreshFailure) throw new Error("SECRET discord token");
      return { ok: !options.reason, ...(options.reason ? { reason: options.reason } : {}), summaries: options.reason ? [] : [{ projectKey: `order:${ORDER}`, messageId: MESSAGE, pinned: true }] };
    } },
  };
  const evaluated = { exports: {} };
  runInNewContext(source, {
    module: evaluated, exports: evaluated.exports, URL,
    require(name: string) { assert.ok(Object.hasOwn(dependencies, name), `Unlisted dependency is blocked: ${name}`); return dependencies[name]; },
    process: { env: { NEXT_PUBLIC_SITE_URL: "https://example.invalid", DISCORD_GUILD_ID: options.guild ?? GUILD } },
    fetch() { assert.fail("No live network is permitted"); },
  });
  const api = evaluated.exports as typeof route;
  const get = (query = `teamOrderId=${ORDER}`) => api.GET(new Request(`https://example.invalid/api/admin/discord-summary?${query}`));
  const post = (body: unknown = { teamOrderId: ORDER }) => api.POST(new Request("https://example.invalid/api/admin/discord-summary", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
  return { api, get, post, reads, refreshes, authRoles, get dbCalls() { return dbCalls; } };
}

async function main() {
  for (const denied of [401, 403] as const) {
    const h = harness({ denied });
    assert.equal((await h.get()).status, denied);
    assert.equal((await h.post()).status, denied);
    assert.deepEqual(h.authRoles, ["money", "money"]);
    assert.equal(h.dbCalls, 0, "Authentication must precede all database access");
    assert.equal(h.refreshes.length, 0);
  }
  const offline = harness({ database: false });
  assert.equal((await offline.get()).status, 503);
  assert.equal((await offline.post()).status, 503);
  assert.equal(offline.dbCalls, 0);

  for (const invalid of [null, [], "bad", {}, { teamOrderId: "" }, { teamOrderId: 123 }, { teamOrderId: "not-a-uuid" }, { teamOrderId: ORDER, designRequestId: DESIGN }, { teamOrderId: ORDER, designRequestId: "invalid" }]) {
    const h = harness();
    assert.equal((await h.post(invalid)).status, 400, JSON.stringify(invalid));
    assert.equal(h.dbCalls, 0);
    assert.equal(h.refreshes.length, 0);
  }
  for (const query of ["", "teamOrderId=bad", `teamOrderId=${ORDER}&designRequestId=invalid`, `teamOrderId=${ORDER}&teamOrderId=${ORDER}`]) {
    const h = harness();
    assert.equal((await h.get(query)).status, 400, query);
    assert.equal(h.dbCalls, 0);
  }
  const malformed = harness();
  assert.equal((await malformed.api.POST(new Request("https://example.invalid/api/admin/discord-summary", { method: "POST", body: "{broken" }))).status, 400);

  const good = harness();
  const response = await good.get();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const data = await response.json();
  assert.equal(data.threadId, THREAD);
  assert.equal(data.projectKey, `order:${ORDER}`);
  assert.equal(data.discordUrl, `https://discord.com/channels/${GUILD}/${THREAD}/${MESSAGE}`);
  assert.equal(data.sync.sourceUpdatedAt, DATE.toISOString());
  assert.equal(data.storageReady, true);
  assert.equal(data.botConfigured, true);
  assert.equal(good.refreshes.length, 0, "GET has no Discord side effects");
  const serialized = JSON.stringify(data);
  assert.match(serialized, /\/admin\/team-order\//);
  assert.match(serialized, /\/admin\/design-requests\//);
  assert.ok(!serialized.includes("SECRET"));
  assert.ok(!serialized.includes("private-customer@example.com"));
  assert.ok(!serialized.includes("private-designer@example.com"));
  assert.ok(!serialized.includes("352-555-9999"));
  assert.ok(!serialized.includes("manageToken"));

  const design = harness();
  assert.equal((await design.get(`designRequestId=${DESIGN}`)).status, 200);
  assert.ok(!design.reads.includes("orders"));
  assert.equal(design.refreshes.length, 0);

  for (const options of [{ missingOrder: true }, { missingDesign: true }]) {
    const h = harness(options);
    const query = options.missingDesign ? `designRequestId=${DESIGN}` : undefined;
    const body = options.missingDesign ? { designRequestId: DESIGN } : undefined;
    assert.equal((await h.get(query)).status, 404);
    assert.equal((await h.post(body)).status, 404);
    assert.equal(h.refreshes.length, 0);
  }
  for (const options of [{ readFailure: true }, { formatterFailure: true }]) {
    const h = harness(options);
    for (const response of [await h.get(), await h.post()]) {
      assert.equal(response.status, 503);
      assert.match(await response.text(), /Could not load the current order/);
    }
    assert.equal(h.refreshes.length, 0);
  }
  const missingThread = harness({ missingThread: true });
  assert.equal((await missingThread.get()).status, 200);
  assert.equal((await missingThread.post()).status, 409);
  assert.equal(missingThread.refreshes.length, 0);
  const invalidThread = harness({ orderThread: "invalid-thread-id" });
  assert.equal((await (await invalidThread.get()).json()).discordUrl, undefined);
  assert.equal((await invalidThread.post()).status, 409);

  const missingStorage = harness({ storage: false });
  const storageRead = await missingStorage.get();
  assert.equal(storageRead.status, 200);
  assert.equal((await storageRead.json()).storageReady, false);
  assert.equal((await missingStorage.post()).status, 503);
  assert.equal(missingStorage.refreshes.length, 0);
  const missingBot = harness({ bot: false });
  assert.equal((await (await missingBot.get()).json()).botConfigured, false);
  assert.equal((await missingBot.post()).status, 503);
  assert.equal(missingBot.refreshes.length, 0);
  const noGuild = harness({ guild: "" });
  assert.equal((await (await noGuild.get()).json()).discordUrl, undefined);

  for (const [reason, status] of [[undefined, 200], ["refresh_in_progress", 409], ["pin_failed", 502], ["summary_storage_unavailable", 503], ["bot_unavailable", 503]] as const) {
    const h = harness({ reason });
    const response = await h.post();
    assert.equal(response.status, status);
    assert.deepEqual(h.refreshes, [THREAD], "One POST invokes exactly one refresh; no blind retries");
    assert.equal((await response.json()).ok, !reason);
  }
  const crashed = harness({ refreshFailure: true });
  const crashResponse = await crashed.post();
  assert.equal(crashResponse.status, 502);
  assert.ok(!(await crashResponse.text()).includes("SECRET"));
  assert.equal(crashed.refreshes.length, 1);
  console.log("Passed offline Discord-summary route checks: money authorization, IDs, read-only preview, unavailable services, single refresh and private-data exclusions.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
