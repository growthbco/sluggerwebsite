import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { getTableConfig } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../src/db/schema";
import { designerSchedules } from "../src/db/designer-schedule-schema";
import { loadModule } from "./load-module";

const design = "10000000-0000-4000-8000-000000000001";
const order = "20000000-0000-4000-8000-000000000002";
const thread = "123456789012345678";
const phone = "+13525550110";

async function seed(pg: PGlite) {
  // Use the storefront column names, types and enums. External integrations own
  // voice_calls and discord_vendor_threads, which have no storefront migrations.
  for (const e of [schema.designRequestStatus, schema.teamOrderStatus, schema.orderType, schema.orderStatus]) {
    await pg.exec(`create type ${e.enumName} as enum (${e.enumValues.map(v => `'${v}'`).join(",")})`);
  }
  for (const table of [
    schema.designRequests, schema.teamOrders, schema.teams, schema.teamOrderRoster,
    schema.teamOrderAddons, schema.customInvoices, schema.orders, schema.orderIssueReports,
    schema.inboxAssignments, schema.crmActivity, schema.smsContacts, schema.smsMessages,
    schema.scheduledSms, designerSchedules,
  ]) {
    const { name, columns } = getTableConfig(table);
    await pg.exec(`create table ${name} (${columns.map(c => `"${c.name}" ${c.getSQLType()}`).join(",")})`);
  }
  await pg.exec(`
    create table voice_calls (caller_phone text, started_at timestamptz, followed_up_at timestamptz, urgent boolean);
    create table discord_vendor_threads (old_thread_id text, new_thread_id text, completed_at timestamptz);
    insert into design_requests (id,reference,status,contact_email,contact_phone,discord_thread_id,
      created_at,updated_at,approved_at,ordered_at,proof_review_urls,messages,change_requests)
      values ('${design}','DR-TEST01','ordered',' Coach@example.invalid ','(352) 555-0110','${thread}',
        now()-interval '120 days',now()-interval '90 days',now()-interval '110 days',now()-interval '100 days',
        '["proof.png"]','[]','[]');
    insert into team_orders (id,reference,design_request_id,status,contact_email,contact_phone,discord_thread_id,
      created_at,updated_at,invoice_paid_at,shipped_at,delivered_at,self_entry_open)
      values ('${order}','TO-TEST01','${design}','shipped','coach@example.invalid','${phone}','${thread}',
        now()-interval '100 days',now()-interval '82 days',now()-interval '94 days',now()-interval '90 days',
        now()-interval '85 days',false);
  `);
}

