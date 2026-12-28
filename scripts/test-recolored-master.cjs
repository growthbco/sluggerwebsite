// node --require tsx/cjs scripts/test-recolored-master.cjs
// Exercise the real proof route, recolor engine and JSON persistence offline.
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const sharp = require("sharp");
const { PGlite } = require("@electric-sql/pglite");
const { drizzle } = require("drizzle-orm/pglite");
const { getTableColumns, getTableName } = require("drizzle-orm");
const { designRequests: d, teamOrders: o, teamOrderRoster: roster } = require("../src/db/schema");
const { artworkForExtraction } = require("../src/lib/slugger-proof");
const { approvedDesignColors } = require("../src/lib/approved-design-options");

function mock(path, exports) {
  const file = require.resolve(path);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

async function run(pg) {
  const db = drizzle(pg);
  for (const table of [d, o, roster]) {
    const cols = Object.values(getTableColumns(table)).map(c => {
      const type = c.enumValues ? "text" : c.getSQLType();
      return '"' + c.name + '" ' + type + (c.name === "id" ? " primary key default gen_random_uuid()" : "");
    });
    await pg.exec("create table " + getTableName(table) + " (" + cols.join(",") + ")");
  }
  const base = "https://test.public.blob.vercel-storage.com/";
  const clean = base + "design-studio/first-clean.png";
  const maker = base + "design-lab/clean/second.png";
  const preview = base + "preview.png";
  const versions = [
    { url: preview, cleanUrl: clean },
    { url: "submitted", cleanUrl: maker },
    { url: "legacy" },
  ];
  const input = Buffer.alloc(96 * 96 * 4);
  for (let y = 8; y < 88; y++) for (let x = 8; x < 88; x++) {
    input.set(x < 48 ? [17, 36, 67, 255] : [18, 106, 57, 255], (y * 96 + x) * 4);
  }
  const png = await sharp(input, { raw: { width: 96, height: 96, channels: 4 } }).png().toBuffer();
  const downloads = [], uploads = [], deleted = [], messages = [], discord = [];
  let unavailable = false;
  global.fetch = async (url, options) => {
    assert.equal(options.redirect, "error");
    downloads.push(url);
    return unavailable ? new Response(null, { status: 503 }) : new Response(png);
  };
  mock("@vercel/blob", {
    put: async (path, data, options) => {
      assert.equal(options.addRandomSuffix, true);
      assert.equal(options.contentType, "image/png");
      const url = base + path + "-" + uploads.length;
      uploads.push({ url, data });
      return { url };
    },
    del: async url => deleted.push(url),
  });
  mock("../src/db", { dbEnabled: () => true, getDb: () => db });
  const sheets = [];
  mock("../src/lib/team-orders", {
    getByDesignRequestId: async () => null,
    provisionTeamOrderForApprovedDesign: async () => ({ reference: "TO-TEST" }),
  });
  mock("../src/lib/design-lab-assets", {
    hasAssetSheets: () => sheets.length > 0,
    generateAssetSheets: async ({ sourceImageUrl }) => sheets.push(sourceImageUrl),
  });
  mock("@vercel/functions", { waitUntil: () => {} });
  mock("../src/lib/discord", { postDesignThreadUpdate: async data => discord.push(data) });
  mock("../src/lib/discord-project-summary", { scheduleDiscordThreadSummaryRefresh: () => {} });
  mock("../src/lib/email", { emailProofReady: async data => !!messages.push(data) });
  mock("../src/lib/order-notification", { recordNotificationEmail: async () => {} });
  mock("../src/lib/sms", { smsIfConsented: async data => !!messages.push(data) });
  const post = require("../src/app/api/design-request/[token]/proof/route").POST;
  const approve = require("../src/app/api/design-request/[token]/approve/route").POST;
  const { saveRecoloredMaster } = require("../src/lib/recolored-master");
  const read = async () => (await db.select().from(d))[0];
  const send = async (body, expected = 200, token = "staff") => {
    const req = new Request("https://example.invalid", { method: "POST", body: JSON.stringify(body) });
    const res = await post(req, { params: Promise.resolve({ token }) });
    const data = await res.json();
    assert.equal(res.status, expected, JSON.stringify(data));
    return data;
  };

  await db.insert(d).values({
    reference: "DR-TEST", statusToken: "client", manageToken: "staff", status: "proof_sent",
    teamName: "Test", productTypes: ["jersey"], jerseyStyle: "Full Button",
    proofImages: ["old"], proofReviewUrls: ["old"], approvedDesignUrl: "old", approvedDesignUrls: ["old"],
    aiDesignState: { versions },
  });
  const spec = { team: "Test", sport: "Baseball", item: "Jersey", option: 1, revision: 1,
    sourceColors: ["#126A39", "#112443"], colors: ["#126A39", "#CD182A"] };
  const proof = (url, sourceUrl = preview, changes = {}) => ({
    urls: [url], labels: { [url]: "Team colors" },
    studioProof: { sourceUrl, masterUrl: "https://spoof.invalid/", spec: { ...spec, ...changes } },
  });

  // No client-selected original, no partial changes and no notification on failure.
  const start = await read();
  await send(proof("new"), 404, "client");
  await send(proof("new", "unrelated"), 400);
  await send(proof(clean), 400);
  await send(proof("new", "legacy"), 409);
  for (const url of [preview, "https://example.invalid/design-studio/test.png"]) {
    await assert.rejects(saveRecoloredMaster("DR-TEST", url, spec.sourceColors, spec.colors), /Unrecognized studio master/);
  }
  assert.deepEqual(downloads, []);
  await send(proof("new", preview, { sourceColors: ["#FFCE19", "#112443"] }), 422);
  const logError = console.error;
  try {
    unavailable = true;
    console.error = message => assert.match(message, /Could not save the recolored original/);
    await send(proof("new"), 502);
  } finally {
    console.error = logError;
    unavailable = false;
  }
  assert.deepEqual(await read(), start);
  assert.deepEqual(uploads, []);
  assert.deepEqual(messages, []);
  assert.deepEqual(discord, []);

  const result = await send(proof("new"));
  const saved = await read();
  const studio = saved.aiDesignState;
  assert.deepEqual(downloads, [clean, clean, clean]);
  assert.equal(uploads.length, 1);
  assert.equal(result.masterUrl, uploads[0].url);
  assert.equal(studio.sentProofs.new.masterUrl, result.masterUrl);
  assert.deepEqual(studio.versions, versions);
  assert.deepEqual(saved.proofImages, ["old", "new"]);
  assert.deepEqual(saved.approvedDesignUrls, ["old"]);
  assert.equal(saved.proofLabels.new, "Team colors");
  assert.equal(artworkForExtraction(studio, "new"), result.masterUrl);
  assert.equal(artworkForExtraction({ ...studio, versions: [] }, "new"), result.masterUrl);
  assert.equal(approvedDesignColors(saved, [{ image: "new" }]), "#126A39, #CD182A");
  const { data, info } = await sharp(uploads[0].data).raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height, info.channels], [96, 96, 4]);
  const pixel = (x, y) => [...data.subarray((y * 96 + x) * 4, (y * 96 + x + 1) * 4)];
  assert.deepEqual(pixel(0, 0), [255, 255, 255, 255]);
  assert.deepEqual(pixel(24, 48), [205, 24, 42, 255]);
  assert.deepEqual(pixel(72, 48), [18, 106, 57, 255]);
  assert.equal(messages.length, 2);
  assert.match(discord[0].description, /Verify the approved colors/);
  assert.equal(discord[0].imageUrl, "new");
  assert.ok(!JSON.stringify([messages, discord, saved.proofImages]).includes(result.masterUrl));

  // Preserve prior approvals on conflicts and remove only the unused master.
  await send({ urls: [result.masterUrl] }, 400);
  await send({ ...proof("conflict"), replaceCurrentReview: true }, 409);
  assert.deepEqual(deleted, [uploads[1].url]);
  assert.deepEqual(await read(), saved);
  assert.equal(messages.length, 2);
  assert.equal(discord.length, 1);
  const second = await send(proof("other", "submitted"));
  assert.equal(downloads.at(-1), maker);
  assert.notEqual(second.masterUrl, result.masterUrl);
  const count = downloads.length;
  for (const body of [
    proof("unchanged", preview, { colors: spec.sourceColors }),
    proof("previous", "legacy", { sourceColors: undefined }),
    { urls: ["regular", "upload"] },
  ]) assert.equal((await send(body)).masterUrl, undefined);
  const final = (await read()).aiDesignState;
  assert.equal(downloads.length, count);
  assert.equal(artworkForExtraction(final, "new"), result.masterUrl);
  assert.equal(artworkForExtraction(final, "other"), second.masterUrl);
  assert.equal(artworkForExtraction(final, "unchanged"), clean);
  assert.equal(artworkForExtraction(final, "previous"), "legacy");
  assert.equal(artworkForExtraction(final, "upload"), "upload");
  assert.doesNotMatch(discord.at(-1).description, /Jersey colors changed/);
  // The approved URL stays the customer's proof. Only internal extraction
  // gets the clean recolor, with the existing single-sheet guard intact.
  for (const url of ["new", "other"]) {
    const req = new Request("https://example.invalid", { method: "POST", body: JSON.stringify({ approvedUrls: [url] }) });
    const response = await approve(req, { params: Promise.resolve({ token: "client" }) });
    assert.deepEqual(await response.json(), { ok: true });
    assert.equal(discord.at(-1).imageUrl, url);
  }
  assert.deepEqual((await read()).approvedDesignUrls, ["old", "new", "other"]);
  assert.deepEqual(sheets, [result.masterUrl]);
  console.log("PASS — clean recolored masters, independent approvals, staff-only handoff, failures and unchanged uploads");
}

const pg = new PGlite();
run(pg).catch(error => { console.error(error); process.exitCode = 1; }).finally(() => pg.close());
