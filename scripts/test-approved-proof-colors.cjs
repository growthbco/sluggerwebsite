// Run with node --require tsx/cjs scripts/test-approved-proof-colors.cjs
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");

async function run() {
  let row;
  const query = { from: () => query, where: () => query, limit: async () => [row] };
  const file = require.resolve("../src/db");
  require.cache[file] = { id: file, filename: file, loaded: true, exports: { getDb: () => ({ select: () => query }) } };
  global.fetch = () => { throw new Error("Unexpected network call"); };
  const { getLinkedDesignPreview } = require("../src/lib/team-orders");
  const { buildCustomerOrderSpec } = require("../src/lib/order-spec");

  const proof = (...colors) => ({
    sourceUrl: "same-source",
    spec: { team: "Team", sport: "Baseball", item: "Jersey", option: 1, revision: 1, colors },
  });
  const brief = { colors: "  Green  ", colorHexes: ["#00FF00"] };
  const studio = {
    versions: [{ url: "same-source", colorHexes: ["#987654"] }],
    sentProofs: {
      first: proof("#112443", "#ffffff"), second: proof("#CD182A"),
      pending: proof("#777777"), retired: proof("#000000"), invalid: proof("#000000", "invalid"),
    },
  };
  const { artworkForExtraction, makerProofForStatus } = require("../src/lib/slugger-proof");
  const fromMaker = { url: "preview", fromMaker: true, cleanUrl: "clean", product: "jersey",
    style: "Full Button", proofSport: "Baseball / Softball", option: 3, revision: 2, colorHexes: ["#00ff23"] };
  const request = { teamName: "Demo", aiDesignState: { versions: [fromMaker] } };
  assert.equal(makerProofForStatus(request, ["another"]), null);
  const result = makerProofForStatus(request, ["other", "clean"]);
  assert.equal(result.index, 1);
  assert.equal(result.image, "preview");
  assert.equal(result.spec.item, "Full Button Jersey");
  assert.equal(result.spec.revision, 2);
  assert.deepEqual(result.spec.colors, ["#00FF23"]);
  assert(!JSON.stringify(result).includes("clean"));
  const { readStudioProof, proofColorName } = require("../src/lib/slugger-proof");
  const renamed = proof("#112443", "#8AE1C2");
  renamed.spec.colorNames = ["", "Seafoam"];
  const validated = readStudioProof(renamed);
  assert.equal(proofColorName(validated.spec, 0), "Navy");
  assert.equal(proofColorName(validated.spec, 1), "Seafoam");
  renamed.spec.colorNames = ["incorrect count"];
  assert.equal(readStudioProof(renamed), null);
  const source = { ...studio, versions: [{url:"same-source", cleanUrl:"master"}] };
  assert.equal(artworkForExtraction(source, "first"), "master");
  assert.equal(artworkForExtraction(studio, "first"), "same-source");
  assert.equal(artworkForExtraction(source, "normal"), "normal");
  assert.equal(artworkForExtraction(null, "normal"), "normal");
  async function check(urls, expected, changes) {
    row = {
      ...brief, aiDesignState: studio, status: "approved",
      proofReviewUrls: ["first", "second", "pending", "legacy", "invalid"],
      proofLabels: { first: "Jersey", second: "Jersey", legacy: "Hat" },
      approvedDesignUrls: urls, approvedDesignUrl: urls[0], supersededProofUrls: ["retired"], ...changes,
    };
    const before = structuredClone(row);
    const preview = await getLinkedDesignPreview("local-test");
    assert.equal(preview.colors, expected);
    const snapshot = buildCustomerOrderSpec({ teamName: "Team" }, [], preview, { lines: [], totalCents: 0 });
    assert.equal(snapshot.colors, expected);
    assert.deepEqual(row, before, "The original brief and proof history must not change");
  }
  await check([], "Green · #00FF00", { status: "proof_sent" });
  await check(["first"], "#112443, #FFFFFF");
  await check(["retired", "second"], "#CD182A");
  await check(["second", "first", "first"], "Jersey — #CD182A · Jersey (2) — #112443, #FFFFFF");
  await check(["first", "legacy"], "Jersey — #112443, #FFFFFF · Hat — See approved artwork");
  await check(["legacy"], "Green · #00FF00", { aiDesignState: null });
  await check(["invalid"], "Green · #00FF00");
  await check([], null, { colors: null, colorHexes: [] });
  console.log("PASS approved proof colors in order previews and snapshots, including mixed and retired options");
}

run().catch(error => { console.error(error); process.exitCode = 1; });
