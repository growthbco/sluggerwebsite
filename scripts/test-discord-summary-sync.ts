/** Offline integration tests: real PostgreSQL semantics through in-memory
 * PGlite/Drizzle, real summary formatter, scripted Discord transport only. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";
import { PGlite } from "@electric-sql/pglite";
import * as orm from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { boolean, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import ts from "typescript";
import { discordProjectSummaries as summaries } from "../src/db/discord-summary-schema";
import * as designerSchedule from "../src/lib/designer-schedule";
import * as formatter from "../src/lib/discord-project-summary-format";
import type * as sync from "../src/lib/discord-project-summary";
import type { DiscordSummaryResult, upsertDiscordCurrentSummary } from "../src/lib/discord-bot";

const THREAD = "111111111111111111";
const OTHER_THREAD = "999999999999999999";
const SOURCE_DATE = new Date("2026-09-01T12:00:00Z");
const designRequests = pgTable("design_requests", {
  id: text("id").primaryKey(), reference: text("reference").notNull(), teamName: text("team_name").notNull(),
  status: text("status").notNull(), discordThreadId: text("discord_thread_id"), rush: boolean("rush"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});
const teamOrders = pgTable("team_orders", {
  id: text("id").primaryKey(), reference: text("reference").notNull(), teamName: text("team_name").notNull(),
  status: text("status").notNull(), discordThreadId: text("discord_thread_id"), designRequestId: text("design_request_id"),
  turnaroundTier: text("turnaround_tier"), rushShipping: boolean("rush_shipping"),
  specSnapshot: jsonb("spec_snapshot"), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});
const teamOrderRoster = pgTable("team_order_roster", {
  id: text("id").primaryKey(), teamOrderId: text("team_order_id").notNull(), position: integer("position").notNull(),
  size: text("size"), sizes: jsonb("sizes"), quantity: integer("quantity"),
});
const source = ts.transpileModule(readFileSync(new URL("../src/lib/discord-project-summary.ts", import.meta.url), "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const migration = readFileSync(new URL("./migrations/2026-09-11-discord-project-summaries.sql", import.meta.url), "utf8");
type UpsertInput = Parameters<typeof upsertDiscordCurrentSummary>[0];

async function main() {
  const client = new PGlite();
  const db = drizzle(client);
  await client.exec(`
    CREATE TABLE design_requests (id text PRIMARY KEY, reference text NOT NULL, team_name text NOT NULL, status text NOT NULL, discord_thread_id text, rush boolean, updated_at timestamptz NOT NULL);
    CREATE TABLE team_orders (id text PRIMARY KEY, reference text NOT NULL, team_name text NOT NULL, status text NOT NULL, discord_thread_id text, design_request_id text, turnaround_tier text, rush_shipping boolean, spec_snapshot jsonb, updated_at timestamptz NOT NULL);
    CREATE TABLE team_order_roster (id text PRIMARY KEY, team_order_id text NOT NULL, position integer NOT NULL, size text, sizes jsonb, quantity integer);
  `);
  await client.exec(migration);

  async function reset(multiple = false) {
    await client.exec("TRUNCATE discord_project_summaries, design_requests, team_orders, team_order_roster");
    await db.insert(designRequests).values({ id: "d1", reference: "DR-ONE", teamName: "Team One", status: "changes_requested", discordThreadId: THREAD, rush: true, updatedAt: SOURCE_DATE });
    if (multiple) {
      await db.insert(designRequests).values({ id: "d2", reference: "DR-TWO", teamName: "Team Two", status: "approved", discordThreadId: OTHER_THREAD, updatedAt: SOURCE_DATE });
      await db.insert(teamOrders).values([
        { id: "o1", reference: "TO-ONE", teamName: "Team One", status: "paid", designRequestId: "d1", discordThreadId: THREAD, turnaroundTier: "priority", updatedAt: SOURCE_DATE },
        { id: "o2", reference: "TO-TWO", teamName: "Team Two", status: "collecting", designRequestId: "d1", discordThreadId: null, turnaroundTier: "standard", updatedAt: SOURCE_DATE },
        { id: "o3", reference: "TO-OTHER", teamName: "Other Thread", status: "collecting", designRequestId: "d1", discordThreadId: OTHER_THREAD, updatedAt: SOURCE_DATE },
        { id: "o4", reference: "TO-FOUR", teamName: "Team Four", status: "in_production", designRequestId: "d2", discordThreadId: THREAD, turnaroundTier: "rush", updatedAt: SOURCE_DATE },
      ]);
      await db.insert(teamOrderRoster).values([1, 2, 3, 4].map((id) => ({ id: `r${id}`, teamOrderId: `o${id}`, position: id, sizes: { jersey: "L" }, quantity: id })));
    }
  }
  async function summary(projectKey = "design:d1") {
    const [row] = await db.select().from(summaries).where(orm.and(orm.eq(summaries.threadId, THREAD), orm.eq(summaries.projectKey, projectKey)));
    return row;
  }
  async function businessRows() {
    return JSON.stringify(await Promise.all([db.select().from(designRequests), db.select().from(teamOrders), db.select().from(teamOrderRoster)]));
  }
  function harness(options: {
    configured?: boolean; bot?: boolean; failSave?: () => boolean;
    transport?: (input: UpsertInput, index: number) => Promise<DiscordSummaryResult>;
    tag?: (index: number) => boolean;
  } = {}) {
    const calls: UpsertInput[] = [];
    const tags: Array<{ stage: string; serviceLevel: string }> = [];
    const inputs: formatter.DiscordProjectSummaryInput[] = [];
    const background: Promise<unknown>[] = [];
    let creates = 0;
    const dbProxy = new Proxy(db, {
      get(target, name) {
        if (name === "update" && options.failSave) return (table: typeof summaries) => {
          const update = target.update(table);
          return { set(values: Record<string, unknown>) {
            if ("messageId" in values && options.failSave!()) throw new Error("Simulated database save failure");
            return update.set(values);
          } };
        };
        const value = Reflect.get(target, name);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const evaluated = { exports: {} };
    const dependencies: Record<string, unknown> = {
      "@/lib/designer-schedule": designerSchedule,
      "@/lib/designer-schedule-store": { loadScheduleContexts: async () => new Map() },
      "@/lib/discord-designer-notices": { syncDesignerNotices: async () => true },
      "node:crypto": { randomUUID }, "@vercel/functions": { waitUntil(promise: Promise<unknown>) { background.push(promise); } },
      "drizzle-orm": orm, "@/db": { dbEnabled: () => options.configured !== false, getDb: () => dbProxy },
      "@/db/schema": { designRequests, teamOrders, teamOrderRoster }, "@/db/discord-summary-schema": { discordProjectSummaries: summaries },
      "@/lib/discord-project-summary-format": { ...formatter, buildDiscordProjectSummary(input: formatter.DiscordProjectSummaryInput) {
        inputs.push(input);
        return formatter.buildDiscordProjectSummary(input);
      } },
      "@/lib/discord-bot": {
        discordBotEnabled: () => options.bot !== false,
        async upsertDiscordCurrentSummary(input: UpsertInput) {
          calls.push(input);
          if (options.transport) return options.transport(input, calls.length - 1);
          if (!input.messageId) {
            await input.beforeCreate?.();
            assert.equal((await summary(input.projectKey)).createPending, true, "Creation intent reaches PostgreSQL before Discord POST");
            creates++;
          }
          return { ok: true, messageId: input.messageId ?? `22222222222222222${calls.length}`, created: !input.messageId, pinned: true };
        },
        async setThreadStageTag(_thread: string, stage: string, settings: { serviceLevel: string }) {
          tags.push({ stage, serviceLevel: settings.serviceLevel });
          return options.tag?.(tags.length - 1) ?? true;
        },
      },
    };
    runInNewContext(source, {
      module: evaluated, exports: evaluated.exports,
      require(name: string) {
        assert.ok(Object.hasOwn(dependencies, name), `Unlisted dependency cannot access network or credentials: ${name}`);
        return dependencies[name];
      },
      process: { env: { NEXT_PUBLIC_SITE_URL: "https://example.invalid" } },
      console: { error(_label: string, kind: string) { assert.ok(["Error", "DrizzleQueryError", "unknown"].includes(kind)); } },
      fetch() { assert.fail("No live requests are available in the summary sync tests"); },
    }, { filename: "discord-project-summary.ts" });
    return { api: evaluated.exports as typeof sync, calls, tags, inputs, background, get creates() { return creates; } };
  }

  try {
    await reset(true);
    const before = await businessRows();
    const initial = harness();
    const first = await initial.api.refreshDiscordThreadSummaries(THREAD);
    assert.equal(first.ok, true);
    assert.equal(first.summaries.length, 4);
    assert.deepEqual(Array.from(first.summaries, (row) => row.projectKey).sort(), ["design:d1", "order:o1", "order:o2", "order:o4"]);
    assert.equal(initial.inputs.find((input) => input.order?.reference === "TO-FOUR")?.design?.reference, "DR-TWO");
    for (const ref of ["TO-ONE", "TO-TWO", "TO-FOUR"]) assert.equal(initial.inputs.find((input) => input.order?.reference === ref)?.roster?.length, 1);
    assert.deepEqual(initial.tags, [{ stage: "🛠️ Needs Changes", serviceLevel: "pending" }], "Unconfirmed tiers stay pending");
    assert.equal(initial.creates, 4);
    assert.equal((await initial.api.refreshDiscordThreadSummaries(THREAD)).ok, true);
    assert.equal(initial.creates, 4, "Repeated refreshes reuse every saved message ID");
    assert.equal(await businessRows(), before, "Only integration state is written");
    assert.equal((await summary()).sourceUpdatedAt?.toISOString(), SOURCE_DATE.toISOString());
    assert.equal((await summary("thread:lease")).lockOwner, null);

    await reset(true);
    await db.update(designRequests).set({ status: "ordered" }).where(orm.eq(designRequests.id, "d1"));
    await db.update(teamOrders).set({ status: "shipped" });
    const shipped = harness();
    assert.equal((await shipped.api.refreshDiscordThreadSummaries(THREAD)).ok, true);
    assert.equal(shipped.tags[0].stage, "🚚 Shipped", "An ordered design card cannot outrank its completed linked orders");
    assert.equal(shipped.calls.length, 4, "The design's summary card is still maintained");
    await db.insert(designRequests).values({ id: "d3", reference: "DR-ACTIVE", teamName: "Unrelated active design", status: "proof_sent", discordThreadId: THREAD, updatedAt: SOURCE_DATE });
    const unrelated = harness();
    await unrelated.api.refreshDiscordThreadSummaries(THREAD);
    assert.equal(unrelated.tags[0].stage, "👀 Awaiting Review", "An unrelated unfinished design still controls the thread stage");
    await db.update(designRequests).set({ status: "changes_requested" }).where(orm.eq(designRequests.id, "d1"));
    const changes = harness();
    await changes.api.refreshDiscordThreadSummaries(THREAD);
    assert.equal(changes.tags[0].stage, "🛠️ Needs Changes", "Outstanding design corrections win even if linked orders say shipped");
    await reset();
    await db.update(designRequests).set({ status: "ordered" });
    const withoutOrders = harness();
    await withoutOrders.api.refreshDiscordThreadSummaries(THREAD);
    assert.equal(withoutOrders.tags[0].stage, "👀 Awaiting Review", "Ordered alone never implies shipment without linked order evidence");

    await reset();
    let releaseFirst!: () => void;
    let enteredFirst!: () => void;
    const gate = new Promise<void>((resolve) => { releaseFirst = resolve; });
    const entered = new Promise<void>((resolve) => { enteredFirst = resolve; });
    let createdCount = 0;
    const concurrent = harness({ transport: async (input, index) => {
      if (!input.messageId) { await input.beforeCreate?.(); createdCount++; }
      if (index === 0) { enteredFirst(); await gate; }
      return { ok: true, messageId: input.messageId ?? "222222222222222222", pinned: true, created: !input.messageId };
    } });
    const running = concurrent.api.refreshDiscordThreadSummaries(THREAD);
    await entered;
    await db.update(designRequests).set({ teamName: "New latest team name", updatedAt: new Date("2026-09-02T12:00:00Z") }).where(orm.eq(designRequests.id, "d1"));
    const waiting = await concurrent.api.refreshDiscordThreadSummaries(THREAD);
    assert.equal(waiting.reason, "refresh_in_progress");
    releaseFirst();
    assert.equal((await running).ok, true);
    assert.equal(concurrent.calls.length, 2, "The owning refresh drains the newer revision before release");
    assert.equal(createdCount, 1, "Concurrent triggers cannot create duplicates");
    assert.match(concurrent.calls[1].body.embeds![0].title as string, /New latest team name/);
    assert.equal((await summary()).sourceUpdatedAt?.toISOString(), "2026-09-02T12:00:00.000Z");

    await reset();
    const freshRace = harness({ transport: async (input) => {
      await input.beforeCreate?.();
      await db.update(designRequests).set({ updatedAt: new Date("2026-09-03T12:00:00Z") }).where(orm.eq(designRequests.id, "d1"));
      return { ok: true, messageId: "222222222222222222", pinned: true, created: true };
    } });
    await freshRace.api.refreshDiscordThreadSummaries(THREAD);
    assert.equal((await summary()).sourceUpdatedAt?.toISOString(), SOURCE_DATE.toISOString(), "A write during Discord sync cannot claim the new source was rendered");

    for (const oldId of [null, "222222222222222222"]) {
      await reset();
      if (oldId) await db.insert(summaries).values({ threadId: THREAD, projectKey: "design:d1", messageId: oldId });
      const ambiguous = harness({ transport: async (input) => {
        await input.beforeCreate?.();
        return { ok: false, messageId: oldId, pinned: false, created: false, uncertain: true, reason: "request_failed" };
      } });
      assert.equal((await ambiguous.api.refreshDiscordThreadSummaries(THREAD)).ok, false);
      assert.equal((await summary()).createPending, true, "Unknown replacement creation stays held even with an old ID");
      assert.equal((await summary()).syncedAt, null);
      const retry = await ambiguous.api.refreshDiscordThreadSummaries(THREAD);
      assert.equal(retry.ok, false);
      assert.equal(retry.reason, "creation_needs_reconciliation");
      assert.equal(ambiguous.calls.length, 1, "Unknown creates are not retried after the nonce may expire");
    }

    await reset();
    const pinning = harness({ transport: async (input, index) => {
      if (!input.messageId) await input.beforeCreate?.();
      return { ok: true, messageId: "222222222222222222", pinned: index > 0, created: !input.messageId,
        ...(index === 0 ? { reason: "pin_failed" as const } : {}) };
    } });
    assert.equal((await pinning.api.refreshDiscordThreadSummaries(THREAD)).ok, false);
    assert.equal((await summary()).messageId, "222222222222222222");
    assert.equal((await summary()).syncedAt, null);
    assert.equal((await summary()).createPending, false);
    assert.equal((await pinning.api.refreshDiscordThreadSummaries(THREAD)).ok, true);
    assert.equal(pinning.calls[1].messageId, "222222222222222222");
    assert.ok((await summary()).syncedAt);

    await reset();
    let saveFailed = false;
    const crashCreate = harness({ failSave: () => !saveFailed && (saveFailed = true) });
    assert.equal((await crashCreate.api.refreshDiscordThreadSummaries(THREAD)).ok, false);
    assert.equal((await summary()).createPending, true, "Lost database save retains the pre-create intent");
    assert.equal((await crashCreate.api.refreshDiscordThreadSummaries(THREAD)).reason, "creation_needs_reconciliation");
    assert.equal(crashCreate.calls.length, 1);

    await reset();
    await harness().api.refreshDiscordThreadSummaries(THREAD);
    saveFailed = false;
    const crashEdit = harness({ failSave: () => !saveFailed && (saveFailed = true) });
    assert.equal((await crashEdit.api.refreshDiscordThreadSummaries(THREAD)).ok, false);
    assert.equal((await summary()).createPending, false, "An ordinary edit does not leave a false creation hold");
    assert.equal((await crashEdit.api.refreshDiscordThreadSummaries(THREAD)).ok, true);

    await reset();
    const lostLease = harness({ transport: async (input) => {
      await input.beforeCreate?.();
      await db.update(summaries).set({ lockOwner: "newer-owner", lockedUntil: new Date(Date.now() + 300_000) })
        .where(orm.eq(summaries.projectKey, "thread:lease"));
      return { ok: true, messageId: "222222222222222222", pinned: true, created: true };
    } });
    assert.equal((await lostLease.api.refreshDiscordThreadSummaries(THREAD)).reason, "refresh_lease_lost");
    assert.equal(lostLease.tags.length, 0);
    assert.equal((await summary("thread:lease")).lockOwner, "newer-owner", "A stale worker cannot release another worker's lease");

    await reset();
    await db.insert(summaries).values({ threadId: THREAD, projectKey: "thread:lease", lockOwner: "crashed-owner", lockedUntil: new Date(Date.now() - 1000) });
    assert.equal((await harness().api.refreshDiscordThreadSummaries(THREAD)).ok, true, "Expired leases are recoverable");

    await reset(true);
    await db.update(designRequests).set({ status: "cancelled" });
    await db.update(teamOrders).set({ turnaroundTier: null, rushShipping: false, specSnapshot: { serviceLevel: "Priority" } });
    const snapshots = harness();
    assert.equal((await snapshots.api.refreshDiscordOrderSummary("o2"))?.ok, true, "Order wrapper resolves inherited design thread");
    assert.equal(snapshots.tags[0].serviceLevel, "pending", "Snapshot without a manually approved premium is pending");
    const failureTag = harness({ tag: () => false });
    assert.equal((await failureTag.api.refreshDiscordThreadSummaries(THREAD)).reason, "tag_update_failed");

    await reset();
    const scheduled = harness();
    assert.equal(scheduled.api.scheduleDiscordThreadSummaryRefresh(THREAD), undefined);
    assert.equal(scheduled.background.length, 1);
    await Promise.all(scheduled.background);
    assert.equal(scheduled.calls.length, 1);
    const absentBot = harness({ bot: false });
    assert.equal((await absentBot.api.refreshDiscordThreadSummaries(THREAD)).reason, "bot_unavailable");
    absentBot.api.scheduleDiscordThreadSummaryRefresh(THREAD);
    absentBot.api.scheduleDiscordOrderSummaryRefresh("o1");
    assert.equal(absentBot.background.length, 0);
    assert.equal((await harness({ configured: false }).api.refreshDiscordThreadSummaries(THREAD)).reason, "database_unavailable");

    await client.exec("DROP TABLE discord_project_summaries");
    assert.equal((await harness().api.refreshDiscordThreadSummaries(THREAD)).reason, "summary_storage_unavailable");
    await client.exec(migration);
    await client.exec(migration);
    assert.equal((await harness().api.refreshDiscordThreadSummaries(THREAD)).ok, true, "The migration is rerunnable");

    console.log("Discord summary sync: offline PostgreSQL lease, idempotency, reconciliation, sibling projects, source freshness and background scheduling tests passed.");
  } finally {
    await client.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
