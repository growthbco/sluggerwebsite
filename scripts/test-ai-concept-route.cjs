const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
function compile(file, mocks) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports, require: (name) => {
    if (name in mocks) return mocks[name];
    throw Error('Unexpected dependency: ' + name);
  }, process: { env: {} }, console, Date, URL, Response, Request });
  return module.exports;
}
const policy = compile('src/lib/ai-concept-handoff.ts', {});
const garmentGuard = compile('src/lib/garment-price-guard.ts', {});
assert.throws(() => policy.conceptDecision({ decision: 'approve', consentVersion: 'old' }), /confirm approval/);
assert.throws(() => policy.conceptDecision({ decision: 'approve', consentVersion: policy.AI_CONCEPT_CONSENT_VERSION, changeNotes: 'Change colors' }), /instead of approving/);
assert.match(policy.AI_CONCEPT_PREP, /NOT authorization to print/);
const events = [];
const route = compile('src/app/api/design-request/create/route.ts', {
  'next/server': { NextResponse: { json: (body, opts) => Response.json(body, opts) } },
  '@/db': { dbEnabled: () => true },
  '@/lib/design-requests': {
    findReturningCustomerRef: async () => null,
    formatProducts: () => 'Jersey',
    createDesignRequest: async (input) => { events.push(['create', input]); return { id: 'id', reference: 'DR-TEST', statusToken: 'status', manageToken: 'manage', rush: false }; },
  },
  '@/lib/discord': { postDesignRequestToDiscord: async (input) => { events.push(['discord', input]); return { ok: true }; } },
  '@/lib/email': { emailDesignRequestToDesigner: async (input) => events.push(['designer', input]), emailDesignRequestConfirmation: async (input) => events.push(['customer', input]) },
  '@/lib/referral-cookie': { refCodeFromCookie: async () => null },
  '@/lib/attribution': { attributionFromCookie: async () => null },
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
    '@/lib/design-revision-limits': {},
    '@/lib/design-revision-locks': {},
    '@/lib/ai-concept-handoff': policy,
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
  assert.equal(writes.find(([k]) => k === 'order')[1].rush, false);
  assert.equal(writes.find(([k]) => k === 'update')[1].approvedDesignUrl, saved.approvedDesignUrl);
  for (const forbidden of ['submittedAt', 'specConfirmedAt', 'invoicePaidAt', 'depositPaidAt', 'printFileVerifiedAt']) assert.equal(saved[forbidden], undefined);
  writes.length = 0;
  await lib.createDesignRequest({ ...base, conceptChanges: 'Change the collar' });
  assert.equal(writes[0][1].status, 'changes_requested');
  assert.equal(writes[0][1].approvedAt, undefined);
  assert.equal(writes[0][1].changeRequests[0].generalNote, 'Change the collar');
  assert.equal(writes.length, 1);
  console.log('Actual intake route passed: approval, verified image, invalid consent/token, image mismatch, requested changes, legacy behavior, notification flags. No external calls.');
  console.log('Actual persistence helper passed: consent audit, exact image, linked-order reference, changes stay unapproved, no payment/spec/print authorization.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
