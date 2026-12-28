/* Exercise the actual studio and image transport with offline API responses. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const sharp = require("sharp");
const root = path.resolve(__dirname, "..");
const imports = { "drizzle-orm": {}, "@/db": {}, "@/db/schema": {}, sharp };
const events = [], calls = [];
let image, sheet;
const usage = { input_tokens_details: { text_tokens: 590, image_tokens: 76 }, output_tokens: 1372 };
const fakeFetch = async (url, options) => {
  if (url.endsWith("/sa-watermark.png")) return new Response(sheet);
  if (url.includes("/branding/")) return new Response(image, { headers: { "content-type": "image/png" } });
  const form = options.body;
  calls.push({ url, body: typeof form === "string" ? JSON.parse(form) : Object.fromEntries(form) });
  return Response.json({ data: [{ b64_json: image.toString("base64") }], usage });
};
function load(name) {
  const file = path.join(root, "src/lib", name + ".ts");
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  vm.runInNewContext(code, {
    module, exports: module.exports, process: { env: { OPENAI_API_KEY: "test" } }, Buffer,
    AbortSignal, FormData, Blob, Uint8Array, fetch: fakeFetch, console,
    require: key => { assert.ok(key in imports, key); return imports[key]; },
  });
  imports["@/lib/" + name] = module.exports;
  return module.exports;
}
(async () => {
  const pricing = load("ai-usage");
  pricing.recordAiUsage = async e => events.push(e);
  const { watermarkImage, generateJerseyImage } = load("jersey-image");
  load("product-mockups");
  const { generateStudioImage } = load("studio-image");
  const model = "gpt-image-2.6-sunburst";
  const estimate = pricing.estimateOpenAiImageCostMicros;
  assert.equal(estimate(model, "1536x1024", "high", usage), 44718);
  assert.equal(estimate(model, "1536x1024", "high"), null);
  assert.equal(estimate(model, "1536x1024", "high", {output_tokens:1372}), null);
  assert.equal(estimate("gpt-image-2-2026-04-21", "1536x1024", "high"), 165000);
  assert.equal(estimate("unknown", "1536x1024", "high"), null);
  const make = (size, background) => sharp({create:{width:size,height:size,channels:4,background}});
  sheet = await make(128, "#cccccc").png().toBuffer();
  const garment = await make(52, "#113366").png().toBuffer();
  for (const backdrop of ["#00000000", "#ffffff"]) {
    image = await make(128, backdrop).composite([{input:garment}]).png().toBuffer();
    const clean = image.toString("base64");
    const proof = await watermarkImage(clean);
    const pixels = await sharp(Buffer.from(proof, "base64")).ensureAlpha().raw().toBuffer();
    function rgba(x,y) { const offset=(y*128+x)*4; return [...pixels.subarray(offset,offset+4)]; }
    assert.deepEqual(rgba(16,16), [204,204,204,255]);
    assert.deepEqual(rgba(64,64), [17,51,102,255]);
    assert.equal(image.toString("base64") === clean, true);
  }
  for (const operation of ["design_lab_generation","design_lab_refinement","staff_design_generation","staff_design_refinement"]) {
    const parts = [{ text: "Test design" }];
    if (operation.includes("refinement")) parts.push({ inline_data: {mime_type:"image/png",data:image.toString("base64")} });
    const result = await generateStudioImage(parts,"jersey",operation);
    assert.equal(result.usedFallback,false);
    const {url,body} = calls.at(-1);
    assert.ok(url.endsWith("/images/edits"));
    assert.equal(body.model,model);
    assert.equal(body.quality,"high");
    assert.equal(body.size,"1536x1024");
    assert.equal(body.complexity,undefined);
    assert.equal(events.at(-1).model,model);
    assert.equal(events.at(-1).estimatedCostMicros,44718);
    assert.equal(events.at(-1).metadata.referenceImages,parts.length + 1);
  }
  await generateStudioImage([{text:"Test hat"}],"hat","staff_design_generation");
  assert.ok(calls.at(-1).url.endsWith("/images/generations"));
  assert.equal(calls.at(-1).body.model,model);
  await generateJerseyImage([{text:"Test asset"}],"1:1",{quality:"medium",operation:"asset_sheet_extraction"});
  assert.equal(calls.at(-1).body.quality,"medium");
  assert.equal(calls.at(-1).body.model,"gpt-image-2-2026-04-21");
  console.log("Passed Sunburst pricing, watermark, studio creation and edits, text-only generation, and asset sheet isolation.");
})().catch(error=>{console.error(error);process.exitCode=1;});
