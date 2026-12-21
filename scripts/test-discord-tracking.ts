import assert from "node:assert/strict";
import { discordTracking } from "../src/lib/discord-tracking";
import { inboundTrackingUrlFor } from "../src/lib/tracking";

const examples = [
  "Shipped via FedEx. FedEx tracking # 123456789012",
  "DHL Express AWB: 0123456789",
  "USPS # 9400111899223334445566",
  "1z999aa10123456784. Also UPS 1Z999AA10123456784.",
].join("\n");
const labels = discordTracking(examples);
assert.deepEqual(labels, [
  { number: "123456789012", carrier: "FedEx" },
  { number: "0123456789", carrier: "DHL" },
  { number: "9400111899223334445566", carrier: "USPS" },
  { number: "1Z999AA10123456784", carrier: "UPS" },
]);
assert.deepEqual(labels.map(l => new URL(inboundTrackingUrlFor(l.number, l.carrier)).hostname),
  ["www.fedex.com", "www.dhl.com", "tools.usps.com", "www.ups.com"]);
for (const text of ["Call 3525550110", "Order 123456789012", "FedEx 123456789", "USPS 123456789012", "DHL 123456789012", "1Z999AA10123456784X"]) {
  assert.deepEqual(discordTracking(text), []);
}
console.log("Passed Discord tracking suggestions, carrier links, deduplication and ambiguous number checks.");
