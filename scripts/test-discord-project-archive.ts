/** Offline only: in-memory PostgreSQL plus mocked Discord refresh/archive. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { PGlite } from "@electric-sql/pglite";
import * as orm from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { pgTable, text } from "drizzle-orm/pg-core";
import ts from "typescript";
import type * as archiveModule from "../src/lib/discord-project-archive";

const THREAD = "111111111111111111";
const OTHER = "222222222222222222";
const teamOrders = pgTable("team_orders", {
  id: text("id").primaryKey(), status: text("status").notNull(),
  designRequestId: text("design_request_id"), discordThreadId: text("discord_thread_id"),
});
const designRequests = pgTable("design_requests", {
  id: text("id").primaryKey(), status: text("status").notNull(), discordThreadId: text("discord_thread_id"),
});
const rawSource = readFileSync(new URL("../src/lib/discord-project-archive.ts", import.meta.url), "utf8");
const source = ts.transpileModule(rawSource, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;

async function main() {
  const client = new PGlite();
  const db = drizzle(client);
  await client.exec("CREATE TABLE team_orders (id text PRIMARY KEY, status text NOT NULL, design_request_id text, discord_thread_id text); CREATE TABLE design_requests (id text PRIMARY KEY, status text NOT NULL, discord_thread_id text)");
  async function reset() {
    await client.exec("TRUNCATE team_orders, design_requests");
    await db.insert(designRequests).values({ id: "d1", status: "ordered", discordThreadId: THREAD });
    await db.insert(teamOrders).values({ id: "o1", status: "shipped", designRequestId: "d1", discordThreadId: THREAD });
  }
  const businessState = async () => JSON.stringify(await Promise.all([db.select().from(teamOrders), db.select().from(designRequests)]));
  function harness(options: {
    configured?: boolean;
    bot?: boolean;
    refresh?: () => Promise<{ ok: boolean; reason?: string }>;
    archive?: () => Promise<boolean>;
  } = {}) {
    const events: string[] = [];
    const background: Promise<unknown>[] = [];
    const dependencies: Record<string, unknown> = {
      "@vercel/functions": { waitUntil(promise: Promise<unknown>) { background.push(promise); } },
      "drizzle-orm": orm,
      "@/db": { dbEnabled: () => options.configured !== false, getDb: () => db },
      "@/db/schema": { teamOrders, designRequests },
      "@/lib/discord-bot": {
        discordBotEnabled: () => options.bot !== false,
        async archiveDiscordThread(threadId: string) {
          assert.equal(threadId, THREAD, "Only the saved canonical thread is archived");
          events.push("archive");
          return options.archive ? options.archive() : true;
        },
      },
      "@/lib/discord-project-summary": {
        async refreshDiscordThreadSummaries(threadId: string) {
          assert.equal(threadId, THREAD, "Summary refresh receives only the saved thread id");
          events.push("refresh");
          return options.refresh ? options.refresh() : { ok: true };
        },
      },
    };
    const evaluated = { exports: {} };
    runInNewContext(source, {
      module: evaluated, exports: evaluated.exports,
      require(name: string) {
        assert.ok(Object.hasOwn(dependencies, name), `Unlisted dependency cannot reach credentials/network: ${name}`);
        return dependencies[name];
      },
      fetch() { assert.fail("No live network calls are available"); },
    });
    return { api: evaluated.exports as typeof archiveModule, events, background };
  }

  try {
    await reset();
    const complete = harness();
    const before = await businessState();
    assert.equal((await complete.api.archiveCompletedTeamOrderDiscordThread("o1")).archived, true);
    assert.deepEqual(complete.events, ["refresh", "archive"], "Current summaries are refreshed before archiving");
    assert.equal(await businessState(), before, "Archive cleanup never changes orders or designs");

    for (const status of ["draft", "collecting", "submitted", "quoted", "paid", "in_production", "future_status"]) {
      await reset();
      await db.insert(teamOrders).values({ id: "o2", status, discordThreadId: THREAD });
      const active = harness();
      assert.equal((await active.api.archiveCompletedTeamOrderDiscordThread("o1")).reason, "active_order", `${status} sibling keeps the thread open`);
      assert.deepEqual(active.events, ["refresh"], "Completion summary still refreshes while the project stays open");
    }

    for (const status of ["pending_payment", "submitted", "in_design", "proof_sent", "changes_requested", "approved", "future_status"]) {
      await reset();
      await db.update(designRequests).set({ status }).where(orm.eq(designRequests.id, "d1"));
      const active = harness();
      assert.equal((await active.api.archiveCompletedTeamOrderDiscordThread("o1")).reason, "active_design", `${status} design keeps the project open`);
      assert.deepEqual(active.events, ["refresh"]);
    }

    for (const discordThreadId of [null, OTHER]) {
      await reset();
      await db.insert(teamOrders).values({ id: "o2", status: "paid", designRequestId: "d1", discordThreadId });
      const sibling = harness();
      assert.equal((await sibling.api.archiveCompletedTeamOrderDiscordThread("o1")).reason, "active_order", "Siblings sharing a design count even with missing or divergent saved threads");
      assert.deepEqual(sibling.events, ["refresh"]);
    }

    await reset();
    await db.insert(designRequests).values({ id: "d2", status: "changes_requested", discordThreadId: OTHER });
    await db.insert(teamOrders).values({ id: "o2", status: "shipped", designRequestId: "d2", discordThreadId: THREAD });
    const linkedElsewhere = harness();
    assert.equal((await linkedElsewhere.api.archiveCompletedTeamOrderDiscordThread("o1")).reason, "active_design", "An active linked design is checked even when saved on another thread");

    await reset();
    await db.insert(designRequests).values({ id: "d2", status: "proof_sent", discordThreadId: THREAD });
    const sharedDesign = harness();
    assert.equal((await sharedDesign.api.archiveCompletedTeamOrderDiscordThread("o1")).reason, "active_design", "An unrelated design sharing the actual thread also keeps it open");

    await reset();
    await db.insert(teamOrders).values({ id: "o2", status: "cancelled", designRequestId: "d1", discordThreadId: null });
    await db.insert(designRequests).values({ id: "d2", status: "cancelled", discordThreadId: THREAD });
    assert.equal((await harness().api.archiveCompletedTeamOrderDiscordThread("o1")).archived, true);

    await reset();
    await db.update(teamOrders).set({ discordThreadId: null });
    const fallback = harness();
    assert.equal((await fallback.api.archiveCompletedTeamOrderDiscordThread("o1")).archived, true, "The saved linked-design thread is the canonical fallback");
    assert.equal((await db.select().from(teamOrders))[0].discordThreadId, null, "Read-only resolution does not persist or create a thread");

    await db.update(designRequests).set({ discordThreadId: null });
    const missing = harness();
    assert.equal((await missing.api.archiveCompletedTeamOrderDiscordThread("o1")).reason, "missing_thread");
    assert.deepEqual(missing.events, []);
    assert.equal((await missing.api.archiveCompletedTeamOrderDiscordThread("missing")).reason, "missing_order");

    await reset();
    await db.delete(designRequests);
    const missingDesign = harness();
    assert.equal((await missingDesign.api.archiveCompletedTeamOrderDiscordThread("o1")).reason, "missing_linked_design");
    assert.deepEqual(missingDesign.events, ["refresh"]);

    await reset();
    const refreshFailure = harness({ refresh: async () => ({ ok: false, reason: "refresh_in_progress" }) });
    assert.equal((await refreshFailure.api.archiveCompletedTeamOrderDiscordThread("o1")).reason, "refresh_in_progress");
    assert.deepEqual(refreshFailure.events, ["refresh"], "A failed or incomplete summary refresh prevents archive");

    const newSibling = harness({ refresh: async () => {
      await db.insert(teamOrders).values({ id: "o2", status: "collecting", designRequestId: "d1", discordThreadId: null });
      return { ok: true };
    } });
    assert.equal((await newSibling.api.archiveCompletedTeamOrderDiscordThread("o1")).reason, "active_order", "The archive recheck sees siblings created during refresh");
    assert.deepEqual(newSibling.events, ["refresh"]);

    await reset();
    const changedLink = harness({ refresh: async () => {
      await db.update(teamOrders).set({ discordThreadId: OTHER }).where(orm.eq(teamOrders.id, "o1"));
      return { ok: true };
    } });
    assert.equal((await changedLink.api.archiveCompletedTeamOrderDiscordThread("o1")).reason, "thread_changed");
    assert.deepEqual(changedLink.events, ["refresh"]);

    await reset();
    assert.equal((await harness({ archive: async () => false }).api.archiveCompletedTeamOrderDiscordThread("o1")).reason, "archive_failed");
    assert.equal((await harness({ refresh: async () => { throw new Error("test refresh failure"); } }).api.archiveCompletedTeamOrderDiscordThread("o1")).reason, "archive_check_failed");
    for (const disabled of [{ configured: false }, { bot: false }]) {
      const unavailable = harness(disabled);
      assert.equal((await unavailable.api.archiveCompletedTeamOrderDiscordThread("o1")).reason, "integration_unavailable");
      unavailable.api.scheduleCompletedTeamOrderDiscordArchive("o1");
      assert.deepEqual(unavailable.events, []);
      assert.deepEqual(unavailable.background, []);
    }

    const scheduled = harness();
    assert.equal(scheduled.api.scheduleCompletedTeamOrderDiscordArchive("o1"), undefined);
    assert.equal(scheduled.background.length, 1, "Background completion is retained by the platform");
    await Promise.all(scheduled.background);
    assert.deepEqual(scheduled.events, ["refresh", "archive"]);

    const fulfillment = readFileSync(new URL("../src/lib/fulfillment.ts", import.meta.url), "utf8");
    assert.equal((fulfillment.match(/scheduleDiscordOrderSummaryRefresh\(/g) ?? []).length, 2, "Shipment and pickup refresh project summaries without closing the thread");
    assert.doesNotMatch(fulfillment, /discord-project-archive|archiveDiscordThread\(|ensureTeamOrderDiscordThread\(/);
    assert.doesNotMatch(rawSource, /unarchiveDiscordThread|createDesignThread|ensureTeamOrderDiscordThread|manageToken|shippingAddress|contactEmail/);
    console.log("PASS: safe shared-project archive checks, fresh summaries before archive, active sibling/design protection, missing/changed links, refresh races/failures, and unchanged business data.");
  } finally {
    await client.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
