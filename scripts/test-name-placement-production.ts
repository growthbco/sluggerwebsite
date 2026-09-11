import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildCustomerOrderSpec, applyNamePlacementDisplay, applyStaffRushServiceDisplay, type CustomerOrderSpec } from "../src/lib/order-spec";
import { computeTeamOrderQuote } from "../src/lib/team-order-pricing";
import { namePlacementInstructions, namePlacementLabel, resolveNamePlacement, type NamePlacementOrder } from "../src/lib/name-placement";
import { postAddonToDesignerDiscord, postTeamOrderPaidToDiscord, postTeamOrderToDiscord } from "../src/lib/discord";

const sourceRoster = [
  { playerName: "Nickname Sentinel", playerNumber: "18", sizes: { jersey: "L" }, quantity: 2 },
  { playerName: "", playerNumber: "11", sizes: { jersey: "M" }, quantity: 1 },
];
const originalRoster = structuredClone(sourceRoster);
const baseOrder = { teamName: "Bowling placement test", sport: "Bowling", items: ["jersey"], jerseyStyle: "Full-button" };
const quote = computeTeamOrderQuote(baseOrder, sourceRoster);
const baseSpec = buildCustomerOrderSpec(baseOrder, sourceRoster, { colors: "Keep approved red", designs: [{ label: "Approved proof", image: "https://example.invalid/proof.png" }] }, quote);
const cases: Array<NamePlacementOrder> = [
  { requiresNames: true, namePlacement: "front" },
  { requiresNames: true, namePlacement: "back" },
  { requiresNames: false, namePlacement: "none" },
  { requiresNames: true, namePlacement: null },
  { requiresNames: false, namePlacement: null },
  // A stale explicit side cannot override an established no-names order.
  { requiresNames: false, namePlacement: "front" },
];
for (const placement of cases) {
  const spec = buildCustomerOrderSpec({ ...baseOrder, ...placement }, sourceRoster, null, quote);
  assert.equal(spec.namePlacement, resolveNamePlacement(placement));
  assert.equal(spec.namePlacementLabel, namePlacementLabel(placement));
  assert.equal(spec.pieceCount, 3);
  assert.deepEqual(spec.priceLines, quote.lines, "Placement must not change pricing");
}
assert.equal(baseSpec.namePlacement, null, "Legacy bowling must not be silently converted to front");
assert.match(baseSpec.namePlacementLabel!, /Follow approved proof/);
assert.deepEqual(sourceRoster, originalRoster, "Spec creation must retain source roster identifiers");

// Existing version-1 acceptance snapshots do not acquire a new placement, even
// when a separate staff-authorized Rush display overlay is applied.
const legacySpec: CustomerOrderSpec = { ...baseSpec };
delete legacySpec.namePlacement;
delete legacySpec.namePlacementLabel;
Object.freeze(legacySpec);
const legacyBefore = structuredClone(legacySpec);
const currentSpec = buildCustomerOrderSpec({ ...baseOrder, namePlacement: "front", requiresNames: true, rushShipping: true }, sourceRoster, null, quote);
const overlaid = applyStaffRushServiceDisplay(legacySpec, currentSpec, { rushShipping: true, rushFeeOverrideCents: 0 });
assert.equal(Object.hasOwn(overlaid, "namePlacement"), false);
assert.equal(Object.hasOwn(overlaid, "namePlacementLabel"), false);
assert.deepEqual(legacySpec, legacyBefore);
assert.strictEqual(overlaid.designs, legacySpec.designs);

// A pre-payment placement change must not disappear when the paid page starts
// using the accepted quote. This is a display overlay, never a snapshot rewrite.
const acceptedFrontSpec = Object.freeze({ ...baseSpec, namePlacement: "front" as const, namePlacementLabel: "Front" });
const acceptedBefore = structuredClone(acceptedFrontSpec);
for (const placement of ["none", "front", "back"] as const) {
  const displayed = applyNamePlacementDisplay(acceptedFrontSpec, { namePlacement: placement, requiresNames: placement !== "none" });
  assert.equal(displayed.namePlacement, placement);
  assert.equal(displayed.namePlacementLabel, placement === "none" ? "No names" : placement === "front" ? "Front" : "Back");
  assert.deepEqual({ ...displayed, namePlacement: "front", namePlacementLabel: "Front" }, acceptedBefore, "Only placement display may change");
  assert.strictEqual(displayed.designs, acceptedFrontSpec.designs);
  assert.strictEqual(displayed.priceLines, acceptedFrontSpec.priceLines);
}
assert.deepEqual(acceptedFrontSpec, acceptedBefore, "Accepted snapshot stays unchanged");
for (const namePlacement of [null, undefined, "invalid"]) {
  assert.strictEqual(applyNamePlacementDisplay(legacySpec, { namePlacement, requiresNames: true }), legacySpec, "Legacy display is not rewritten");
}
const manageSection = readFileSync(new URL("../src/components/team-order-manage-section.tsx", import.meta.url), "utf8");
assert.match(manageSection, /applyNamePlacementDisplay\(applyStaffRushServiceDisplay\(order\.specSnapshot, liveOrderSpec, order\), order\)/);

