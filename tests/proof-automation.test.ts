import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../src/db/schema";
import * as policy from "../src/lib/proof-follow-up-policy";
import { paused } from "../src/lib/customer-crm";
import { loadModule } from "./load-module";

test("outside replies and stale proof snapshots stop both reminder claims and reviewed archives", async t => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const db = drizzle(pg);
  for (const table of [schema.designRequests, schema.teamOrders, schema.crmActivity]) {
    const { name, columns } = getTableConfig(table);
    await pg.exec(`CREATE TABLE ${name} (${columns.map(c =>
      `"${c.name}" ${c.name === "status" ? "text" : c.getSQLType()}`).join(",")})`);
  }
  const id = "10000000-0000-0000-0000-000000000001";
  const proofSentAt = new Date(Date.now() - 15 * 86400000);
  await db.insert(schema.designRequests).values({
    id, reference: "TEST", teamName: "Fixture", contactName: "Coach", contactEmail: "coach@example.invalid",
    status: "proof_sent", statusToken: "fixture", proofSentAt, followUpsSent: 0, messages: [],
  });
  let reply = false;
  let error = false;
  const shared = {
    "@/db": { getDb: () => db }, "@/db/schema": schema, "@/lib/proof-follow-up-policy": policy,
  };
  const follow = loadModule<typeof import("../src/lib/follow-ups")>("src/lib/follow-ups.ts", {
    ...shared, "@/lib/team-invoice-destination": {}, "@/lib/sms": {}, "@/lib/customer-crm": { paused },
    "@/lib/proof-contact": { protectedProofIds: async () => {
      if (error) throw new Error("Offline");
      return new Set(reply ? [id] : []);
    } },
  });
  let archived = 0;
  const { markDesignUnresponsive } = loadModule<typeof import("../src/lib/design-requests")>("src/lib/design-requests.ts", {
    "@/lib/artwork-review": loadModule("src/lib/artwork-review.ts", {}),
    ...shared, "@/lib/follow-ups": follow,
    "@/lib/approved-design-options": {}, "@/lib/branding-choice": {}, "@/lib/garment-price-guard": {},
    "@/lib/design-revision-limits": {}, "@/lib/design-revision-locks": {}, "@/lib/ai-concept-handoff": {},
    "@/lib/discord": { postDesignThreadUpdate: async () => {} },
    "@/lib/discord-bot": { setThreadStageTag: async () => {}, archiveDiscordThread: async () => archived++ },
  });

  const [reminder] = await follow.findProofFollowUpCandidates();
  const canClaim = async () => (await db.execute(sql`SELECT 1 FROM design_requests
    WHERE ${await follow.automaticProofGuard(reminder)}`)).rows.length > 0;
  assert.equal(await canClaim(), true);
  reply = true;
  assert.deepEqual(await follow.findProofFollowUpCandidates(), []);
  assert.equal(await canClaim(), false);
  reply = false;
  await pg.exec("INSERT INTO crm_activity(email, action) VALUES ('coach@example.invalid', 'Reminders paused')");
  assert.equal(await canClaim(), false);
  await pg.exec("UPDATE crm_activity SET action='Reminders resumed'");
  await pg.query("INSERT INTO team_orders(design_request_id, deposit_paid_at) VALUES ($1, now())", [id]);
  assert.equal(await canClaim(), false);
  await pg.exec("UPDATE team_orders SET deposit_paid_at=NULL");
  assert.equal(await canClaim(), true);
  const guard = await follow.automaticProofGuard(reminder);
  await pg.exec(`UPDATE design_requests SET messages='[{"from":"client","text":"Please revise","at":"${new Date().toISOString()}"}]'`);
  assert.equal((await db.execute(sql`SELECT 1 FROM design_requests WHERE ${guard}`)).rows.length, 0);
  assert.deepEqual(await follow.findProofFollowUpCandidates(), []);

  await pg.exec(`UPDATE design_requests SET messages='[]', follow_ups_sent=3, last_follow_up_at=now() - interval '5 days'`);
  const [closeout] = await follow.findProofCloseoutCandidates();
  assert.ok(closeout);
  const close = async () => (await markDesignUnresponsive(id, closeout)).ok;
  reply = true;
  assert.deepEqual(await follow.findProofCloseoutCandidates(), []);
  assert.equal(await close(), false);
  reply = false;
  error = true;
  const log = t.mock.method(console, "error", () => {});
  assert.equal(await close(), false);
  log.mock.restore();
  error = false;
  await pg.exec("UPDATE design_requests SET follow_up_snoozed_until=now() + interval '7 days'");
  assert.equal(await close(), false);
  await pg.exec("UPDATE design_requests SET follow_up_snoozed_until=NULL, proof_sent_at=now()");
  assert.equal(await close(), false);
  assert.equal(archived, 0);
  await db.update(schema.designRequests).set({ proofSentAt });
  assert.equal(await close(), true);
  assert.equal(await close(), false);
  assert.equal(archived, 1);
  reply = true;
  await pg.exec("UPDATE design_requests SET archived_at=NULL");
  assert.equal((await markDesignUnresponsive(id)).ok, true, "explicit staff action is independent");
});
