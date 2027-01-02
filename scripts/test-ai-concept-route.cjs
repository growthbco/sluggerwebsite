/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
function compile(file, mocks) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: (name) => {
    if (name in mocks) return mocks[name];
    throw Error('Unexpected dependency: ' + name);
  }, process: { env: {} }, console, Date, URL, Response, Request });
  return mod.exports;
}
const branding = compile('src/lib/branding-choice.ts', { './team-order-pricing': { WHITE_LABEL_MIN_CENTS: 5000, WHITE_LABEL_PER_PIECE_CENTS: 250 } });
const policy = compile('src/lib/ai-concept-handoff.ts', { '@/lib/branding-choice': branding });
const garmentGuard = compile('src/lib/garment-price-guard.ts', {
  './design-jersey': compile('src/lib/design-jersey.ts', {}),
});
assert.throws(() => policy.conceptDecision({ decision: 'approve', consentVersion: 'old' }), /confirm approval/);
assert.throws(() => policy.conceptDecision({ decision: 'approve', consentVersion: policy.AI_CONCEPT_CONSENT_VERSION, changeNotes: 'Change colors' }), /instead of approving/);
assert.match(policy.AI_CONCEPT_PREP, /NOT authorization to print/);
const events = [];
const route = compile('src/app/api/design-request/create/route.ts', {
  'next/server': { NextResponse: { json: (body, opts) => Response.json(body, opts) } },
  '@/db': { dbEnabled: () => true, getDb: () => ({ update: () => ({ set: () => ({ where: async () => {} }) }) }) },
  '@/db/schema': { designRequests: { id: 'id' } },
  'drizzle-orm': { eq: (...args) => args },
  '@/lib/branding-choice': branding,
  '@/lib/design-requests': {
    findReturningCustomerRef: async () => null,
    formatProducts: () => 'Jersey',
    createDesignRequest: async (input) => { events.push(['create', input]); return { id: 'id', reference: 'DR-TEST', statusToken: 'status', manageToken: 'manage', rush: false }; },
  },
  '@/lib/discord': { postDesignRequestToDiscord: async (input) => { events.push(['discord', input]); return { ok: true }; } },
  '@/lib/email': { emailDesignRequestToDesigner: async (input) => events.push(['designer', input]), emailDesignRequestConfirmation: async (input) => events.push(['customer', input]) },
  '@/lib/referral-cookie': { refCodeFromCookie: async () => null },
  '@/lib/attribution': { attributionFromCookie: async () => null, designAttributionFromCookie: async ai => ai ? "AI Design Lab" : null },
  '@/lib/design-lab': { decryptCleanUrl: (token) => token === 'verified-token' ? 'https://assets.example/concept.png' : null },
  '@/lib/ai-concept-handoff': policy,
  '@/lib/garment-price-guard': garmentGuard,
});
async function submit(aiConcept, image = 'https://assets.example/concept.png', jerseyStyle = 'Standard Crew Neck') {
  events.length = 0;
  return route.POST(new Request('https://example.test/api/design-request/create', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ teamName: 'Test', contactName: 'Coach', contactEmail: 'coach@example.test', productTypes: ['Jersey'], jerseyStyle, inspirationImages: [image], aiConcept }) }));
}
(async () => {
  let r = await submit({ decision: 'approve', consentVersion: policy.AI_CONCEPT_CONSENT_VERSION, cleanToken: 'verified-token' });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).appearanceApproved, true);
  assert.equal(events.find(([kind]) => kind === 'create')[1].approvedConceptUrl, 'https://assets.example/concept.png');
  for (const kind of ['discord', 'designer', 'customer']) assert.equal(events.find(([k]) => k === kind)[1].appearanceApproved, true);
  const approved = { decision: 'approve', consentVersion: policy.AI_CONCEPT_CONSENT_VERSION, cleanToken: 'verified-token' };
  for (const whiteLabel of [true, false]) {
    const paid = await submit({ ...approved, whiteLabel, brandingConsentVersion: branding.BRANDING_CONSENT_VERSION });
    assert.equal(paid.status, 200);
    assert.equal((await paid.json()).whiteLabel, whiteLabel);
    for (const kind of ['create', 'discord', 'designer', 'customer']) assert.equal(events.find(([k]) => k === kind)[1].whiteLabel, whiteLabel);
  }
  for (const invalid of [
    { ...approved, whiteLabel: true }, { ...approved, brandingConsentVersion: branding.BRANDING_CONSENT_VERSION },
    { ...approved, whiteLabel: true, brandingConsentVersion: 'old' },
    { ...approved, whiteLabel: 'yes', brandingConsentVersion: branding.BRANDING_CONSENT_VERSION },
    { ...approved, whiteLabel: true, brandingConsentVersion: branding.BRANDING_CONSENT_VERSION, cleanToken: 'stale' },
  ]) {
    assert.equal((await submit(invalid)).status, 400);
    assert.equal(events.length, 0);
  }
  for (const ai of [{ decision: 'approve' }, { decision: 'approve', consentVersion: policy.AI_CONCEPT_CONSENT_VERSION, cleanToken: 'forged' }, { decision: 'changes', changeNotes: '' }]) {
    r = await submit(ai); assert.equal(r.status, 400); assert.equal(events.length, 0);
  }
  r = await submit({ decision: 'approve', consentVersion: policy.AI_CONCEPT_CONSENT_VERSION, cleanToken: 'verified-token' }, 'https://assets.example/different.png');
  assert.equal(r.status, 400); assert.equal(events.length, 0);
  r = await submit({ decision: 'changes', changeNotes: 'Change the collar' });
  assert.equal(r.status, 200); assert.equal((await r.json()).appearanceApproved, false);
  assert.equal(events.find(([k]) => k === 'create')[1].approvedConceptUrl, undefined);
  assert.equal(events.find(([k]) => k === 'create')[1].conceptChanges, 'Change the collar');
  r = await submit(undefined); assert.equal(r.status, 200); assert.equal((await r.json()).appearanceApproved, false);
  r = await submit(undefined, undefined, null); assert.equal(r.status, 400); assert.equal(events.length, 0);
  const writes = [];
  const db = {
    insert: () => ({ values: (v) => ({ returning: async () => { writes.push(['insert', v]); return [{ ...v, id: 'design-id' }]; } }) }),
    update: () => ({ set: (v) => ({ where: async () => writes.push(['update', v]) }) }),
  };
  const lib = compile('src/lib/design-requests.ts', {
    'node:crypto': require('node:crypto'),
    'drizzle-orm': { eq: (...args) => args },
    '@/db': { getDb: () => db },
    '@/db/schema': { designRequests: {}, teamOrders: { id: 'id' } },
    '@/lib/proof-follow-up-policy': {},
    '@/lib/artwork-review': compile('src/lib/artwork-review.ts', {}),
    '@/lib/design-revision-limits': {},
    '@/lib/design-revision-locks': {},
    '@/lib/ai-concept-handoff': policy,
    '@/lib/branding-choice': branding,
    '@/lib/approved-design-options': {},
    '@/lib/garment-price-guard': garmentGuard,
    '@/lib/team-orders': { provisionTeamOrderForApprovedDesign: async (v) => { writes.push(['order', v]); return { id: 'order-id' }; } },
  });
  const base = { teamName: 'Test', contactName: 'Coach', contactEmail: 'coach@example.test', jerseyStyle: 'Standard Crew Neck' };
  await assert.rejects(lib.createDesignRequest({ ...base, jerseyStyle: null, approvedConceptUrl: 'https://assets.example/concept.png' }), /Garment review required/);
  assert.equal(writes.length, 0);
  await lib.createDesignRequest({ ...base, approvedConceptUrl: 'https://assets.example/concept.png' });
  const saved = writes.find(([k]) => k === 'insert')[1];
  assert.equal(saved.status, 'approved');
  assert.equal(saved.approvedDesignUrl, 'https://assets.example/concept.png');
  assert.ok(saved.approvedAt);
  assert.match(saved.messages[0].text, /ai-look-v1/);
  assert.equal(saved.whiteLabel, false);
  assert.ok(!saved.messages[0].text.includes(branding.BRANDING_CONSENT_VERSION));
  assert.equal(writes.find(([k]) => k === 'order')[1].rush, false);
  assert.equal(writes.find(([k]) => k === 'update')[1].approvedDesignUrl, saved.approvedDesignUrl);
  for (const forbidden of ['submittedAt', 'specConfirmedAt', 'invoicePaidAt', 'depositPaidAt', 'printFileVerifiedAt']) assert.equal(saved[forbidden], undefined);
  for (const whiteLabel of [true, false]) {
    writes.length = 0;
    await lib.createDesignRequest({ ...base, whiteLabel, approvedConceptUrl: 'https://assets.example/concept.png' });
    const row = writes.find(([k]) => k === 'insert')[1];
    assert.equal(row.whiteLabel, whiteLabel);
    assert.equal(writes.find(([k]) => k === 'order')[1].whiteLabel, whiteLabel);
    assert.ok(row.messages[0].text.includes(branding.BRANDING_CONSENT_VERSION));
    assert.ok(row.messages[0].text.includes(policy.conceptConsent(whiteLabel)));
  }
  writes.length = 0;
  await lib.createDesignRequest({ ...base, conceptChanges: 'Change the collar' });
  assert.equal(writes[0][1].status, 'changes_requested');
  assert.equal(writes[0][1].approvedAt, undefined);
  assert.equal(writes[0][1].changeRequests[0].generalNote, 'Change the collar');
  assert.equal(writes.length, 1);
  console.log('Actual intake route passed: approval, verified image, invalid consent/token, image mismatch, requested changes, legacy behavior, notification flags. No external calls.');
  console.log('Actual persistence helper passed: consent audit, exact image, linked-order reference, changes stay unapproved, no payment/spec/print authorization.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
