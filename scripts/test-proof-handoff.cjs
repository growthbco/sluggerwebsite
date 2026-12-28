// Run with node scripts/test-proof-handoff.cjs. The two real POST handlers share
// an in-memory fixture. No database, storage, model, mail or network access.
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
const SITE = 'https://slugger.example.test';
const MASTER = 'https://assets.example.test/clean.png';
const MARK = Buffer.from('server-watermarked-image').toString('base64');
const PREVIEW = Buffer.from('browser-preview').toString('base64');
const CLEAN = Buffer.from('unmarked-production-art').toString('base64');
const fields = { reference: 'reference', id: 'id', aiDesignState: 'ai_design_state' };
let run;
const deps = {
  'next/server': { NextResponse: Response },
  'next/headers': { cookies: async () => ({ get: () => undefined }) },
  '@vercel/functions': { waitUntil: promise => run.pending.push(promise) },
  '@vercel/blob': { put: async (name, data) => {
    const url = 'https://assets.example.test/' + name;
    run.assets.set(url, data.toString('base64'));
    return { url };
  } },
  'drizzle-orm': {
    eq: (column, value) => ['eq', column, value],
    isNull: column => ['null', column],
    and: (...conditions) => conditions,
  },
  '@/db/schema': { designRequests: fields },
  '@/db': {
    dbEnabled: () => true,
    getDb: () => ({
      update: table => ({ set: values => ({ where: async where => {
        run.writes.push({ table, values, where });
      } }) }),
      select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }),
    }),
  },
  '@/lib/admin-auth': { isAdmin: async () => false },
  '@/lib/design-lab': { decryptCleanUrl: token => token === 'verified' ? MASTER : null },
  '@/lib/design-lab-assets': {
    SHEET_LABELS: {}, SHEET_PROMPTS: {},
    extractAsset: async (image, prompt) => { run.extracted.push(image.data); run.prompts.push(prompt); return 'c3R1Yg=='; },
  },
  '@/lib/jersey-image': { watermarkImage: async data => {
    run.stamped.push(data);
    // The renderer returns the clean input on failure.
    return run.watermarkFailed ? data : MARK;
  } },
  '@/lib/design-requests': {
    formatProducts: () => 'Jersey',
    findReturningCustomerRef: async () => null,
    createDesignRequest: async record => {
      run.saved.push(record);
      return { id: '001', reference: 'DR-QA', statusToken: 'status', manageToken: 'staff' };
    },
  },
  '@/lib/referral-cookie': { refCodeFromCookie: async () => null },
  '@/lib/attribution': { attributionFromCookie: async () => null, designAttributionFromCookie: async ai => ai ? "AI Design Lab" : null },
  '@/lib/discord': { postDesignRequestToDiscord: async () => ({}) },
  '@/lib/email': {
    emailDesignRequestToDesigner: async () => {},
    emailDesignRequestConfirmation: async info => run.notices.push(info),
  },
};
async function offlineFetch(url) {
  if (url === MASTER) return new Response(Buffer.from(CLEAN, 'base64'), { status: run.missing ? 404 : 200 });
  throw new Error('Unexpected outbound request');
}
function load(file) {
  const source = fs.readFileSync(path.join(ROOT, 'src', file + '.ts'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  } }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(code, {
    module: mod, exports: mod.exports, require: key => {
      assert.ok(Object.hasOwn(deps, key), 'Unexpected dependency ' + key);
      return deps[key];
    },
    fetch: offlineFetch, Response, Request, Headers, Buffer, URL,
    process: { env: { DESIGN_LAB_PUBLIC: 'true', NEXT_PUBLIC_SITE_URL: SITE } },
    console: { log() {}, error: (...args) => run.errors.push(args.join(' ')) },
  }, { filename: file + '.ts' });
  return mod.exports;
}
deps['./team-order-pricing'] = { WHITE_LABEL_MIN_CENTS: 5000, WHITE_LABEL_PER_PIECE_CENTS: 250 };
for (const name of ['product-mockups', 'slugger-proof', 'branding-choice', 'ai-concept-handoff', 'garment-price-guard']) {
  deps['@/lib/' + name] = deps['./' + name] = load('lib/' + name);
}
const create = load('app/api/design-request/create/route');
deps['@/app/api/design-request/create/route'] = { POST: async request => {
  assert.equal(request.url, SITE + '/api/design-request/create');
  run.intake.push(await request.clone().json());
  return create.POST(request);
} };
const submit = load('app/api/design-lab/submit/route');
const approval = {
  teamName: 'QA Comets', contactName: 'Coach', contactEmail: 'qa@example.test',
  product: 'jersey', style: 'Full Button', sport: 'baseball', proofSport: 'Baseball / Softball',
  colorHexes: ['#131313', '#d4af37', '#ffffff'], option: 4, revision: 3,
  cleanToken: 'verified', concept: 'data:image/png;base64,' + PREVIEW,
  decision: 'approve', consentVersion: deps['@/lib/ai-concept-handoff'].AI_CONCEPT_CONSENT_VERSION,
};
const changes = { decision: 'changes', consentVersion: undefined, changeNotes: 'Make the cuffs gold.' };
async function send(overrides = {}, { missing = false, watermarkFailed = false } = {}) {
  run = { missing, watermarkFailed, intake: [], saved: [], writes: [], assets: new Map(), pending: [], stamped: [], notices: [], extracted: [], prompts: [], errors: [] };
  const response = await submit.POST(new Request(SITE + '/api/design-lab/submit', {
    method: 'POST', body: JSON.stringify({ ...approval, ...overrides }),
  }));
  await Promise.all(run.pending);
  if (watermarkFailed) {
    assert.equal(run.errors.length, 1);
    assert.match(run.errors[0], /Watermarked preview unavailable/);
  } else assert.deepEqual(run.errors, []);
  return { status: response.status, body: await response.json() };
}
function version() {
  const updates = run.writes.filter(w => w.values.aiDesignState);
  assert.equal(updates.length, 1);
  const [{ table, values, where }] = updates;
  assert.equal(table, fields);
  assert.deepEqual(where, [['eq', 'reference', 'DR-QA'], ['null', 'ai_design_state']]);
  assert.equal(values.aiDesignState.versions.length, 1);
  return values.aiDesignState.versions[0];
}
(async () => {
  for (const [overrides, missing] of [[{ cleanToken: undefined }], [{ cleanToken: 'invalid' }], [{}, true], [{ consentVersion: 'old' }]]) {
    const rejected = await send(overrides, { missing });
    assert.equal(rejected.status, 400);
    assert.equal(run.intake.length + run.saved.length + run.writes.length + run.assets.size, 0);
  }
  const brandingConsentVersion = deps['@/lib/branding-choice'].BRANDING_CONSENT_VERSION;
  const paid = { whiteLabel: true, brandingConsentVersion };
  for (const invalid of [
    { whiteLabel: true }, { whiteLabel: 'true', brandingConsentVersion }, { brandingConsentVersion },
    { ...paid, brandingConsentVersion: 'expired' }, { ...paid, ...changes },
    { ...paid, cleanToken: 'stale' }, { ...paid, product: 'hat' }, { ...paid, product: undefined },
  ]) {
    assert.equal((await send(invalid)).status, 400);
    assert.equal(run.intake.length + run.saved.length + run.writes.length + run.assets.size, 0);
  }
  for (const whiteLabel of [true, false]) {
    const result = await send({ whiteLabel, brandingConsentVersion, estimatedPieces: "30" });
    assert.equal(result.status, 200);
    assert.equal(result.body.whiteLabel, whiteLabel);
    assert.equal(run.saved[0].whiteLabel, whiteLabel);
    assert.equal(run.notices[0].whiteLabel, whiteLabel);
    assert.equal(run.saved[0].estimatedPieces, "30");
    assert.match(run.saved[0].vision, whiteLabel ? /Omit the SA logo/ : /apply official branding/);
    if (whiteLabel) {
      assert.doesNotMatch(run.saved[0].vision, /apply official branding/);
      assert.equal(run.prompts.length, 3);
      for (const prompt of run.prompts) assert.match(prompt, /Exclude all Slugger Athletics marks/);
    }
  }
  for (const approved of [true, false]) {
    const { status, body } = await send(approved ? {} : changes);
    assert.equal(status, 200);
    assert.equal(body.appearanceApproved, approved);
    assert.equal(run.intake.length, 1);
    assert.equal(run.intake[0].inspirationImages[0], MASTER);
    assert.equal(run.intake[0].aiConcept.cleanToken, 'verified');
    assert.equal(run.saved.length, 1);
    assert.equal(run.saved[0].approvedConceptUrl, approved ? MASTER : undefined);
    assert.equal(run.saved[0].conceptChanges, approved ? undefined : changes.changeNotes);
    assert.equal(run.notices[0].appearanceApproved, approved);
    assert.equal(run.notices[0].changesRequested, !approved);
    const v = version();
    assert.equal(v.cleanUrl, MASTER);
    assert.notEqual(v.url, MASTER);
    assert.deepEqual(run.stamped, [CLEAN]);
    assert.equal(run.assets.get(v.url), MARK);
    assert.equal(v.product, 'jersey');
    assert.equal(v.style, 'Full Button');
    assert.equal(v.sport, 'baseball');
    assert.equal(v.proofSport, 'Baseball / Softball');
    assert.equal(v.option, 4);
    assert.equal(v.revision, 3);
    assert.deepEqual([...v.colorHexes], ['#131313', '#D4AF37', '#FFFFFF']);
    assert.deepEqual([...run.saved[0].colorHexes], [...v.colorHexes]);
    assert.ok(run.extracted.length && run.extracted.every(data => data === CLEAN));
    assert.ok(!JSON.stringify(body).includes(MASTER));
  }
  const legacy = await send({ ...changes, cleanToken: undefined, option: undefined, revision: undefined });
  assert.equal(legacy.status, 200);
  assert.equal(legacy.body.appearanceApproved, false);
  const v = version();
  assert.ok(!v.cleanUrl);
  assert.equal(run.assets.get(v.url), PREVIEW);
  assert.equal(v.option, 1);
  assert.equal(v.revision, 1);
  const malformed = await send({
    ...changes, option: -3, revision: 1000,
    colorHexes: [null, 3, '#fff', 'blue', '#ffcc00', '#00000000', '##11111', '#111111', '#XYZXYZ'],
  });
  assert.equal(malformed.status, 200);
  const safe = version();
  assert.deepEqual([...safe.colorHexes], ['#FFCC00', '#111111']);
  assert.deepEqual([...run.saved[0].colorHexes], [...safe.colorHexes]);
  assert.equal(safe.option, 1);
  assert.equal(safe.revision, 1);

  // A real intake has already succeeded. Do not invite a duplicate submission
  // or expose the unmarked master if a preview can't be prepared.
  const failedStamp = await send(changes, { watermarkFailed: true });
  assert.equal(failedStamp.status, 200);
  assert.equal(failedStamp.body.appearanceApproved, false);
  assert.equal(run.saved.length, 1);
  assert.equal(run.notices.length, 1);
  assert.deepEqual(run.stamped, [CLEAN]);
  assert.equal(run.writes.some(w => w.values.aiDesignState), false);
  assert.equal([...run.assets.values()].includes(CLEAN), false);
  assert.equal(JSON.stringify(failedStamp.body).includes(MASTER), false);
  console.log('PASS proof handoff: verified approval, requested changes, missing/stale masters, palette and version validation, separate staff preview, failed watermark, legacy concept.');
})().catch(e => { console.error(e); process.exitCode = 1; });
