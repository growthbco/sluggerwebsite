// node --require tsx/cjs scripts/test-polish-text.cjs
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");

const stub = (path, exports) => {
  const file = require.resolve(path);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
let role = "designer", name = "Offline Staff", prompt = "", output, calls = 0, network = 0;
global.fetch = async () => { network++; throw Error("Offline tests only"); };
stub("../src/lib/admin-auth", {
  requireApiRole: async area => {
    assert.equal(area, "conversations");
    return !role ? { ok: false, status: 401 } : role === "follow_up" ? { ok: false, status: 403 } :
      { ok: true, session: { role, name } };
  },
});
stub("../src/lib/design-assistant", {
  generateJson: async (input, schema) => {
    calls++;
    prompt = input;
    assert.deepEqual(schema.required, ["suggestion"]);
    if (output instanceof Error) throw output;
    return output;
  },
});

const { POST } = require("../src/app/api/admin/sms/polish/route");
async function post(input, status = 200) {
  const response = await POST(new Request("https://example.invalid/api/admin/sms/polish", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: typeof input === "string" ? input : JSON.stringify(input),
  }));
  assert.equal(response.status, status, JSON.stringify(input).slice(0, 100));
  assert.match(response.headers.get("cache-control"), /no-store/);
  const data = await response.json();
  if (status !== 200) {
    assert.deepEqual(Object.keys(data), ["error"]);
    assert.ok(data.error && !data.error.includes("provider detail"));
  } else assert.deepEqual(Object.keys(data), ["suggestion"]);
  return data.suggestion;
}

