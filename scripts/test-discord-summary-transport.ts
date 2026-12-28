/** Offline only. The evaluated module receives a scripted fetch and fake
 * environment; no real Discord credentials or network calls are available. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import type * as transport from "../src/lib/discord-bot";
import { SERVICE_PREFIXES } from "../src/lib/designer-schedule";

const THREAD = "111111111111111111";
const MESSAGE = "222222222222222222";
const REPLACEMENT = "333333333333333333";
const BOT = "444444444444444444";
const FORUM = "555555555555555555";
const DESIGNER = "666666666666666666";
const PROJECT = "design:offline-project";
const MARKER = `slugger-current-summary:v1:${createHash("sha256").update(PROJECT).digest("hex").slice(0, 24)}`;
const CHANNEL = `/channels/${THREAD}`;
const MESSAGE_PATH = `${CHANNEL}/messages/${MESSAGE}`;
const input = { threadId: THREAD, projectKey: PROJECT, body: { content: "Current summary", embeds: [{ title: "Current project", footer: { text: "Staff summary" } }],
  components: [{ type: 1, components: [{ type: 2, style: 5, label: "Open staff record", url: "https://example.invalid/admin/project" }] }] } };
const activeThread = { id: THREAD, name: "Royals (DR-ABC123)", parent_id: FORUM, thread_metadata: { archived: false, locked: false }, applied_tags: [] };
const message = { id: MESSAGE, channel_id: THREAD, author: { id: BOT }, pinned: false, embeds: [{ footer: { text: `Staff summary\n${MARKER}` } }] };

type Call = { method: string; path: string; body?: Record<string, unknown> };
type Step = {
  method?: string; path: string; status?: number; data?: unknown;
  headers?: Record<string, string>; raw?: string; error?: "network" | "timeout";
  echoPatch?: boolean;
};
const source = ts.transpileModule(readFileSync(new URL("../src/lib/discord-bot.ts", import.meta.url), "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

function harness(steps: Step[], token: string | undefined = "offline-token", designer: string | null = DESIGNER) {
  const calls: Call[] = [];
  const delays: number[] = [];
  let now = 0;
  let timerId = 0;
  const timers = new Map<number, () => void>();
  const evaluated = { exports: {} };
  runInNewContext(source, {
    module: evaluated, exports: evaluated.exports,
    require(name: string) {
      if (name === "./designer-schedule") return { SERVICE_PREFIXES };
      if (name === "./designer-discord-user") return { designerDiscordUserId: () => designer };
      assert.equal(name, "node:crypto", "Only the hashing library and schedule helpers are available");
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
      const data = next.echoPatch ? { ...activeThread, ...calls.at(-1)?.body } : next.data;
      return new Response(status === 204 ? null : next.raw ?? JSON.stringify(data ?? {}), {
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
  assert.equal(await missing.api.sendDesignerScheduleAlert(THREAD, "Rush", "event-1"), false);
  missing.done();

  const invalid = harness([]);
  assert.equal((await invalid.api.upsertDiscordCurrentSummary({ ...input, threadId: "../other-channel" })).reason, "invalid_input");
  assert.equal(await invalid.api.sendDesignerScheduleAlert("../other-channel", "Rush", "event-1"), false);
  assert.equal(await invalid.api.sendDesignerScheduleAlert(THREAD, " ", "event-1"), false);
  assert.equal(await invalid.api.sendDesignerScheduleAlert(THREAD, "Rush", ""), false);
  assert.equal(await invalid.api.sendDesignerScheduleAlert(THREAD, "a".repeat(2000), "event-1"), false);
  assert.equal(invalid.calls.length, 0);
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

  const title = invalid.api.designerThreadTitle;
  assert.equal(title("🚨 RUSH - Royals (DR-123)", "standard"), "🟢 STANDARD — Royals (DR-123)");
  assert.equal(title("Rush — 14U", "rush"), "🟠 RUSH — Rush — 14U");
  assert.equal(title("🟡 PENDING REVIEW — 🚨 RUSH - Big Reds", "priority"), "🔴 PRIORITY — Big Reds");
  const longTitle = title("🟠 RUSH — " + "🐬".repeat(55) + " (DR-DEF456)", "pending");
  assert.ok(longTitle.length <= 100);
  assert.ok(longTitle.endsWith("… (DR-DEF456)"));
  assert.equal(longTitle, decodeURIComponent(encodeURIComponent(longTitle)), "Never split Unicode surrogate pairs");
  assert.equal(title(longTitle, "pending"), longTitle);

  const tags = [
    { id: "old-stage", name: "🎨 Designing" },
    { id: "new-stage", name: "👀 Awaiting Review" },
    { id: "rush", name: "⚡ Rush" },
    { id: "priority", name: "🔥 Priority" },
    { id: "standard", name: "🟢 Standard" },
    { id: "pending", name: "🟡 Pending Review" },
    ...Array.from({ length: 5 }, (_, i) => ({ id: `manual-${i}`, name: `Custom ${i}` })),
  ];
  const forum = (): Step => ({ path: `/channels/${FORUM}`, data: { available_tags: tags } });
  const apply = (): Step => ({ method: "PATCH", path: CHANNEL, echoPatch: true });
  const full = harness([getThread({ ...activeThread, applied_tags: tags.slice(-5).map((tag) => tag.id) }), forum(), apply()]);
  assert.equal(await full.api.setThreadStageTag(THREAD, "👀 Awaiting Review", { serviceLevel: "rush" }), false);
  assert.deepEqual(full.calls[2].body, { name: "🟠 RUSH — Royals (DR-ABC123)" }, "Update the title without discarding custom tags");
  full.done();

  const switching = harness([getThread({ ...activeThread, applied_tags: ["old-stage", "rush", "manual-0"] }), forum(), apply()]);
  assert.equal(await switching.api.setThreadStageTag(THREAD, "👀 Awaiting Review", { serviceLevel: "priority" }), true);
  assert.deepEqual(switching.calls[2].body?.applied_tags, ["new-stage", "priority", "manual-0"]);
  assert.equal(switching.calls[2].body?.name, "🔴 PRIORITY — Royals (DR-ABC123)");
  switching.done();

  for (const serviceLevel of [undefined, "standard", "pending", "rush", "priority"] as const) {
    const test = harness([getThread({ ...activeThread, applied_tags: ["old-stage", "priority", "manual-0"] }), forum(), apply()]);
    assert.equal(await test.api.setThreadStageTag(THREAD, "👀 Awaiting Review", { serviceLevel }), true);
    assert.deepEqual(test.calls[2].body?.applied_tags, ["new-stage", serviceLevel ?? "priority", "manual-0"]);
    assert.equal(test.calls[2].body?.name, serviceLevel ? title(activeThread.name, serviceLevel) : undefined);
    test.done();
  }
  const unchanged = harness([getThread({ ...activeThread, name: title(activeThread.name, "rush"), applied_tags: ["rush", "new-stage"] }), forum()]);
  assert.equal(await unchanged.api.setThreadStageTag(THREAD, "👀 Awaiting Review", { serviceLevel: "rush" }), true);
  assert.equal(unchanged.calls.length, 2, "No writes if the desired title and tags already match");
  unchanged.done();
  const nameOnly = harness([getThread({ ...activeThread, name: "🚨 RUSH - Royals (DR-ABC123)", applied_tags: ["new-stage", "pending"] }), forum(), apply()]);
  assert.equal(await nameOnly.api.setThreadStageTag(THREAD, "👀 Awaiting Review", { serviceLevel: "pending" }), true);
  assert.deepEqual(nameOnly.calls[2].body, { name: "🟡 PENDING REVIEW — Royals (DR-ABC123)" });
  nameOnly.done();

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

  const noSlot = harness([
    getThread({ ...activeThread, applied_tags: ["new-stage", "rush", "manual-0"] }),
    { path: `/channels/${FORUM}`, data: { available_tags: [
      tags[1], tags[2], ...Array.from({ length: 18 }, (_, i) => ({ id: `manual-${i}`, name: `Custom ${i}` })),
    ] } }, apply(),
  ]);
  assert.equal(await noSlot.api.setThreadStageTag(THREAD, "👀 Awaiting Review", { serviceLevel: "standard" }), false);
  assert.deepEqual(noSlot.calls[2].body, { name: "🟢 STANDARD — Royals (DR-ABC123)", applied_tags: ["new-stage", "manual-0"] },
    "Even when a matching label cannot be created remove the stale Rush flag and use the new title");
  noSlot.done();

  for (const bad of [
    { ...activeThread, thread_metadata: { archived: true } },
    { ...activeThread, thread_metadata: { archived: false, locked: true } },
    { ...activeThread, id: MESSAGE },
    { ...activeThread, thread_metadata: undefined },
  ]) {
    const test = harness([getThread(bad), getThread(bad)]);
    assert.equal(await test.api.setThreadStageTag(THREAD, "👀 Awaiting Review", { serviceLevel: "rush" }), false);
    assert.equal(await test.api.sendDesignerScheduleAlert(THREAD, "Rush", "event-1"), false);
    assert.equal(test.calls.length, 2, "No write for an archived, locked or unexpected channel");
    test.done();
  }

  const content = "🟠 RUSH — Print files due Friday @here @everyone <@123> <@&456>";
  const alert = harness([getThread(), { ...createMessage(), status: 500 }, createMessage()]);
  assert.equal(await alert.api.sendDesignerScheduleAlert(THREAD, content, "event-1"), true);
  const posted = alert.calls[1].body!;
  assert.deepEqual(posted, alert.calls[2].body);
  assert.equal(posted.content, `<@${DESIGNER}> ${content}`);
  assert.deepEqual(posted.allowed_mentions, { parse: [], users: [DESIGNER] });
  assert.equal(posted.enforce_nonce, true);
  assert.match(String(posted.nonce), /^[a-f0-9]{25}$/);
  alert.done();
  const silent = harness([getThread(), createMessage(), getThread(), createMessage()], "offline-token", null);
  assert.equal(await silent.api.sendDesignerScheduleAlert(THREAD, content, "event-1"), true);
  assert.deepEqual(silent.calls[1].body?.allowed_mentions, { parse: [] });
  assert.equal(silent.calls[1].body?.content, content);
  assert.equal(silent.calls[1].body?.nonce, posted.nonce);
  assert.equal(await silent.api.sendDesignerScheduleAlert(THREAD, content, "event-2"), true);
  assert.notEqual(silent.calls[3].body?.nonce, posted.nonce);
  silent.done();
  for (const failure of [{ status: 403 }, { error: "timeout" as const }, { data: { ...message, channel_id: FORUM } }]) {
    const test = harness([getThread(), { ...createMessage(), ...failure }]);
    assert.equal(await test.api.sendDesignerScheduleAlert(THREAD, "Rush", "event-1"), false);
    test.done();
  }

  console.log("Discord summary transport: offline ownership, upsert, nonce, retry, pin, archive, stage, priority and designer alert tests passed.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
