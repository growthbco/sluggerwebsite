const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
function load(file, mocks, globals = {}) {
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  vm.runInNewContext(code, { module, exports: module.exports, require: name => { if (name in mocks) return mocks[name]; throw Error(name); }, Buffer, AbortSignal, ...globals });
  return module.exports;
}
const calls = [], fetches = [];
let failure = false;
const products = load('src/lib/product-mockups.ts', {});
const studio = load('src/lib/studio-image.ts', {
  '@/lib/product-mockups': products,
  '@/lib/jersey-image': { generateJerseyImage: async (...args) => { calls.push(args); return { data: 'image', mime: 'image/png', usedFallback: false }; } },
}, { fetch: async (url) => { fetches.push(url); return new Response(failure ? 'missing' : url.includes('size-tag') ? 'TAG' : 'SA', { status: failure ? 404 : 200, headers: { 'content-type': 'image/png' } }); } });
(async () => {
  const input = [{ text: 'Customer design' }];
  for (const operation of ['design_lab_generation', 'design_lab_refinement', 'staff_design_generation', 'staff_design_refinement']) {
    await studio.generateStudioImage(input, 'jersey', operation);
    const [parts, aspect, opts] = calls.at(-1);
    assert.equal(opts.model, 'gpt-image-2.6-sunburst');
    assert.equal(opts.quality, 'high'); assert.equal(opts.operation, operation);
    assert.equal(aspect, products.productAspect('jersey'));
    assert.equal(parts.at(-2).inline_data.data, Buffer.from('TAG').toString('base64'));
    assert.equal(parts.at(-1).inline_data.data, Buffer.from('SA').toString('base64'));
    assert.match(parts.at(-3).text, /jock-tag.*wearer's left.*viewer's right on the FRONT jersey.*above the lower hem/);
    assert.match(parts.at(-3).text, /82%.*front torso.*clear of buttons, placket, seams and trim/);
    assert.match(parts.at(-3).text, /TOP of the BACK/);
    assert.doesNotMatch(parts.at(-3).text, /bottom-center FRONT/);
  }
  assert.equal(input.length, 1);
  const n = fetches.length;
  await studio.generateStudioImage(input, 'hat', 'staff_design_generation');
  assert.equal(fetches.length, n); assert.equal(calls.at(-1)[0].length, 1);
  failure = true;
  const before = calls.length;
  assert.equal((await studio.generateStudioImage(input, 'jersey', 'design_lab_generation')).status, 503);
  assert.equal(calls.length, before);
  for (const file of ['src/app/api/design-lab/generate/route.ts', 'src/app/api/design-request/[token]/ai-design/route.ts']) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    assert.match(source, /await generateStudioImage\(parts, product,/);
    assert.doesNotMatch(source, /await generateJerseyImage\(/);
    assert.doesNotMatch(source, /quality: "medium"/);
  }
  console.log('Passed: both studios use shared high quality; official branding on generation/refinement; same placement; hats unaffected; asset failure blocks generation; inputs preserved.');
})().catch(e => { console.error(e); process.exitCode = 1; });
