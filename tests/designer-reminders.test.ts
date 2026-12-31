import assert from "node:assert/strict";
import { test } from "node:test";
import * as schema from "../src/db/schema";
import { loadModule } from "./load-module";

test("daily follow-ups leave first proofs alone and still flag stalled inbound shipments", async t => {
  const original = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "fixture";
  t.after(() => {
    if (original === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = original;
  });

  const overdue = {
    id: "design", reference: "DR-OLD", teamName: "Old design", waitingHours: 2400,
    discordThreadId: "design-thread",
  };
  const posts: string[] = [];
  const empty = async () => [];
  const db = {
    select: (fields?: unknown) => ({
      from: (table: unknown) => ({
        innerJoin() { return this; },
        where: async () => table === schema.teamOrders && !fields ? [{
          id: "order", reference: "TO-SHIP", teamName: "Shipment", inboundTrackingNumber: "test",
          inboundTrackingAddedAt: new Date(Date.now() - 72 * 3600000),
        }] : [],
      }),
    }),
    update: () => ({ set: () => ({ where: empty }) }),
  };
  const { GET } = loadModule<typeof import("../src/app/api/cron/follow-ups/route")>(
    "src/app/api/cron/follow-ups/route.ts", {
      "@/db": { getDb: () => db, dbEnabled: () => true },
      "@/db/schema": schema,
      "@/lib/customer-crm": {}, "@/lib/customers": {}, "@/lib/sms": {}, "@/lib/email": {},
      "@/lib/proof-follow-up": {}, "@/lib/team-order-invoicing": {},
      "@/lib/design-lab-assets": { healMissingSheets: empty },
      "@/lib/delivery-recording": { syncOutstandingDeliveries: empty },
      "@/lib/team-orders": { ensureTeamOrderDiscordThread: async () => "shipping-thread" },
      "@/lib/shippo": { getLiveTracking: async () => ({ status: "Label created" }) },
      "@/lib/discord": { postDesignThreadUpdate: async ({ threadId }: { threadId: string }) => {
        posts.push(threadId);
        return true;
      } },
      "@/lib/follow-ups": {
        findProofFollowUpCandidates: empty, findProofCloseoutCandidates: empty,
        findInvoiceReminderCandidates: empty, findAiLeadFollowUpCandidates: empty,
        findSeasonalReengagementCandidates: empty, findReferralPromptCandidates: empty,
        findReorderCandidates: empty, findReviewRequestCandidates: empty, findOrderReviewCandidates: empty,
        // Reintroducing the old first-proof loop would send this reminder.
        findStaleDesigns: async () => [overdue], recordDesignerReminder: empty,
      },
    },
  );
  for (const dryRun of [true, false]) {
    const response = await GET(new Request("https://example.invalid/api/cron/follow-ups" + (dryRun ? "?dryRun=1" : ""), {
      headers: { authorization: "Bearer fixture" },
    }));
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(result.designerReminders, []);
    assert.equal(result.inboundStalls[0].reference, "TO-SHIP");
    assert.deepEqual(posts, dryRun ? [] : ["shipping-thread"]);
  }
});
