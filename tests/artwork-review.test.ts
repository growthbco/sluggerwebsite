import assert from "node:assert/strict";
import { test } from "node:test";
import * as review from "../src/lib/artwork-review";
import * as branding from "../src/lib/branding-choice";
import { customerProofs } from "../src/lib/design-requests";
import { garmentPriceIssue } from "../src/lib/garment-price-guard";
import { loadModule } from "./load-module";

const jerseys = ["blue", "camo", "pinstripe"].map(name => "https://test.invalid/" + name + ".png");
const hats = ["https://test.invalid/embroidered.png", "https://test.invalid/sublimated.png"];
const retired = "https://test.invalid/old.png";
const labels = {
  [jerseys[0]]: "01 · Royal blue · Full-button",
  [jerseys[1]]: "02 · Desert camo · V-NECK",
  [jerseys[2]]: "03 · White pinstripe · full-button",
  [retired]: "White pinstripe · Full-button",
  [hats[0]]: "Embroidered", [hats[1]]: "Sublimated",
};
const consent = { brandingConsentVersion: branding.BRANDING_CONSENT_VERSION, whiteLabel: false };
const mixed = { reviewMode: "mixed", approvedUrls: jerseys, ...consent };
const store = { reviewMode: "store", approvedUrls: [hats[0]] };
const tops = ["red", "black"].map(name => "https://test.invalid/" + name + ".png");
const jerseyCaps = { reviewMode: "jersey-caps", approvedUrls: [...tops, hats[0]], ...consent };
const jerseyCapLabels = {
  [tops[0]]: "01 · Red full-button jersey",
  [tops[1]]: "02 · Black full-button jersey",
  [hats[0]]: "03 · Embroidered caps · Cap America i8503",
  [hats[1]]: "04 · Sublimated caps · Custom colors",
};

function fixture(mode: "mixed" | "store" | "ordinary" | "jersey-caps", linked?: string) {
  const current = mode === "jersey-caps" ? [...tops, ...hats]
    : mode === "store" ? hats : mode === "mixed" ? jerseys : [jerseys[0]];
  const design = {
    id: "design", reference: "DR-TEST", teamName: "Test team", sport: "Baseball",
    productTypes: mode === "store" ? ["Hat"] : ["Jersey / Shirt"],
    source: mode === "store" ? "parent-store-artwork" : "website",
    jerseyStyle: mode === "mixed" ? "Mixed jerseys (full-button and V-neck)" : mode === "ordinary" ? "Full-button" : null,
    proofImages: [...current, retired], proofReviewUrls: [...current], supersededProofUrls: [retired],
    proofLabels: { ...labels }, approvedDesignUrls: [] as string[], status: "proof_sent",
    whiteLabel: false, archivedAt: null as Date | null, discordThreadId: "thread",
  };
  if (mode === "jersey-caps") {
    design.source = "SMS";
    design.productTypes = ["Jersey / Shirt", "Fitted Hat"];
    design.jerseyStyle = "Full-button (jersey and cap artwork only)";
    design.proofLabels = { ...jerseyCapLabels, [retired]: labels[retired] };
  }
  const calls = { approvals: [] as string[][], orders: 0, sheets: 0, notices: [] as string[] };
  const { POST } = loadModule<typeof import("../src/app/api/design-request/[token]/approve/route")>(
    "src/app/api/design-request/[token]/approve/route.ts", {
      "@/db": { dbEnabled: () => true },
      "@/lib/artwork-review": review,
      "@/lib/branding-choice": branding,
      "@/lib/garment-price-guard": { garmentPriceIssue },
      "@/lib/design-requests": {
        customerProofs,
        getByStatusToken: async (token: string) => token === "valid" ? design : null,
        approveDesign: async (id: string, urls: string[], snapshot: unknown, choice?: { whiteLabel: boolean }) => {
          assert.equal(id, design.id);
          assert.equal(snapshot, design);
          assert.equal(choice?.whiteLabel, mode === "store" ? undefined : design.whiteLabel);
          calls.approvals.push(urls);
          design.approvedDesignUrls = [...design.approvedDesignUrls, ...urls];
          design.status = "approved";
          return design.approvedDesignUrls;
        },
      },
      "@/lib/team-orders": {
        getByDesignRequestId: async () => linked ? { status: linked } : null,
        customerRosterLockMessage: () => null,
        provisionTeamOrderForApprovedDesign: async () => { calls.orders++; return { reference: "TO-TEST" }; },
      },
      "@/lib/design-lab-assets": {
        hasAssetSheets: () => false,
        generateAssetSheets: async () => { calls.sheets++; },
      },
      "@/lib/slugger-proof": { artworkForExtraction: () => "artwork" },
      "@vercel/functions": { waitUntil: () => {} },
      "@/lib/discord": { postDesignThreadUpdate: async ({ description }: { description: string }) => {
        calls.notices.push(description);
      } },
      "@/lib/discord-project-summary": { scheduleDiscordThreadSummaryRefresh: () => {} },
    });
  const post = (body: unknown) => POST(new Request("https://test.invalid/api/design-request/valid/approve", {
    method: "POST", body: JSON.stringify(body),
  }), { params: Promise.resolve({ token: "valid" }) });
  const untouched = () => assert.deepEqual(calls, { approvals: [], orders: 0, sheets: 0, notices: [] });
  return { design, calls, post, untouched };
}

