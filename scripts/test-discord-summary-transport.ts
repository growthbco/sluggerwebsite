/** Offline only. The evaluated module receives a scripted fetch and fake
 * environment; no real Discord credentials or network calls are available. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import type * as transport from "../src/lib/discord-bot";

const THREAD = "111111111111111111";
const MESSAGE = "222222222222222222";
const REPLACEMENT = "333333333333333333";
const BOT = "444444444444444444";
const FORUM = "555555555555555555";
const PROJECT = "design:offline-project";
const MARKER = `slugger-current-summary:v1:${createHash("sha256").update(PROJECT).digest("hex").slice(0, 24)}`;
const CHANNEL = `/channels/${THREAD}`;
const MESSAGE_PATH = `${CHANNEL}/messages/${MESSAGE}`;
const input = { threadId: THREAD, projectKey: PROJECT, body: { content: "Current summary", embeds: [{ title: "Current project", footer: { text: "Staff summary" } }],
  components: [{ type: 1, components: [{ type: 2, style: 5, label: "Open staff record", url: "https://example.invalid/admin/project" }] }] } };
const activeThread = { id: THREAD, parent_id: FORUM, thread_metadata: { archived: false, locked: false }, applied_tags: [] };
const message = { id: MESSAGE, channel_id: THREAD, author: { id: BOT }, pinned: false, embeds: [{ footer: { text: `Staff summary\n${MARKER}` } }] };

type Call = { method: string; path: string; body?: Record<string, unknown> };
type Step = {
  method?: string; path: string; status?: number; data?: unknown;
  headers?: Record<string, string>; raw?: string; error?: "network" | "timeout";
};
const source = ts.transpileModule(readFileSync(new URL("../src/lib/discord-bot.ts", import.meta.url), "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

function harness(steps: Step[], token: string | undefined = "offline-token") {
  const calls: Call[] = [];
  const delays: number[] = [];
  let now = 0;
  let timerId = 0;
  const timers = new Map<number, () => void>();
  const evaluated = { exports: {} };
  runInNewContext(source, {
    module: evaluated, exports: evaluated.exports,
    require(name: string) {
      assert.equal(name, "node:crypto", "Only the hashing library is available");
      return { createHash };
    },
    process: { env: { DISCORD_BOT_TOKEN: token } },
    Date: { now: () => now }, AbortController,
    setTimeout(callback: () => void, ms: number) {
      const id = ++timerId;
      if (ms < 5000) {
        delays.push(ms);
        now += ms;
        queueMicrotask(callback);
      } else {
        timers.set(id, callback);
      }
      return id;
    },
    clearTimeout(id: number) { timers.delete(id); },
    console: { error() { assert.fail("Never log Discord response bodies, token or thrown fetch errors"); } },
    async fetch(url: string, options: RequestInit) {
      assert.ok(url.startsWith("https://discord.com/api/v10/"));
      const path = url.slice("https://discord.com/api/v10".length);
      const method = options.method ?? "GET";
      assert.equal(new Headers(options.headers).get("Authorization"), `Bot ${token}`);
      assert.equal(options.cache, "no-store");
      assert.ok(options.signal);
      calls.push({ method, path, body: typeof options.body === "string" ? JSON.parse(options.body) : undefined });
      const next = steps.shift();
      assert.ok(next, `Unexpected ${method} ${path}`);
      assert.equal(method, next.method ?? "GET");
      assert.equal(path, next.path);
      if (next.error === "network") throw new Error("Secret token in deliberately unsafe transport error");
      if (next.error === "timeout") {
        const abort = [...timers.values()].at(-1);
        assert.ok(abort);
        abort();
        assert.equal(options.signal?.aborted, true);
        throw new DOMException("Timed out", "AbortError");
      }
      const status = next.status ?? 200;
      return new Response(status === 204 ? null : next.raw ?? JSON.stringify(next.data ?? {}), {
        status, headers: next.headers,
      });
    },
  }, { filename: "discord-bot.ts" });
  return {
    api: evaluated.exports as typeof transport,
    calls, delays,
    done() {
      assert.equal(steps.length, 0, "Every expected request was performed");
      assert.equal(timers.size, 0, "Abort timers are always cleared");
    },
  };
}
const getThread = (data: unknown = activeThread): Step => ({ path: CHANNEL, data });
const getMessage = (data: unknown = message): Step => ({ path: MESSAGE_PATH, data });
const getIdentity = (): Step => ({ path: "/users/@me", data: { id: BOT } });
const updateMessage = (id = MESSAGE): Step => ({ method: "PATCH", path: `${CHANNEL}/messages/${id}`, data: { ...message, id } });
const pinMessage = (id = MESSAGE): Step => ({ method: "PUT", path: `${CHANNEL}/messages/pins/${id}`, status: 204 });
const createMessage = (): Step => ({ method: "POST", path: `${CHANNEL}/messages`, data: { ...message, id: REPLACEMENT } });

async function main() {
  const missing = harness([], "");
  assert.equal((await missing.api.upsertDiscordCurrentSummary(input)).reason, "bot_unavailable");
  assert.equal(await missing.api.setThreadStageTag(THREAD, "👀 Awaiting Review"), false);
  missing.done();

  const invalid = harness([]);
  assert.equal((await invalid.api.upsertDiscordCurrentSummary({ ...input, threadId: "../other-channel" })).reason, "invalid_input");
  invalid.done();

  for (const state of ["archived", "locked"]) {
    const test = harness([getThread({ ...activeThread, thread_metadata: { [state]: true } })]);
    assert.equal((await test.api.upsertDiscordCurrentSummary(input)).reason, `thread_${state}`);
    test.done();
  }

  const fresh = harness([getThread(), createMessage(), updateMessage(REPLACEMENT), pinMessage(REPLACEMENT)]);
  const freshResult = await fresh.api.upsertDiscordCurrentSummary(input);
  assert.equal(freshResult.ok, true);
  assert.equal(freshResult.messageId, REPLACEMENT);
  assert.equal(freshResult.pinned, true);
  assert.equal(freshResult.created, true);
  const created = fresh.calls[1].body!;
  assert.equal(created.enforce_nonce, true);
  assert.equal(typeof created.nonce, "string");
  assert.ok(String(created.nonce).length <= 25);
  assert.deepEqual(created.allowed_mentions, { parse: [] });
  assert.deepEqual(created.components, input.body.components, "Staff link buttons survive creation");
  assert.deepEqual(fresh.calls[2].body?.components, input.body.components, "Staff link buttons survive editing");
  assert.deepEqual(fresh.calls[2].body?.allowed_mentions, { parse: [] });
  assert.equal((created.embeds as Array<{ footer: { text: string } }>)[0].footer.text, `Staff summary\n${MARKER}`);
  assert.equal(input.body.embeds[0].footer.text, "Staff summary", "Input is never mutated");
  fresh.done();

  const known = harness([getThread(), getMessage(), getIdentity(), updateMessage(), pinMessage()]);
  assert.equal((await known.api.upsertDiscordCurrentSummary({ ...input, messageId: MESSAGE, beforeCreate: async () => { assert.fail("Existing-ID edits never mark creation pending"); } })).ok, true);
  assert.equal(known.calls.some((call) => call.method === "POST"), false);
  known.done();

  const alreadyPinned = harness([getThread(), getMessage({ ...message, pinned: true }), getIdentity(), { ...updateMessage(), data: { ...message, pinned: true } }]);
  assert.equal((await alreadyPinned.api.upsertDiscordCurrentSummary({ ...input, messageId: MESSAGE })).pinned, true);
  alreadyPinned.done();

  const unpinnedDuringEdit = harness([getThread(), getMessage({ ...message, pinned: true }), getIdentity(), updateMessage(), pinMessage()]);
  assert.equal((await unpinnedDuringEdit.api.upsertDiscordCurrentSummary({ ...input, messageId: MESSAGE })).pinned, true);
  unpinnedDuringEdit.done();

  const blockedIntent = harness([getThread()]);
  const intentResult = await blockedIntent.api.upsertDiscordCurrentSummary({ ...input, beforeCreate: async () => { throw new Error("Database intent write failed"); } });
  assert.equal(intentResult.ok, false);
  assert.equal(blockedIntent.calls.some((call) => call.method === "POST"), false);
  blockedIntent.done();

  for (const [existing, reason] of [
    [{ ...message, author: { id: "666666666666666666" } }, "message_not_owned"],
    [{ ...message, webhook_id: "777777777777777777" }, "message_not_owned"],
    [{ ...message, embeds: [{ footer: { text: "Unrelated bot notification" } }] }, "marker_mismatch"],
    [{ ...message, embeds: [{ footer: { text: `${MARKER}:other-project` } }] }, "marker_mismatch"],
  ] as const) {
    const test = harness([getThread(), getMessage(existing), getIdentity()]);
    assert.equal((await test.api.upsertDiscordCurrentSummary({ ...input, messageId: MESSAGE })).reason, reason);
    assert.equal(test.calls.every((call) => call.method === "GET"), true);
    test.done();
  }

  for (const error of ["403", "network", "timeout"] as const) {
    const failed: Step = error === "403" ? { path: MESSAGE_PATH, status: 403 } : { path: MESSAGE_PATH, error };
    const test = harness([getThread(), failed]);
    const result = await test.api.upsertDiscordCurrentSummary({ ...input, messageId: MESSAGE });
    assert.equal(result.ok, false);
    assert.equal(result.messageId, MESSAGE);
    assert.equal(test.calls.some((call) => call.method === "POST"), false, "Unreadable does not mean deleted");
    test.done();
  }

  for (const duringEdit of [false, true]) {
    const before: Step[] = duringEdit
      ? [getMessage(), getIdentity(), { method: "PATCH", path: MESSAGE_PATH, status: 404 }]
      : [{ path: MESSAGE_PATH, status: 404 }];
    const test = harness([getThread(), ...before, createMessage(), updateMessage(REPLACEMENT), pinMessage(REPLACEMENT)]);
    let intentCalls = 0;
    const result = await test.api.upsertDiscordCurrentSummary({ ...input, messageId: MESSAGE, beforeCreate: async () => { intentCalls++; } });
    assert.equal(result.ok, true);
    assert.equal(intentCalls, 1, "A deleted-ID replacement records intent immediately before POST");
    assert.equal(result.messageId, REPLACEMENT);
    assert.notEqual(test.calls.find((call) => call.method === "POST")?.body?.nonce, created.nonce, "Deleted saved IDs have their own replacement nonce");
    test.done();
  }

  const editForbidden = harness([getThread(), getMessage(), getIdentity(), { method: "PATCH", path: MESSAGE_PATH, status: 403 }]);
  assert.equal((await editForbidden.api.upsertDiscordCurrentSummary({ ...input, messageId: MESSAGE })).status, 403);
  editForbidden.done();

  const pinForbidden = harness([getThread(), createMessage(), updateMessage(REPLACEMENT), { method: "PUT", path: `${CHANNEL}/messages/pins/${REPLACEMENT}`, status: 403 }]);
  const unpinned = await pinForbidden.api.upsertDiscordCurrentSummary(input);
  assert.equal(unpinned.ok, true, "Saved summaries survive a pin permission failure");
  assert.equal(unpinned.messageId, REPLACEMENT);
  assert.equal(unpinned.pinned, false);
  assert.equal(unpinned.reason, "pin_failed");
  assert.equal(unpinned.status, 403);
  pinForbidden.done();

  for (const retry of [
    { status: 500, raw: "upstream failed" },
    { status: 429, data: { retry_after: 0.125 } },
    { status: 429, headers: { "Retry-After": "0.25" }, data: { retry_after: 0.1 } },
  ]) {
    const test = harness([getThread(), { method: "POST", path: `${CHANNEL}/messages`, ...retry }, createMessage(), updateMessage(REPLACEMENT), pinMessage(REPLACEMENT)]);
    assert.equal((await test.api.upsertDiscordCurrentSummary(input)).ok, true);
    const posts = test.calls.filter((call) => call.method === "POST");
    assert.deepEqual(posts[0].body, posts[1].body, "Every creation retry uses the same enforced nonce");
    assert.equal(posts[0].body?.nonce, created.nonce, "Initial creation is stable across invocations");
    assert.equal(test.delays.length, 1);
    assert.equal(test.delays[0], retry.status === 500 ? 250 : "headers" in retry ? 250 : 125);
    test.done();
  }

  const longLimit = harness([getThread(), { method: "POST", path: `${CHANNEL}/messages`, status: 429, data: { retry_after: 65 } }]);
  assert.equal((await longLimit.api.upsertDiscordCurrentSummary(input)).reason, "rate_limited");
  assert.equal(longLimit.delays.length, 0, "Do not retry early or hang waiting for a long rate limit");
  longLimit.done();

  const exhausted = harness([getThread(), ...Array.from({ length: 3 }, (): Step => ({ method: "POST", path: `${CHANNEL}/messages`, status: 503 }))]);
  const uncertain = await exhausted.api.upsertDiscordCurrentSummary(input);
  assert.equal(uncertain.ok, false);
  assert.equal(uncertain.uncertain, true);
  assert.equal(uncertain.messageId, null);
  assert.deepEqual(exhausted.delays, [250, 500]);
  exhausted.done();

  for (const failure of [{ error: "network" as const }, { error: "timeout" as const }, { raw: "not-json" }]) {
    const test = harness([getThread(), { method: "POST", path: `${CHANNEL}/messages`, ...failure }]);
    assert.equal((await test.api.upsertDiscordCurrentSummary(input)).uncertain, true);
    test.done();
  }

  const recoverId = harness([getThread(), createMessage(), { method: "PATCH", path: `${CHANNEL}/messages/${REPLACEMENT}`, status: 403 }]);
  const recoverResult = await recoverId.api.upsertDiscordCurrentSummary(input);
  assert.equal(recoverResult.ok, false);
  assert.equal(recoverResult.messageId, REPLACEMENT, "Persist a new ID even if post-create body refresh fails");
  recoverId.done();

  const tags = [
    { id: "old-stage", name: "🎨 Designing" },
    { id: "new-stage", name: "👀 Awaiting Review" },
    { id: "rush", name: "⚡ Rush" },
    { id: "priority", name: "🔥 Priority" },
    ...Array.from({ length: 5 }, (_, i) => ({ id: `manual-${i}`, name: `Custom ${i}` })),
  ];
  const forum = (): Step => ({ path: `/channels/${FORUM}`, data: { available_tags: tags } });
  const apply = (): Step => ({ method: "PATCH", path: CHANNEL, data: activeThread });
  const full = harness([getThread({ ...activeThread, applied_tags: tags.slice(-5).map((tag) => tag.id) }), forum(), apply()]);
  assert.equal(await full.api.setThreadStageTag(THREAD, "👀 Awaiting Review", { serviceLevel: "rush" }), true);
  assert.deepEqual(full.calls[2].body?.applied_tags, ["new-stage", "rush", "manual-0", "manual-1", "manual-2"], "Stage and service survive the five-tag cap");
  full.done();

  const switching = harness([getThread({ ...activeThread, applied_tags: ["old-stage", "rush", "manual-0"] }), forum(), apply()]);
  assert.equal(await switching.api.setThreadStageTag(THREAD, "👀 Awaiting Review", { serviceLevel: "priority" }), true);
  assert.deepEqual(switching.calls[2].body?.applied_tags, ["new-stage", "priority", "manual-0"]);
  switching.done();

  for (const serviceLevel of [undefined, "standard"] as const) {
    const test = harness([getThread({ ...activeThread, applied_tags: ["old-stage", "priority", "manual-0"] }), forum(), apply()]);
    assert.equal(await test.api.setThreadStageTag(THREAD, "👀 Awaiting Review", { serviceLevel }), true);
    assert.deepEqual(test.calls[2].body?.applied_tags, serviceLevel ? ["new-stage", "manual-0"] : ["new-stage", "priority", "manual-0"]);
    test.done();
  }

  const taggedArchive = harness([getThread({ ...activeThread, thread_metadata: { archived: true } })]);
  assert.equal(await taggedArchive.api.setThreadStageTag(THREAD, "👀 Awaiting Review"), false);
  taggedArchive.done();

  const configured = { id: "custom", name: "Custom", moderated: true, emoji_id: null, emoji_name: "🧵" };
  const newTag = { id: "new-stage", name: "👀 Awaiting Review" };
  const configuration = harness([
    getThread({ ...activeThread, applied_tags: ["custom"] }),
    { path: `/channels/${FORUM}`, data: { available_tags: [configured] } },
    { method: "PATCH", path: `/channels/${FORUM}`, data: { available_tags: [configured, newTag] } }, apply(),
  ]);
  assert.equal(await configuration.api.setThreadStageTag(THREAD, "👀 Awaiting Review"), true);
  assert.deepEqual(configuration.calls[2].body?.available_tags, [configured, { name: "👀 Awaiting Review" }]);
  assert.equal(configuration.calls.some((call) => call.body && "permission_overwrites" in call.body), false);
  configuration.done();

  const tagLimit = harness([
    getThread(), { path: `/channels/${FORUM}`, data: { available_tags: Array.from({ length: 20 }, (_, i) => ({ id: String(i), name: `Custom ${i}` })) } },
  ]);
  assert.equal(await tagLimit.api.setThreadStageTag(THREAD, "👀 Awaiting Review"), false, "Never replace or exceed the forum's available tag limit");
  tagLimit.done();

  console.log("Discord summary transport: offline ownership, upsert, nonce, retry, pin, archive and stage-tag tests passed.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
