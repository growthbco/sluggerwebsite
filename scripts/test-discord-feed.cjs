// Offline only. Run with node --require tsx/cjs scripts/test-discord-feed.cjs
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PGlite } = require("@electric-sql/pglite");
const { generateDrizzleJson, generateMigration } = require("drizzle-kit/api");
const { drizzle } = require("drizzle-orm/pglite");
const schema = require("../src/db/schema");

function mock(path, exports) {
  const file = require.resolve(path);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

async function run(pg) {
  for (const ddl of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))) await pg.exec(ddl);
  const db = drizzle(pg);
  const guild = "111111111111111111";
  const direct = "222222222222222222";
  const linked = "333333333333333333";
  const token = "offline-private-bot-token";
  process.env.DISCORD_GUILD_ID = guild;
  process.env.DISCORD_BOT_TOKEN = token;
  const contact = { teamName: "Test", contactName: "Example", contactEmail: "private@example.invalid" };
  const [design] = await db.insert(schema.designRequests).values({
    ...contact, reference: "DR-TEST", discordThreadId: linked, statusToken: "private-status-token",
  }).returning();
  const [order, fallback, unrelated] = await db.insert(schema.teamOrders).values([
    { ...contact, reference: "TO-TEST", designRequestId: design.id, discordThreadId: direct },
    { ...contact, reference: "TO-FALLBACK", designRequestId: design.id },
    { ...contact, reference: "TO-OTHER" },
  ]).returning();

  let role = "staff";
  mock("../src/db", { getDb: () => db, dbEnabled: () => true });
  mock("../src/lib/admin-auth", { requireApiRole: async area => {
    assert.equal(area, "money");
    return ["staff", "owner"].includes(role) ? { ok: true, session: { role, name: "Test" } } :
      { ok: false, status: role ? 403 : 401 };
  } });

  const calls = [];
  let thread = direct;
  let metadata = {};
  let messages = [];
  let failure;
  // No fallback to the network. Retain each call even if a handler masks a failure.
  globalThis.fetch = async (input, options) => {
    const req = new Request(input, options);
    const url = new URL(req.url);
    calls.push(req);
    if (req.method !== "GET" || url.origin !== "https://discord.com" ||
        req.headers.get("authorization") !== "Bot " + token) throw Error("Unexpected request");
    const path = "/api/v10/channels/" + thread;
    if (url.pathname === path) return Response.json({
      id: thread, type: 11, guild_id: guild, parent_id: "555555555555555555",
      name: "Team production", thread_metadata: { archived: false }, ...metadata,
    });
    if (url.pathname !== path + "/messages") throw Error("Unexpected Discord resource");
    if (failure) return failure();
    return Response.json(messages);
  };
  const route = require("../src/app/api/admin/discord-feed/route");
  for (const write of ["POST", "PUT", "PATCH", "DELETE"]) assert.equal(route[write], undefined);
  const query = "teamOrderId=" + order.id;
  const designQuery = "designRequestId=" + design.id;
  async function read(params, status, code) {
    calls.length = 0;
    const res = await route.GET(new Request("https://example.invalid/api/admin/discord-feed?" + params));
    const data = await res.json();
    assert.equal(res.status, status, JSON.stringify(data).slice(0, 200));
    assert.match(res.headers.get("cache-control") ?? "", /no-store/);
    // Responses can contain only canonical Discord permalinks, never provider
    // errors, signed file links, internal proof links, raw embeds or credentials.
    assert.doesNotMatch(JSON.stringify(data), /offline-private|private-status-token|private@example|private-error|private-embed|private-bot|private-file|private-link|777777777777777777/);
    if (code) assert.equal(data.code, code);
    for (const req of calls) {
      assert.equal(req.method, "GET");
      assert.equal(req.cache, "no-store");
      assert.equal(req.redirect, "error");
      assert.equal(req.headers.get("authorization"), "Bot " + token);
      const url = new URL(req.url);
      assert.equal(url.origin, "https://discord.com");
      assert.ok(["/api/v10/channels/" + thread, "/api/v10/channels/" + thread + "/messages"].includes(url.pathname));
    }
    return data;
  }
  for (role of ["designer", "follow_up", null]) {
    await read(query, role ? 403 : 401);
    assert.equal(calls.length, 0);
  }
  role = "staff";
  for (const params of ["", "threadId=" + direct, "teamOrderId=bad", query + "&" + designQuery, query + "&" + query,
    query + "&before=bad", query + "&before=" + direct + "&before=" + linked, query + "&threadId=" + linked]) {
    await read(params, 400, "invalid_input");
    assert.equal(calls.length, 0);
  }
  await read("teamOrderId=" + randomUUID(), 404, "not_found");
  assert.equal(calls.length, 0);
  await read("teamOrderId=" + unrelated.id, 404, "unlinked");
  assert.equal(calls.length, 0, "A matching email cannot select a Discord thread");
  delete process.env.DISCORD_BOT_TOKEN;
  await read(query, 503, "unconfigured");
  assert.equal(calls.length, 0);
  process.env.DISCORD_BOT_TOKEN = token;

  for (metadata of [{ type: 0 }, { guild_id: linked }, { id: linked }]) {
    await read(query, 403, "inaccessible");
    assert.equal(calls.length, 1, "Validate the stored channel before fetching any messages");
  }
  metadata = { thread_metadata: { archived: true } };
  const message = i => ({
    id: String(990000000000000100n - BigInt(i)), channel_id: thread, type: 0,
    author: { username: "example", global_name: "Example", id: "777777777777777777" },
    timestamp: new Date(Date.UTC(2026, 11, 20, 17, 0, 59 - i)).toISOString(),
    content: "Update " + i, embeds: [], attachments: [],
  });
  messages = Array.from({ length: 25 }, (_, i) => message(i));
  Object.assign(messages[0], {
    content: "Shipped UPS 1Z999AA10123456784 <@777777777777777777> https://example.invalid/private-link private@example.invalid",
    member: { nick: "Shop" }, edited_timestamp: "2026-12-20T17:14:00Z",
    attachments: [{ filename: "proof.png", url: "https://cdn.discordapp.com/private-file" }],
    embeds: [{ description: "private-embed" }],
  });
  messages[1].author.bot = true;
  messages[1].content = "private-bot";
  messages[2].content = "FedEx 123456789012";
  messages[3].content = "Open /design/status/private-status-token " + token;
  messages[4].content = "DHL 1234567890. Contact 352-555-1234";
  [messages[4], messages[24]] = [messages[24], messages[4]];
  const first = await read(query, 200);
  const base = "https://discord.com/channels/" + guild + "/" + direct;
  assert.equal(first.threadId, direct);
  assert.equal(first.threadUrl, base);
  assert.equal(first.archived, true);
  assert.equal(first.messages.length, 25);
  assert.deepEqual(first.messages.map(m => m.id), Array.from({ length: 25 }, (_, i) => message(i).id));
  assert.equal(first.before, message(24).id);
  assert.equal(new URL(calls.at(-1).url).searchParams.get("limit"), "25");
  const [human, bot] = first.messages;
  assert.equal(human.url, base + "/" + messages[0].id);
  assert.equal(human.at, messages[0].timestamp);
  assert.equal(human.author, "Shop");
  assert.equal(human.edited, true);
  assert.equal(human.bot, false);
  assert.equal(bot.bot, true);
  assert.match(human.text, /Shipped UPS 1Z999AA10123456784/);
  assert.equal(first.messages[2].text, "FedEx 123456789012");
  assert.match(first.messages[4].text, /DHL 1234567890/);
  assert.doesNotMatch(first.messages[4].text, /352-555-1234/);
  assert.deepEqual(human.attachments, ["proof.png"]);
  messages = [message(25)];
  const page = await read(query + "&before=" + first.before, 200);
  assert.equal(new URL(calls.at(-1).url).searchParams.get("before"), first.before);
  assert.equal(page.before, null);
  assert.equal(page.messages[0].id, messages[0].id);

  role = "owner";
  thread = linked;
  metadata = {};
  messages = [{ ...message(1), content: "" }];
  const inherited = await read("teamOrderId=" + fallback.id, 200);
  assert.equal(inherited.threadId, linked);
  assert.ok(inherited.notice, "An unreadable human message needs an access hint");
  messages = [];
  const proof = await read(designQuery, 200);
  assert.equal(proof.threadId, linked);
  assert.deepEqual(proof.messages, []);
  assert.equal(proof.before, null);

  messages = [{ ...message(2), channel_id: direct, content: "private-error" }];
  await read(designQuery, 502, "unavailable");
  failure = () => Response.json({ message: "private-error" }, { status: 403 });
  await read(designQuery, 403, "inaccessible");
  failure = () => { throw Error("private-error"); };
  await read(designQuery, 502, "unavailable");
  failure = () => Response.json({ message: "private-error", retry_after: 7 }, { status: 429, headers: { "retry-after": "7" } });
  const limited = await read(designQuery, 429, "rate_limited");
  assert.ok(limited.retryAfter >= 7);
  console.log("PASS Discord feed roles, explicit links, guild and thread checks, privacy, pagination, permissions, failures and backoff.");
}

const pg = new PGlite();
run(pg).catch(error => { console.error(error); process.exitCode = 1; }).finally(() => pg.close());