test("mixed jersey approval saves all three current designs once without creating an order or print assets", async () => {
  const { post, calls } = fixture("mixed");
  const response = await post(mixed);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, reviewMode: "mixed" });
  assert.deepEqual(await (await post(mixed)).json(), { ok: true, alreadyApproved: true });
  assert.deepEqual(calls.approvals, [jerseys]);
  assert.equal(calls.orders, 0);
  assert.equal(calls.sheets, 0);
  assert.equal(calls.notices.length, 1);
  assert.match(calls.notices[0], /hold production/i);
});

test("mixed approvals require branding consent and exactly one cut per selected proof", async () => {
  const { design, post, untouched } = fixture("mixed");
  assert.equal((await post({ reviewMode: "mixed", approvedUrls: jerseys })).status, 409);
  assert.equal((await post({ ...mixed, brandingConsentVersion: "expired" })).status, 400);
  for (const label of ["", "Desert camo", "Full-button or V-neck"]) {
    design.proofLabels[jerseys[1]] = label;
    assert.equal((await post(mixed)).status, 409);
  }
  untouched();
});

test("a parent store accepts one hat once and refuses a second option in the same or a later submission", async () => {
  for (const hat of hats) {
    const { post, calls, untouched } = fixture("store");
    assert.equal((await post({ ...store, approvedUrls: hats })).status, 409);
    untouched();
    const choice = { ...store, approvedUrls: [hat] };
    assert.deepEqual(await (await post(choice)).json(), { ok: true, reviewMode: "store" });
    assert.deepEqual(await (await post(choice)).json(), { ok: true, alreadyApproved: true });
    assert.equal((await post({ ...store, approvedUrls: hats.filter(url => url !== hat) })).status, 409);
    assert.deepEqual(calls.approvals, [[hat]]);
    assert.equal(calls.orders, 0);
    assert.equal(calls.sheets, 0);
    assert.equal(calls.notices.length, 1);
  }
});

test("jersey and cap artwork accepts either or both jerseys with at most one optional cap, without starting an order", async () => {
  for (const shirts of [[tops[0]], [tops[1]], tops]) {
    for (const caps of [[], [hats[0]], [hats[1]]]) {
      const { post, calls, design } = fixture("jersey-caps");
      const approvedUrls = [...shirts, ...caps];
      const choice = { ...jerseyCaps, approvedUrls };
      assert.deepEqual(await (await post(choice)).json(), { ok: true, reviewMode: "jersey-caps" });
      assert.deepEqual(await (await post(choice)).json(), { ok: true, alreadyApproved: true });
      assert.deepEqual(design.approvedDesignUrls, approvedUrls);
      assert.deepEqual(calls.approvals, [approvedUrls]);
      assert.equal(calls.orders, 0);
      assert.equal(calls.sheets, 0);
      assert.equal(calls.notices.length, 1);
      assert.match(calls.notices[0], /hold production/i);
    }
  }
});