test("design cleanup checks the live request, order and conversations again before writing", async t => {
  const pg = new PGlite();
  t.after(() => pg.close());
  await seed(pg);
  const db = drizzle(pg);
  const policy = loadModule<typeof import("../src/lib/design-cleanup")>("src/lib/design-cleanup.ts", {
    "@/db": { getDb: () => db },
  });
  const [candidate] = await policy.archiveCandidates();
  assert.equal(candidate.id, design);
  assert.equal(candidate.orderId, order);
  const group = async () => (await policy.loadDesignGroups()).get(design);
  assert.deepEqual(await group(), { group: "completed", ready: true });

  // Start each scenario from the same eligible snapshot, just as an update can
  // arrive while Gmail and Discord are being checked outside the transaction.
  async function scenario(change: string, check: () => Promise<void>) {
    await pg.exec("begin");
    try {
      await pg.exec(change);
      await check();
    } finally {
      await pg.exec("rollback");
    }
  }
  await t.test("unresolved work stays active, including an old delivery dispute with no issue ticket", async () => {
    for (const change of [
      "update team_orders set invoice_paid_at=null",
      "update team_orders set delivered_at=null",
      "update team_orders set status='in_production'",
      "update team_orders set additional_shipments='[{}]'",
      "update design_requests set follow_up_snoozed_until=now()+interval '1 day'",
      "update design_requests set messages=jsonb_build_array(jsonb_build_object('from','client','at',now()))",
      "insert into order_issue_reports(order_reference,status) values (' to-test01 ','reviewing')",
      "insert into order_issue_reports(email,status) values ('COACH@example.invalid','needs_information')",
      `insert into sms_messages(phone,direction,body,created_at) values ('${phone}','in','Package never arrived',now()-interval '80 days')`,
      `insert into sms_messages(phone,direction,body,created_at) values ('${phone}','out','Working on your replacement',now())`,
      `insert into sms_contacts(phone,follow_up_status) values ('${phone}','needs_gary')`,
      `insert into scheduled_sms(phone,status) values ('${phone}','pending')`,
      `insert into voice_calls(caller_phone,started_at) values ('${phone}',now())`,
      `insert into inbox_assignments(thread,channel,due) values ('${phone}','sms',current_date)`,
      `insert into inbox_assignments(thread,channel,assignee) values ('${design}','email','owner')`,
      "insert into crm_activity(email,created_at) values ('coach@example.invalid',now())",
      `insert into designer_schedules(project_key,print_files_due) values ('order:${order}',current_date)`,
      `insert into team_order_addons(team_order_id,status) values ('${order}','pending')`,
      `insert into team_orders(id,design_request_id,status) values (gen_random_uuid(),'${design}','paid')`,
      `insert into team_orders(id,discord_thread_id,status) values (gen_random_uuid(),'${thread}','paid')`,
      `insert into design_requests(id,discord_thread_id) values (gen_random_uuid(),'${thread}')`,
      `insert into teams(store_thread_id) values ('${thread}')`,
      `insert into discord_vendor_threads(old_thread_id) values ('${thread}')`,
      "insert into team_orders(id,contact_email,status) values (gen_random_uuid(),'coach@example.invalid','quoted')",
    ]) {
      await scenario(change, async () => {
        assert.equal(await group(), undefined, change);
        assert.equal(await policy.archiveIfStillQuiet(candidate), false, change);
      });
    }
  });

  await t.test("recent or incomplete history cannot be archived", async () => {
    for (const change of [
      "update team_orders set delivered_at=now()-interval '59 days'",
      "update team_orders set updated_at=now()",
      "update design_requests set updated_at=now()",
      "update design_requests set discord_thread_id=null",
      "update design_requests set contact_phone=null",
    ]) {
      await scenario(change, async () => {
        assert.deepEqual(await policy.archiveCandidates(), [], change);
        assert.equal(await policy.archiveIfStillQuiet(candidate), false, change);
      });
    }
  });

  await t.test("a recent automated delivery text permits Completed but prevents automatic archive", async () => {
    await scenario(`insert into sms_messages(phone,direction,staff,body,created_at)
      values ('${phone}','out','System','Delivered. Reply STOP',now())`, async () => {
      assert.deepEqual(await group(), { group: "completed", ready: false });
      assert.deepEqual(await policy.archiveCandidates(), []);
      assert.equal(await policy.archiveIfStillQuiet(candidate), false);
    });
  });

  await t.test("even a still-eligible design or order edited since the preview requires a fresh check", async () => {
    for (const table of ["design_requests", "team_orders"]) {
      await scenario(`update ${table} set updated_at=updated_at+interval '1 microsecond'`, async () => {
        assert.equal((await policy.archiveCandidates()).length, 1);
        assert.equal(await policy.archiveIfStillQuiet(candidate), false);
      });
    }
  });

  await t.test("an approved empty roster goes to review only and returns to active once work resumes", async () => {
    await scenario(`
      update design_requests set status='approved',ordered_at=null;
      update team_orders set status='collecting',invoice_paid_at=null,shipped_at=null,delivered_at=null;
    `, async () => {
      assert.deepEqual(await group(), { group: "review", ready: false });
      assert.deepEqual(await policy.archiveCandidates(), []);
      assert.equal(await policy.archiveIfStillQuiet(candidate), false);
      await pg.exec(`insert into team_order_roster(team_order_id) values ('${order}')`);
      assert.equal(await group(), undefined);
    });
  });

  await t.test("archive is idempotent and changes only the two reversible fields of the selected design", async () => {
    // A second, equally eligible design must not be archived with the target.
    await pg.exec(`
      insert into design_requests (id,reference,status,contact_email,contact_phone,discord_thread_id,
        created_at,updated_at,approved_at,ordered_at)
        select gen_random_uuid(),'DR-TEST02',status,'other@example.invalid','3525550112','223456789012345678',
          created_at,updated_at,approved_at,ordered_at from design_requests;
      insert into team_orders (id,reference,design_request_id,status,contact_email,contact_phone,discord_thread_id,
        created_at,updated_at,invoice_paid_at,shipped_at,delivered_at,self_entry_open)
        select gen_random_uuid(),'TO-TEST02',d.id,o.status,d.contact_email,d.contact_phone,d.discord_thread_id,
          o.created_at,o.updated_at,o.invoice_paid_at,o.shipped_at,o.delivered_at,o.self_entry_open
          from team_orders o cross join design_requests d where d.reference='DR-TEST02';
    `);
    assert.equal((await policy.archiveCandidates()).length, 2);
    const snapshot = async () => (await pg.query(`
      select to_jsonb(d)-'archived_at'-'archived_note' as design, to_jsonb(o) as team_order
      from design_requests d join team_orders o on d.id=o.design_request_id order by d.id
    `)).rows;
    const before = await snapshot();
    assert.equal(await policy.archiveIfStillQuiet(candidate), true);
    assert.equal(await policy.archiveIfStillQuiet(candidate), false);
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual((await pg.query("select reference,archived_note from design_requests where archived_at is not null")).rows,
      [{ reference: "DR-TEST01", archived_note: policy.CLEANUP_NOTE }]);
    assert.deepEqual((await policy.archiveCandidates()).map(c => c.reference), ["DR-TEST02"]);
  });
});