type Posted = { embeds: Array<{ title: string; description?: string; fields?: Array<{ name: string; value: string }> }> };
const allEmbeds = (posts: Posted[]) => posts.flatMap((post) => post.embeds);
const allFields = (posts: Posted[]) => allEmbeds(posts).flatMap((embed) => embed.fields ?? []);
const postedRosterText = (posts: Posted[]) => allEmbeds(posts).filter((embed) => embed.title.includes("roster —")).map((embed) => embed.description ?? "").join("\n");
async function verifyDiscord() {
  const originalFetch = globalThis.fetch;
  const originalWebhook = process.env.DISCORD_DESIGN_REQUESTS_WEBHOOK_URL;
  const originalDatabase = process.env.DATABASE_URL;
  const posts: Posted[] = [];
  process.env.DISCORD_DESIGN_REQUESTS_WEBHOOK_URL = "https://example.invalid/name-placement-test-only";
  delete process.env.DATABASE_URL;
  globalThis.fetch = (async (input, init) => {
    assert.match(String(input), /^https:\/\/example\.invalid\/name-placement-test-only\?thread_id=test-thread$/);
    assert.equal(init?.method, "POST");
    posts.push(JSON.parse(String(init?.body)) as Posted);
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  try {
    const roster = sourceRoster.map((row) => ({ name: row.playerName, number: row.playerNumber, sizes: row.sizes, quantity: row.quantity }));
    const original = structuredClone(roster);
    for (const placement of cases) {
      posts.length = 0;
      const initial = { ...baseOrder, ...placement, reference: "TO-TEST", contactName: "Staff only", roster };
      assert.equal(await postTeamOrderToDiscord(initial, { designThreadId: "test-thread" }), true);
      const fields = allFields(posts);
      const placementField = fields.find((field) => field.name === "Name placement")!;
      assert.equal(placementField.value, `${namePlacementLabel(placement)}\n${namePlacementInstructions(placement)}`);
      const postedRoster = postedRosterText(posts);
      assert.match(postedRoster, /#18.*×2/);
      assert.match(postedRoster, /(?:\[blank — do not print\]|NO NAME \(do not print\)) · Number: #11/);
      if (resolveNamePlacement(placement) === "none") assert.doesNotMatch(postedRoster, /Nickname Sentinel/);
      else assert.match(postedRoster, /Nickname Sentinel/);

      posts.length = 0;
      assert.equal(await postTeamOrderPaidToDiscord({
        reference: initial.reference, teamName: initial.teamName, totalCents: 8400,
        designThreadId: "test-thread", stage: "deposit", ...placement,
        finalRoster: { ...baseOrder, ...placement, roster },
      }), true);
      const paidFields = allFields(posts);
      assert.ok(paidFields.some((field) => /Final roster snapshot — customer edits locked/.test(field.name)));
      assert.equal(paidFields.find((field) => field.name === "Name placement")!.value, `${namePlacementLabel(placement)}\n${namePlacementInstructions(placement)}`);
      if (resolveNamePlacement(placement) === "none") assert.doesNotMatch(postedRosterText(posts), /Nickname Sentinel/);
      else assert.match(postedRosterText(posts), /Nickname Sentinel/);

      posts.length = 0;
      assert.equal(await postAddonToDesignerDiscord({
        reference: initial.reference, teamName: initial.teamName, designThreadId: "test-thread", ...placement,
        rows: [{ key: "jersey", label: "Bowling shirt", size: "L", name: "Nickname Sentinel", number: "18", quantity: 2 }],
      }), true);
      const addon = postedRosterText(posts);
      assert.equal(allFields(posts).find((field) => field.name === "Name placement")!.value, `${namePlacementLabel(placement)}\n${namePlacementInstructions(placement)}`);
      assert.match(addon, /#18.*×2/);
      if (resolveNamePlacement(placement) === "none") assert.doesNotMatch(addon, /Nickname Sentinel/);
      else assert.match(addon, /Nickname Sentinel/);
    }
    assert.deepEqual(roster, original, "Sending a production projection must not erase saved names");

    for (const namePlacement of ["front", "back", "none"] as const) {
      posts.length = 0;
      const placement = { namePlacement, requiresNames: namePlacement !== "none" };
      assert.equal(await postTeamOrderPaidToDiscord({
        reference: "TO-LONG-TEST", teamName: baseOrder.teamName, totalCents: 8400,
        designThreadId: "test-thread", stage: "balance", ...placement,
        details: "Itemized payment details. ".repeat(250),
        finalRoster: {
          ...baseOrder, ...placement,
          jerseyStyle: "Full-button style description ".repeat(20),
          jerseyMaterial: "Approved polyester material ".repeat(20),
          roster: Array.from({ length: 200 }, (_, index) => ({
            name: `Nickname Sentinel ${index + 1}`, number: String(index + 1), sizes: { jersey: "Adult Large" },
          })),
        },
      }), true);
      assert.ok(allEmbeds(posts).every((embed) => (embed.description?.length ?? 0) <= 4096), "Every roster page must fit Discord's description limit");
      assert.equal(allFields(posts).filter((field) => field.name.startsWith("Payment details")).map((field) => field.value).join(""), "Itemized payment details. ".repeat(250));
      assert.equal((postedRosterText(posts).match(/Row \d+ ·/g) ?? []).length, 200, "All 200 rows must appear");
      assert.equal(allFields(posts).find((field) => field.name === "Name placement")!.value,
        `${namePlacementLabel(placement)}\n${namePlacementInstructions(placement)}`);
      assert.doesNotMatch(JSON.stringify(posts), /Staff only|contactEmail|contactPhone/);
      if (namePlacement === "none") assert.doesNotMatch(postedRosterText(posts), /Nickname Sentinel/);
    }

    // A very long row continues in explicitly labeled parts without losing
    // its name or the placement instruction.
    posts.length = 0;
    await postTeamOrderPaidToDiscord({
      reference: "TO-LONG-ROW", teamName: baseOrder.teamName, totalCents: 8400,
      designThreadId: "test-thread", namePlacement: "front", requiresNames: true,
      finalRoster: { namePlacement: "front", requiresNames: true, roster: [{ name: "LongName".repeat(1500), size: "L" }] },
    });
    assert.ok(allEmbeds(posts).every((embed) => (embed.description?.length ?? 0) <= 4096));
    assert.match(allFields(posts).find((field) => field.name === "Name placement")!.value, /^Front\n/);
    assert.match(postedRosterText(posts), /Row 1, part 1\//);
    const completeLongRow = allEmbeds(posts).filter((embed) => embed.title.includes("roster —")).map((embed) => embed.description!.replace(/^⚠️ Row \d+, part \d+\/\d+ — read every part together\.\n/, "")).join("");
    assert.ok(completeLongRow.includes("LongName".repeat(1500)));
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWebhook === undefined) delete process.env.DISCORD_DESIGN_REQUESTS_WEBHOOK_URL;
    else process.env.DISCORD_DESIGN_REQUESTS_WEBHOOK_URL = originalWebhook;
    if (originalDatabase === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDatabase;
  }
}

// Verify routes read the saved placement, never the sport-derived new-order
// default, without importing live auth, database, or payment handlers.
for (const file of [
  "../src/app/api/team-order/route.ts",
  "../src/app/api/team-order/[token]/submit/route.ts",
  "../src/app/api/admin/team-order/link-design/route.ts",
  "../src/app/api/admin/team-order/record-payment/route.ts",
  "../src/app/api/stripe/webhook/route.ts",
]) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  assert.match(source, /namePlacement: (?:persistedOrder|order|row)\.namePlacement/);
  assert.match(source, /requiresNames: (?:persistedOrder|order|row)\.requiresNames/);
}
const packing = readFileSync(new URL("../src/app/api/admin/team-order/packing-view/route.ts", import.meta.url), "utf8");
assert.match(packing, /resolveNamePlacement\(o\) !== "none"/);
assert.match(packing, /namePlacementInstructions\(o\)/);
assert.match(packing, /namePlacementLabel\(o\)/);
assert.match(packing, /printNames \? esc\(\(r\.playerName/);
const card = readFileSync(new URL("../src/components/order-specification-card.tsx", import.meta.url), "utf8");
assert.match(card, /spec\.namePlacementLabel && <SpecItem term="Name placement"/);

verifyDiscord().then(() => console.log("PASS: accepted spec placement, unchanged legacy snapshots/pricing/source roster, initial/paid/add-on Discord front/back/none/legacy instructions, and printed-sheet propagation"));