async function check() {
  role = null;
  await post({ text: "check this" }, 401);
  role = "follow_up";
  await post({ text: "check this" }, 403);
  for (role of ["owner", "staff", "designer"]) await post({ text: "check this" }, 403);
  name = "Bonans";
  role = "designer";
  for (const input of ["{", null, [], {}, {text: 123}, {text: "   "}, {text: "x".repeat(1501)},
    {text: "hey", phone: "555"}, {text: "hey", messages: []}, {text: "hey", note: true},
    {text: "hey", channel: "sms"}, {text: "hey", mediaUrls: []}]) {
    await post(input, 400);
  }
  await post({ text: "fake [[F0]]" }, 503);
  assert.equal(calls, 0);

  const url = "https://shop.example.invalid/review/a?key=sample&v=2";
  const email = "orders+group@example.invalid";
  const source = "TO-ABCDEF 2XL x3 $1,250.00 by 1/8/27 email " + email + " check " + url;
  output = { suggestion: " For [[F0]], please confirm [[F1]] [[F2]] at [[F3]] by [[F4]]. Email [[F5]] or check [[F6]]. " };
  assert.equal(await post({ text: source }),
    "For TO-ABCDEF, please confirm 2XL x3 at $1,250.00 by 1/8/27. Email " + email + " or check " + url + ".");
  for (const detail of [url, email, "TO-ABCDEF", "2XL", "x3", "$1,250.00", "1/8/27", "Bonans"]) {
    assert.ok(!prompt.includes(detail), detail);
  }
  output = { suggestion: "Could you please confirm the sleeve color?" };
  assert.equal(await post({text:"   tell sleeve color    "}), output.suggestion);
  assert.ok(prompt.endsWith(JSON.stringify("tell sleeve color")));
  output = { suggestion: "We can’t guarantee delivery by Friday." };
  assert.equal(await post({text:"cannot guarantee delivery by Friday"}), output.suggestion);
  assert.equal(await post({text:"cant guarantee delivery by Friday"}), output.suggestion);
  output = { suggestion: "Please call [[F0]] before [[F1]] about the [[F2]] deposit." };
  assert.equal(await post({text:"call (555) 010-3222 before 3pm re 50% deposit"}),
    "Please call (555) 010-3222 before 3pm about the 50% deposit.");
  assert.ok(!prompt.includes("010-3222"));
  output = { suggestion: "x".repeat(1500) };
  assert.equal((await post({text:output.suggestion})).length, 1500);

  const draft = {text:"Can we send 2 for $40 by Friday?"};
  for (const suggestion of [
    "Can we send [[F0]] by Friday?", "Can we send [[F1]] for [[F0]] by Friday?",
    "Can we send [[F0]] for [[F1]] [[F1]] by Friday?", "Can we send [[F0]] for [[F9]] by Friday?",
    "Can we send [[F0]] for [[F1]]0 by Friday?", "Can we send [[F0]] for [[F1]] by Friday plus $8?",
    "Can we send [[F0]] for [[F1]] by Friday plus ten dollars?", "Can we send [[F0]] for [[F1]] by Monday?",
    "Can we send [[F0]] for [[F1]] by Friday? Visit https://example.invalid",
    "Can we send [[F0]] for [[F1]] by Friday? Contact me@other.invalid",
    "We will send [[F0]] for [[F1]] by Friday?", "We can send [[F0]] for [[F1]] by Friday.",
    "Can we send [[F0]] for [[F1]] by Friday? " + "x".repeat(1500),
    "Can we send [[F0]] for [[F1]] by Friday?\u202e", "", null, 1, {},
  ]) {
    output = {suggestion};
    await post(draft, 503);
  }
  output = {suggestion:"We can guarantee delivery."};
  await post({text:"We cannot guarantee delivery."}, 503);
  output = {suggestion:"We will deliver it."};
  await post({text:"We may deliver it."}, 503);
  output = {suggestion:"Do you want a blue jersey?"};
  await post({text:"do you want red jersey?"}, 503);
  output = {suggestion:"Please allow [[F0]] days."};
  await post({text:"wait 2 weeks"}, 503);
  for (output of [null, {}, new Error("provider detail")]) await post({text:"Need proof"}, 503);
  // Check the actual send handlers with in-memory writes and no provider.
  const sends = [], saved = [];
  stub("../src/db", {
    dbEnabled: () => true,
    getDb: () => ({insert:()=>({values:row=>({returning:async()=>{saved.push(row);return [row];}})})}),
  });
  stub("../src/lib/sms", {
    toE164: value => value,
    sendSms: async (...args) => { sends.push(args); return {ok:true}; },
  });
  const sms = require("../src/app/api/admin/sms/route").POST;
  const quick = require("../src/app/api/admin/team-order/text/route").POST;
  const submit = (payload, handler = sms) => handler(new Request("https://example.invalid/", {
    method:"POST", body:JSON.stringify({phone:"+12025550106",...payload}),
  }));
  role = "designer";
  name = "Bonans";
  assert.equal((await submit({body:"Old tab"})).status,409);
  assert.equal((await submit({body:"Not reviewed",wordingReviewed:"false"})).status,409);
  assert.equal((await submit({message:"Quick text"},quick)).status,409);
  assert.equal((await submit({body:"X".repeat(1501),wordingReviewed:true})).status,400);
  assert.equal(saved.length,0);
  assert.equal((await submit({body:"Private",note:true})).status,200);
  assert.equal(saved[0].direction,"note");
  assert.equal(sends.length,0);
  const mediaUrls=["https://example.public.blob.vercel-storage.com/example.jpg"];
  assert.equal((await submit({body:"Final edit",wordingReviewed:true,channel:"whatsapp",mediaUrls})).status,200);
  assert.deepEqual(sends[0],["+12025550106","Final edit","whatsapp",mediaUrls]);
  assert.equal(saved[1].body,"Final edit");
  assert.equal((await submit({mediaUrls})).status,200);
  name = "Another designer";
  assert.equal((await submit({body:"Existing flow"})).status,200);
  assert.equal(sends.length,3);
  assert.equal(network, 0);
  console.log("PASS text review permissions, input, privacy, fact preservation, unsafe edits and provider failures");
}
check().catch(e => { console.error(e); process.exitCode = 1; });
