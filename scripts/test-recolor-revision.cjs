// node --require tsx/cjs scripts/test-recolor-revision.cjs
// Real staff controls and revision handler, with no network, model or persistence.
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

function mock(path, exports) {
  const file = require.resolve(path);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

async function run() {
  const store = "https://local.public.blob.vercel-storage.com/design-studio/";
  const a = { url: store + "a.png", cleanUrl: store + "a-clean.png", option: 1, colorHexes: ["#112443"] };
  const b = { url: store + "b.png", cleanUrl: store + "b-clean.png", option: 2, colorHexes: ["#194FC4"] };
  const latest = store + "latest.png";
  const state = {
    versions: [a, b],
    sentProofs: {
      current: { sourceUrl: a.url, masterUrl: latest, spec: { colors: ["#CD182A", "#111111"] } },
      earlier: { sourceUrl: a.url, masterUrl: store + "older.png", spec: { colors: ["#FFCE19"] } },
      other: { sourceUrl: b.url, masterUrl: store + "other.png", spec: { colors: ["#126A39"] } },
      removed: { sourceUrl: a.url, masterUrl: store + "removed.png", spec: { colors: ["#FFFFFF"] } },
    },
  };
  const row = { reference: "DR-TEST", aiDesignState: state, proofImages: ["earlier", "current", "other"] };
  const reads = [], calls = [];
  let failed = false;
  global.fetch = async url => {
    reads.push(url);
    return new Response("original-art", { status: failed ? 404 : 200 });
  };
  const update = { set: () => update, where: () => update, returning: async () => [{ id: "test" }] };
  mock("../src/db", { dbEnabled: () => true, getDb: () => ({ update: () => update }) });
  mock("../src/lib/design-requests", { getByManageToken: async () => row });
  mock("../src/lib/jersey-image", { parseDataUrl: () => null, watermarkImage: async () => "cHJldmlldw==" });
  mock("../src/lib/studio-image", {
    generateStudioImage: async parts => {
      calls.push(parts);
      return { data: "Y2xlYW4=", mime: "image/png" };
    },
  });
  mock("@vercel/blob", { put: async name => ({ url: store + name }) });
  const route = require("../src/app/api/design-request/[token]/ai-design/route").POST;
  async function refine(body, expected = 200) {
    const req = new Request("https://example.invalid", { method: "POST",
      body: JSON.stringify({ action: "refine", instruction: "Larger lettering", ...body }) });
    const response = await route(req, { params: Promise.resolve({ token: "staff" }) });
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    return result.version;
  }
  await refine({ baseUrl: latest }, 400);
  await refine({ baseUrl: "https://invalid.example/unrelated" }, 400);
  assert.deepEqual(reads, []);
  const version = await refine({ baseUrl: a.url, colors: ["#FF00FF"], masterUrl: "https://invalid.example/" });
  assert.deepEqual(reads, [latest]);
  assert.deepEqual(version.colorHexes, ["#CD182A", "#111111"]);
  assert.equal(version.option, 1);
  assert.equal(version.revision, 2);
  assert.match(calls[0][0].text, /#CD182A/);
  assert.equal(calls[0][1].inline_data.data, Buffer.from("original-art").toString("base64"));
  const latestVersion = await refine({});
  assert.equal(reads.at(-1), state.sentProofs.other.masterUrl);
  assert.deepEqual(latestVersion.colorHexes, ["#126A39"]);
  failed = true;
  await refine({ baseUrl: a.cleanUrl }, 502);
  assert.equal(reads.at(-1), latest);
  assert.equal(calls.length, 2);
  failed = false;
  state.sentProofs.reset = { sourceUrl: a.url, spec: { colors: a.colorHexes } };
  row.proofImages.push("reset");
  const original = await refine({ baseUrl: a.cleanUrl });
  assert.equal(reads.at(-1), a.cleanUrl);
  assert.deepEqual(original.colorHexes, a.colorHexes);

  mock("../src/components/slugger-proof", { StaffProofComposer: () => null });
  const { AiDesignStudio } = require("../src/components/ai-design-studio");
  const render = initialVersions => renderToStaticMarkup(createElement(AiDesignStudio, {
    token: "staff", teamName: "Test", initialVersions, lastMasterByRender: { [a.url]: latest },
  }));
  const html = render([b, a]);
  assert.ok(html.includes(a.cleanUrl + "?download=1"));
  assert.ok(html.includes(latest + "?download=1"));
  assert.ok(!render([a, b]).includes(latest));
  console.log("PASS — version-specific staff downloads, matching revision art and colors, original reset and fetch guards");
}
run().catch(error => { console.error(error); process.exitCode = 1; });