test("jersey and cap artwork rejects cap-only choices, both methods and missing or expired branding consent", async () => {
  const { post, design, untouched } = fixture("jersey-caps");
  for (const approvedUrls of [[hats[0]], [hats[1]], hats, [tops[1], ...hats], [...tops, ...hats]]) {
    assert.equal((await post({ ...jerseyCaps, approvedUrls })).status, 409);
  }
  assert.equal((await post({ reviewMode: "jersey-caps", approvedUrls: tops })).status, 409);
  assert.equal((await post({ ...jerseyCaps, brandingConsentVersion: "expired" })).status, 400);
  for (const label of ["", "Caps", "Embroidered and sublimated caps", "Full-button jersey with embroidered cap"]) {
    design.proofLabels[hats[0]] = label;
    assert.equal((await post(jerseyCaps)).status, 409);
  }
  untouched();
});

test("a jersey approval can add a cap later but cannot accumulate two cap methods", async () => {
  for (const [first, second] of [hats, [...hats].reverse()]) {
    const { post, calls, design } = fixture("jersey-caps");
    const add = (approvedUrls: string[]) => post({ ...jerseyCaps, approvedUrls });
    assert.equal((await add([tops[0]])).status, 200);
    assert.equal((await add([first])).status, 200);
    assert.equal((await add([second])).status, 409);
    assert.equal((await add([tops[1], second])).status, 409);
    assert.deepEqual(design.approvedDesignUrls, [tops[0], first]);
    assert.deepEqual(calls.approvals, [[tops[0]], [first]]);
    assert.equal(calls.orders, 0);
    assert.equal(calls.sheets, 0);
    assert.equal(calls.notices.length, 2);
    calls.notices.forEach(message => assert.match(message, /hold production/i));
  }
});

test("ordinary full-button jerseys with fitted hats still create an order despite identical proof labels", async () => {
  const { post, calls, design, untouched } = fixture("jersey-caps");
  for (const productTypes of [["Jersey / Shirt"], ["Jersey / Shirt", "Shorts"], [...design.productTypes, "Shorts"]]) {
    assert.equal(review.artworkReviewMode({ ...design, productTypes }), null);
  }
  design.jerseyStyle = "Full-button";
  assert.equal(review.artworkReviewMode(design), null);
  assert.equal((await post(jerseyCaps)).status, 409);
  untouched();
  assert.equal((await post({ approvedUrls: jerseyCaps.approvedUrls, ...consent })).status, 200);
  assert.deepEqual(calls.approvals, [jerseyCaps.approvedUrls]);
  assert.equal(calls.orders, 1);
  assert.equal(calls.sheets, 1);
});

test("artwork approvals reject stale modes, retired or unknown proofs, archives and any linked order", async () => {
  for (const mode of ["mixed", "store", "jersey-caps"] as const) {
    const body = mode === "mixed" ? mixed : mode === "store" ? store : jerseyCaps;
    const { post, design, untouched } = fixture(mode);
    for (const reviewMode of [undefined, "mixed", "store", "jersey-caps"].filter(value => value !== mode)) {
      assert.equal((await post({ ...body, reviewMode })).status, 409);
    }
    for (const url of [retired, "https://test.invalid/unknown.png"]) {
      assert.equal((await post({ ...body, approvedUrls: [url] })).status, 409);
    }
    design.status = "approved";
    design.approvedDesignUrls = [retired];
    assert.equal((await post({ ...body, approvedUrls: [retired] })).status, 409,
      "a retired proof cannot be replayed as an already-approved selection");
    design.status = "proof_sent";
    design.approvedDesignUrls = [];
    design.archivedAt = new Date();
    assert.equal((await post(body)).status, 409);
    untouched();
    for (const status of ["draft", "collecting", "paid"]) {
      const linked = fixture(mode, status);
      assert.equal((await linked.post(body)).status, 409);
      linked.untouched();
    }
  }
});

test("an ordinary jersey approval still provisions an order and cannot use artwork review to bypass a missing cut", async () => {
  const { post, design, calls, untouched } = fixture("ordinary");
  const body = { approvedUrls: [jerseys[0]], ...consent };
  assert.equal((await post({ ...body, reviewMode: "mixed" })).status, 409);
  design.jerseyStyle = null;
  for (const attempt of [body, mixed]) {
    const response = await post(attempt);
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, "GARMENT_REVIEW_REQUIRED");
  }
  untouched();
  design.jerseyStyle = "Full-button";
  assert.equal((await post(body)).status, 200);
  assert.deepEqual(calls.approvals, [[jerseys[0]]]);
  assert.equal(calls.orders, 1);
  assert.equal(calls.sheets, 1);
});
