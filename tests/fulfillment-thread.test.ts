import assert from "node:assert/strict";
import { test } from "node:test";
import * as schema from "../src/db/schema";
import { loadModule } from "./load-module";

test("shipping and local pickup refresh Discord summaries without closing the project", async () => {
  const events: string[] = [];
  const order = { id: "order", reference: "TO-TEST", localPickup: true, status: "paid" };
  const db = {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [order] }) }) }),
    update: () => ({ set: () => ({ where: () => ({ returning: async () => [order] }) }) }),
  };
  const { markShipped, markCustomerPickedUp } = loadModule<typeof import("../src/lib/fulfillment")>(
    "src/lib/fulfillment.ts", {
      "@/db": { getDb: () => db }, "@/db/schema": schema,
      "@/lib/discord-project-summary": {
        scheduleDiscordOrderSummaryRefresh: (id: string) => events.push("refresh " + id),
      },
      "@/lib/discord-project-archive": {
        scheduleCompletedTeamOrderDiscordArchive: () => events.push("archive"),
      },
      "@/lib/tracking": { trackingUrlFor: () => "https://example.invalid", carrierFor: () => "test" },
      "@/lib/customer-policy": { claimDeadlineFromDelivery: () => new Date(), formatCustomerDate: () => "later" },
      "@/lib/shippo": { registerTrackingWebhook: async () => {} },
      "@/lib/email": { emailOrderShipped: async () => true },
      "@/lib/sms": { sendFollowUpSms: async () => true, smsIfConsented: async () => true },
    },
  );
  assert.equal(await markShipped("team_order", order.id, ""), null);
  assert.deepEqual(events, []);
  assert.equal((await markShipped("team_order", order.id, "TRACK"))?.emailed, true);
  assert.deepEqual(events, ["refresh order"]);
  events.length = 0;
  assert.equal((await markCustomerPickedUp(order.id)).ok, true);
  assert.deepEqual(events, ["refresh order"]);
});
