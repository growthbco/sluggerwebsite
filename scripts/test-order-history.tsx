/** Offline only. Exercise the real history queries on an in-memory Postgres DB. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { drizzle } from "drizzle-orm/pglite";
import { renderToStaticMarkup } from "react-dom/server";
import * as schema from "../src/db/schema";
import { discordProjectSummaries } from "../src/db/discord-summary-schema";
import { canAccessApi } from "../src/lib/admin-auth";
import { loadOrderHistory, recordInvoiceEmail } from "../src/lib/order-history";
import { OrderHistoryList } from "../src/components/order-history-list";

async function main() {
  const page = readFileSync("src/app/admin/team-order/[id]/page.tsx", "utf8");
  assert.match(page, /canAccessApi\(session.role, "money"\) && <AdminOrderHistory[^>]+design=\{design\}/);
  for (const role of ["owner", "staff", "designer", "follow_up"] as const) {
    assert.equal(canAccessApi(role, "money"), role === "owner" || role === "staff");
  }
  const sql = new PGlite();
  try {
    const tables = { ...schema, discordProjectSummaries };
    for (const ddl of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(tables))) await sql.exec(ddl);
    const local = drizzle(sql);
    const db = local as unknown as Parameters<typeof loadOrderHistory>[0] & NonNullable<Parameters<typeof recordInvoiceEmail>[3]>;
    const common = { contactEmail: "team@example.test", contactName: "Test", contactPhone: "352-555-0110", teamName: "Team" };
    const paid = new Date("2026-12-20T15:22:33Z");
    const [design] = await local.insert(schema.designRequests).values({
      ...common, reference: "DR-ART", statusToken: "private-design-token", discordThreadId: "thread",
      approvedAt: paid, proofSentAt: paid, messages: [
        { from: "client", at: paid.toISOString(), text: "Looks good!" },
        { from: "designer", at: "bad-date", text: "No date" },
      ],
      changeRequests: [{ at: paid.toISOString(), generalNote: "Enlarge crest" }],
    }).returning();
    const [order] = await local.insert(schema.teamOrders).values({
      ...common, reference: "TO-123", designRequestId: design.id, depositPaidAt: paid, invoicePaidAt: paid,
      invoiceUrl: "https://example.test/private-payment-link", status: "shipped",
    }).returning();
    const [addon] = await local.insert(schema.teamOrderAddons).values({
      teamOrderId: order.id, rows: [], totalCents: 500, status: "paid", paidAt: paid,
    }).returning();
    const [pending] = await local.insert(schema.teamOrderAddons).values({
      teamOrderId: order.id, rows: [], totalCents: 500, status: "pending", stripeCheckoutSessionId: "cs_addon",
    }).returning();
    const sms = { direction: "in", phone: "+13525550110" };
    await local.insert(schema.smsMessages).values([
      { ...sms, body: "TO-123: Correct." },
      { ...sms, body: "TO-123OTHER: Unrelated order" },
      { ...sms, body: "Unrelated contact conversation" },
      { ...sms, body: "TO-123: Unrelated phone", phone: "+13525550111" },
      { ...sms, direction: "out", body: "Your bill " + order.invoiceUrl },
      { ...sms, direction: "out", body: "Proof https://example.test/design/status/private-design-token." },
    ]);
    const crm = { email: common.contactEmail, actor: "Staff" };
    await local.insert(schema.crmActivity).values([
      { ...crm, action: "Reminder failed", detail: { order: order.reference, note: "balance · round 1" } },
      { ...crm, action: "Reminder sent", detail: { order: design.reference, note: "proof · round 2" } },
      { ...crm, action: "Reminder sent", detail: { order: "TO-123OTHER", note: "Unrelated" } },
      { ...crm, action: "Invoice pricing reviewed", detail: { teamOrderId: order.id, stage: "deposit", reason: "Returning team" } },
    ]);
    await local.insert(discordProjectSummaries).values([
      { threadId: "thread", projectKey: "order:" + order.id, createPending: true, syncedAt: paid },
      { threadId: "thread", projectKey: "design:" + design.id, lastError: "pin_failed" },
      { threadId: "thread", projectKey: "order:other", lastError: "api_error" },
      { threadId: "another", projectKey: "order:" + order.id, lastError: "api_error" },
    ]);
    await local.insert(schema.operationalEvents).values(["cs_other", "cs_addon"].map(sessionId => ({
      fingerprint: sessionId, title: "Unrelated raw error", kind: "webhook_failed", context: { sessionId },
    })));
    const input = { order, design, addons: [addon, pending] };
    const before = await loadOrderHistory(db, input);
    assert.match(before.notes.join(" "), /Email send unconfirmed/);
    await recordInvoiceEmail(order, "deposit", true, db);
    await recordInvoiceEmail(order, "balance", false, db);
    const result = await loadOrderHistory(db, input);
    assert.deepEqual(result.notes, []);
    const events = result.events;
    const titles = events.map(e => e.title);
    assert.deepEqual(events, [...events].sort((a, b) => b.at.localeCompare(a.at)));
    assert.ok(titles.includes("Full payment recorded") && !titles.includes("Deposit recorded"));
    assert.equal(titles.filter(t => t === "Add-on payment recorded").length, 1);
    assert.equal(titles.filter(t => t === "Payment processing alert").length, 1);
    assert.equal(events.filter(e => e.channel === "Texts").length, 3);
    assert.equal(events.filter(e => e.channel === "Discord").length, 3);
    assert.ok(events.some(e => e.title === "Order summary unconfirmed" && e.issue));
    assert.ok(events.some(e => e.title === "Design summary pin failed" && e.issue));
    assert.ok(events.some(e => e.title === "Invoice pricing reviewed" && e.detail === "Staff · Deposit · Returning team"));
    assert.ok(events.some(e => e.title === "Invoice email accepted" && !e.issue));
    assert.ok(events.some(e => e.title === "Invoice email unconfirmed" && e.issue));
    assert.ok(events.some(e => e.title === "Invoice reminder failed" && e.issue));
    assert.ok(events.some(e => e.title === "Proof reminder sent" && e.channel === "Artwork"));
    assert.ok(events.some(e => e.detail === "Looks good!") && events.some(e => e.detail === "Enlarge crest"));
    assert.doesNotMatch(JSON.stringify(result), /Unrelated|private-|No date|cs_addon|delivered/i);
    const html = renderToStaticMarkup(<OrderHistoryList {...result} />);
    assert.match(html, /Filter order history/);
    assert.match(html, /Show older events/);
    const [attempt] = await local.insert(schema.crmActivity).values([
      { ...crm, action: "Receipt email unconfirmed", detail: { teamOrderId: order.id, stage: "full", paidAt: paid.toISOString() } },
      { ...crm, action: "Discord handoff unconfirmed", detail: { teamOrderId: order.id, stage: "full" } },
      { ...crm, action: "Proof email accepted", detail: { designRequestId: design.id, proofAt: paid.toISOString() } },
      { ...crm, action: "Proof email unconfirmed", detail: { designRequestId: "other", proofAt: paid.toISOString() } },
    ]).returning();
    const retryable = await loadOrderHistory(db, { ...input, order: { ...order, status: "paid" } });
    const actions = retryable.events.filter(e => e.retry);
    assert.equal(actions.length, 1);
    assert.equal(actions[0].retry?.eventId, attempt.id);
    assert.equal(actions[0].retry?.recipient, common.contactEmail);
    assert.ok(retryable.events.some(e => e.title === "Proof email accepted"));
    assert.ok(!retryable.events.some(e => e.title === "Proof email unconfirmed"));
    assert.ok(retryable.events.some(e => e.title === "Discord handoff unconfirmed" && e.issue && e.discordSummary === "#discord-summary"));
    assert.ok(retryable.events.some(e => e.discordSummary === "/admin/design-requests/" + design.id + "#discord-summary"));
    await local.insert(schema.crmActivity).values({ ...crm, action: "Receipt email accepted",
      detail: { teamOrderId: order.id, stage: "full", paidAt: paid.toISOString(), retryOf: attempt.id } });
    const resolved = await loadOrderHistory(db, input);
    assert.ok(!resolved.events.some(e => e.retry || (e.issue && e.title === "Receipt email unconfirmed")));
    assert.ok(resolved.events.some(e => e.title === "Receipt email accepted" && e.detail.includes("Retried by Staff")));
    const split = await loadOrderHistory(db, { ...input, order: { ...order, invoicePaidAt: new Date(+paid + 1000) } });
    assert.equal(split.events.filter(e => /^(Deposit|Balance) recorded/.test(e.title)).length, 2);
    await sql.exec("DROP TABLE discord_project_summaries");
    const partial = await loadOrderHistory(db, { ...input, design: { ...design, id: "unrelated" },
      order: { ...order, discordThreadId: "thread", depositPaidAt: null, invoicePaidAt: null } });
    assert.ok(partial.notes.includes("Discord history unavailable."));
    assert.ok(partial.events.some(e => e.title === "Invoice email accepted"));
    assert.doesNotMatch(JSON.stringify(partial), /Looks good!|Proof reminder|Full payment recorded|Enlarge crest/);
    console.log("Order history passed: scope, privacy, email outcomes, failures, payments and partial availability.");
  } finally {
    await sql.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
