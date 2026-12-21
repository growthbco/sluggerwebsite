// node --require tsx/cjs scripts/test-design-review.cjs
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");

function stub(path, exports) {
  const file = require.resolve(path);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

const design = {
  id: "example", reference: "DR-EXAMPLE", teamName: "Sample Team",
  statusToken: "public", contactEmail: "customer@example.invalid",
  contactPhone: "+12025550102", discordThreadId: "example-thread",
};
const bonans = { role: "designer", name: "Bonans" };
const attachments = [
  "https://example.public.blob.vercel-storage.com/sample.png",
  "https://example.public.blob.vercel-storage.com/sample.pdf",
];
const writes = [], emails = [], notices = [], texts = [], pending = [], prompts = [];
let session = null, output, network = 0;
global.fetch = async () => { network++; throw Error("Offline tests only"); };
stub("../src/lib/admin-auth", {
  requireApiRole: async area => {
    assert.equal(area, "production");
    if (!session) return { ok: false, status: 401 };
    if (session.role === "follow_up") return { ok: false, status: 403 };
    return { ok: true, session };
  },
});
stub("../src/db", { dbEnabled: () => true });
stub("../src/lib/design-assistant", {
  generateJson: async prompt => {
    prompts.push(prompt);
    if (output instanceof Error) throw output;
    return output;
  },
});
stub("../src/lib/design-requests", {
  getByManageToken: async token => token === "manage" ? design : null,
  getByStatusToken: async token => token === "public" ? design : null,
  getById: async () => null, // Stop the delayed assistant after a customer reply.
  addDesignMessage: async (id, from, text, name, attachments) => {
    writes.push({ id, from, text, name, attachments });
    return [{ from, text, name, attachments }];
  },
});
stub("../src/lib/team-orders", {});
stub("../src/lib/team-order-pricing", {});
stub("../src/lib/email", { emailDesignerMessage: async data => emails.push(data) });
stub("../src/lib/discord", { postDesignThreadUpdate: async data => notices.push(data) });
stub("../src/lib/sms", {
  textedRecently: async () => false,
  smsIfConsented: async data => texts.push(data),
});
stub("@vercel/functions", { waitUntil: task => pending.push(task) });

const polish = require("../src/app/api/admin/design-request/polish/route").POST;
const message = require("../src/app/api/design-request/[token]/message/route").POST;
function request(body) {
  return new Request("https://example.invalid/", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
const counts = () => [writes.length, emails.length, notices.length, texts.length, pending.length];

async function preview(input, expected) {
  const response = await polish(request(input));
  assert.equal(response.status, expected);
  assert.match(response.headers.get("cache-control"), /no-store/);
  const data = await response.json();
  if (expected === 200) assert.deepEqual(Object.keys(data), ["suggestion"]);
  else {
    assert.deepEqual(Object.keys(data), ["error"]);
    assert.ok(data.error && !data.error.includes("private provider failure"));
  }
  return data.suggestion;
}
async function send(body, expected, token = "manage") {
  const before = counts();
  const response = await message(request(body), { params: Promise.resolve({ token }) });
  assert.equal(response.status, expected);
  if (expected !== 200) assert.deepEqual(counts(), before, "Rejected reply had side effects");
  else assert.equal((await response.json()).ok, true);
}

async function check() {
  const draft = { text: "confirm 3XL for $40 by Friday" };
  await preview(draft, 401);
  await send({ ...draft, wordingReviewed: true }, 401);
  session = { role: "follow_up", name: "Bonans" };
  await preview(draft, 403);
  await send({ ...draft, wordingReviewed: true }, 403);
  for (session of [{ role: "owner", name: "Bonans" }, { role: "staff", name: "Bonans" },
    { role: "designer", name: "Other" }]) await preview(draft, 403);

  session = bonans;
  for (const input of ["{", null, {}, [], { text: 7 }, { text: " " }, { text: "x".repeat(2001) },
    { ...draft, attachments }, { ...draft, messages: [] }, { ...draft, name: "Staff" },
    { ...draft, manageToken: "manage" }, { ...draft, wordingReviewed: true }]) await preview(input, 400);
  assert.equal(prompts.length, 0);
  output = { suggestion: "Please confirm [[F0]] for [[F1]] by Friday." };
  assert.equal(await preview(draft, 200), "Please confirm 3XL for $40 by Friday.");
  assert.doesNotMatch(prompts[0], /3XL|\$40|Bonans|customer@example|Sample Team/);
  output = { suggestion: "x".repeat(2000) };
  assert.equal(await preview({ text: output.suggestion }, 200), output.suggestion);
  output = { suggestion: "x".repeat(2001) };
  await preview({ text: "Sample" }, 503);
  output = { suggestion: "Please confirm [[F0]] for [[F1]] by Monday." };
  await preview(draft, 503);
  const artDraft = { text: "Check logo on left sleeve and number 14 on back." };
  output = { suggestion: "Could you check the logo on the left sleeve and number [[F0]] on the back?" };
  assert.equal(await preview(artDraft, 200), "Could you check the logo on the left sleeve and number 14 on the back?");
  output = { suggestion: "Check the logo on the right sleeve and number [[F0]] on the back." };
  await preview(artDraft, 503);
  output = { suggestion: "Check the logo on the left sleeve and number [[F0]] on the back. Ready for production!" };
  await preview(artDraft, 503);
  output = new Error("private provider failure");
  await preview(draft, 503);
  assert.deepEqual(counts(), [0, 0, 0, 0, 0], "Preview must never send");
  const modelCalls = prompts.length;

  for (const wordingReviewed of [undefined, false, null, "true", 1]) {
    await send({ ...draft, name: "Other", attachments, wordingReviewed }, 409);
  }
  await send(draft, 409);
  await send({ text: "x".repeat(2001), wordingReviewed: true }, 400);
  const text = "Please check the attached proof.\nIs 3XL correct?";
  await send({ text, name: "Other", attachments, wordingReviewed: true }, 200);
  assert.deepEqual(writes[0], { id: design.id, from: "designer", text, name: "Bonans", attachments });
  assert.equal(emails[0].fromName, "Bonans");
  assert.equal(emails[0].to, design.contactEmail);
  assert.ok(emails[0].text.startsWith(text));
  assert.equal(notices[0].description, emails[0].text);
  assert.equal(notices[0].imageUrl, attachments[0]);
  assert.deepEqual(counts(), [1, 1, 1, 1, 0]);
  await send({ attachments }, 200);
  assert.deepEqual(writes[1], { id: design.id, from: "designer", text: "", name: "Bonans", attachments });
  await send({ text: "x".repeat(2000), wordingReviewed: true }, 200);
  assert.equal(writes.at(-1).text.length, 2000);
  session = { role: "designer", name: "Other" };
  await send({ ...draft, name: "Bonans" }, 200);
  assert.equal(writes.at(-1).name, "Other");
  session = { role: "staff", name: "Staff" };
  await send({ ...draft, name: "Bonans" }, 200);
  assert.equal(writes.at(-1).name, "Bonans");

  // Public status tokens identify customers. Skip the real 2–3 minute delay.
  session = null;
  const originalTimeout = global.setTimeout;
  try {
    global.setTimeout = (fn, ms, ...args) => originalTimeout(fn, ms >= 120000 ? 0 : ms, ...args);
    await send({ ...draft, name: "Bonans" }, 200, "public");
    await Promise.all(pending);
  } finally {
    global.setTimeout = originalTimeout;
  }
  assert.deepEqual(writes.at(-1), { id: design.id, from: "client", text: draft.text, name: undefined, attachments: [] });
  assert.equal(prompts.length, modelCalls, "Sending must never generate a new rewrite");
  assert.equal(network, 0);
  console.log("PASS design review permissions, limits, privacy, confirmation, notifications and customer replies");
}
check().catch(error => { console.error(error); process.exitCode = 1; });
