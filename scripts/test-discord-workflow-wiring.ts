/** Offline workflow contracts. Real source expressions run with mocked
 * dependencies; no route imports, database connections, or live messages. */
import assert from "node:assert/strict";
import { approvedDesignOptions } from "../src/lib/approved-design-options";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import type * as DesignRequests from "../src/lib/design-requests";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const parse = (path: string) => ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
function nodes<T extends ts.Node>(root: ts.Node, test: (node: ts.Node) => node is T): T[] {
  const matches: T[] = [];
  function visit(node: ts.Node) { if (test(node)) matches.push(node); ts.forEachChild(node, visit); }
  visit(root);
  return matches;
}
const calls = (root: ts.Node, name: string) => nodes(root, ts.isCallExpression).filter((call) => ts.isIdentifier(call.expression) && call.expression.text === name);
function property(object: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  const member = object.properties.find((entry) => "name" in entry && entry.name && (ts.isIdentifier(entry.name) || ts.isStringLiteral(entry.name)) && entry.name.text === name);
  if (member && ts.isPropertyAssignment(member)) return member.initializer;
  if (member && ts.isShorthandPropertyAssignment(member)) return member.name;
}
function variable(file: ts.SourceFile, name: string): ts.Expression {
  const declarations = nodes(file, ts.isVariableDeclaration).filter((entry) => ts.isIdentifier(entry.name) && entry.name.text === name);
  assert.equal(declarations.length, 1, `Expected one ${name} declaration in ${file.fileName}`);
  assert.ok(declarations[0].initializer);
  return declarations[0].initializer;
}
function evaluate(expression: ts.Expression, scope: Record<string, unknown>): unknown {
  const program = ts.transpileModule(`module.exports = (${expression.getText()});`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const evaluated = { exports: undefined as unknown };
  runInNewContext(program, { module: evaluated, ...scope, fetch() { assert.fail("No network is available"); } });
  return evaluated.exports;
}
const native = <T>(value: T): T => JSON.parse(JSON.stringify(value));

function designHarness(request: { archivedAt?: Date | null; archivedNote?: string; discordThreadId?: string; status?: string } = {}) {
  const events: string[] = [];
  const patches: Record<string, unknown>[] = [];
  const dependencies: Record<string, unknown> = {
    "node:crypto": { randomUUID() { assert.fail("No tokens may be created"); } },
    "drizzle-orm": { eq: (...args: unknown[]) => args },
    "@/db": { getDb: () => ({
      select: () => ({ from: () => ({ where: () => ({ limit: async () => [request] }) }) }),
      update: () => ({ set: (patch: Record<string, unknown>) => ({ where: async () => { patches.push(patch); events.push("save"); } }) }),
    }) },
    "@/db/schema": { designRequests: {}, teamOrders: {}, designLabVisitors: {}, designLabRenders: {} },
    "@/lib/proof-follow-up-policy": { UNRESPONSIVE_ARCHIVE_NOTE: "Unresponsive - no reply", isUnresponsiveArchiveNote: (note?: string) => note?.startsWith("Unresponsive - no reply") },
    "@/lib/design-revision-limits": { MAX_REVISIONS: 10 },
    "@/lib/design-revision-locks": {},
    "@/lib/approved-design-options": { approvedDesignOptions },
    "@/lib/garment-price-guard": {},
    // A concurrent workspace feature imports these constants; it is outside
    // the exercised artwork-selection/reactivation paths and stays inert.
    "@/lib/ai-concept-handoff": {},
    "@/lib/branding-choice": {},
    "@/lib/discord-bot": { async unarchiveDiscordThread(threadId: string) { assert.equal(threadId, request.discordThreadId); events.push("unarchive"); return true; } },
    "@/lib/discord-project-summary": { scheduleDiscordThreadSummaryRefresh(threadId: string) { assert.equal(threadId, request.discordThreadId); events.push("aggregate-refresh"); } },
  };
  const evaluated = { exports: {} };
  const code = ts.transpileModule(read("src/lib/design-requests.ts"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  runInNewContext(code, {
    module: evaluated, exports: evaluated.exports,
    require(name: string) {
      assert.ok(Object.hasOwn(dependencies, name), `Unexpected dependency cannot reach live services: ${name}`);
      return dependencies[name];
    },
    fetch() { assert.fail("No live requests are available"); },
  });
  return { api: evaluated.exports as typeof DesignRequests, events, patches };
}

async function main() {
  const { approvedMockupImages } = designHarness().api;
  assert.deepEqual(native(approvedMockupImages({ proofImages: ["draft-1", "draft-2"] })), [], "Draft proof images never imply approval");
  assert.deepEqual(native(approvedMockupImages({})), []);
  assert.deepEqual(native(approvedMockupImages({ approvedDesignUrl: "approved-single", proofImages: ["latest-draft"] })), ["approved-single"]);
  assert.deepEqual(native(approvedMockupImages({ approvedDesignUrls: [], approvedDesignUrl: "approved-single" })), ["approved-single"]);
  const approval = { approvedDesignUrls: ["approved-1", "approved-1", "superseded", "inspiration", "", "approved-2"], approvedDesignUrl: "old-single", proofImages: ["latest-draft"], supersededProofUrls: ["superseded"], inspirationImages: ["inspiration"] };
  const unchanged = structuredClone(approval);
  assert.deepEqual(native(approvedMockupImages(approval)), ["approved-1", "approved-2"], "Approved sets deduplicate and exclude stale/inspiration images");
  assert.deepEqual(approval, unchanged);
  assert.deepEqual(native(approvedMockupImages({ approvedDesignUrl: "superseded", supersededProofUrls: ["superseded"], proofImages: ["draft"] })), []);
  assert.deepEqual(native(approvedMockupImages({ approvedDesignUrls: ["superseded"], approvedDesignUrl: "old-single", supersededProofUrls: ["superseded"] })), [], "Excluding a retired set does not resurrect an old single proof");

  const aiApproval = {
    approvedDesignUrls: ["ai-concept", "ai-concept"], approvedDesignUrl: "ai-concept",
    proofImages: ["ai-concept", "draft"], proofReviewUrls: ["ai-concept", "logo", "reference"],
    inspirationImages: ["ai-concept", "logo", "reference"],
  };
  const unchangedAi = structuredClone(aiApproval);
  assert.deepEqual(native(approvedMockupImages(aiApproval)), ["ai-concept"], "Explicit current AI approval survives its intake-inspiration provenance, without admitting logos or references");
  assert.deepEqual(aiApproval, unchangedAi);
  assert.deepEqual(native(approvedMockupImages({ ...aiApproval, proofReviewUrls: ["draft"] })), [], "Selected inspiration outside the current review set stays excluded");
  assert.deepEqual(native(approvedMockupImages({ ...aiApproval, proofReviewUrls: undefined })), [], "Historical proof membership alone cannot promote inspiration");
  assert.deepEqual(native(approvedMockupImages({ ...aiApproval, approvedDesignUrls: [], approvedDesignUrl: null })), [], "Current inspiration without an explicit selection is not approved");
  assert.deepEqual(native(approvedMockupImages({ ...aiApproval, supersededProofUrls: ["ai-concept"] })), [], "Supersession wins over stale approval and current-review references");
  assert.deepEqual(native(approvedMockupImages({ ...aiApproval, approvedDesignUrls: [], approvedDesignUrl: null, proofReviewUrls: ["replacement"], supersededProofUrls: ["ai-concept"] })), [], "A replacement draft never implies approval or resurrects its superseded AI concept");
  assert.deepEqual(native(approvedMockupImages({ ...aiApproval, proofReviewUrls: ["ai-concept", "draft"] })), ["ai-concept"], "Adding an unapproved product keeps the selected AI appearance without approving the draft");

  const webhook = parse("src/app/api/stripe/webhook/route.ts");
  const staff = parse("src/app/api/admin/team-order/record-payment/route.ts");
  const fixtureRoster = [{ playerName: "Player", playerNumber: "7", size: "L", sizes: { jersey: "L", shorts: "M" }, design: "Blue", notes: "Exact note", quantity: 4 }, { playerName: null, playerNumber: null, size: "M", sizes: { jersey: "M" }, design: "Gold", notes: "Blank extras", quantity: 3 }];
  const design = { approvedDesignUrls: ["approved-blue", "approved-gold"], proofImages: ["draft-only"], proofLabels: { "approved-blue": "Blue", "approved-gold": "Gold" } };
  const savedOrder = { items: ["jersey", "shorts"], sport: "Baseball", jerseyStyle: "Two-button", jerseyMaterial: "Polyester", requiresNames: false, namePlacement: "none" };
  const scope = { approvedDesignOptions, row: savedOrder, order: savedOrder, lockedOrder: savedOrder, design, linkedDesign: design, approvedImages: approvedMockupImages(design), finalRosterEntries: fixtureRoster, roster: fixtureRoster };
  const expectedRoster = fixtureRoster.map((entry) => ({ name: entry.playerName ?? undefined, number: entry.playerNumber ?? undefined, size: entry.size, sizes: entry.sizes, design: entry.design, notes: entry.notes, quantity: entry.quantity }));
  for (const file of [webhook, staff]) {
    const payment = calls(file, "postTeamOrderPaidToDiscord").find((call) => ts.isObjectLiteralExpression(call.arguments[0]) && property(call.arguments[0], "finalRoster"));
    assert.ok(payment, `${file.fileName} sends a final roster at the payment boundary`);
    const payload = payment.arguments[0] as ts.ObjectLiteralExpression;
    const finalArg = property(payload, "finalRoster")!;
    const finalExpression = ts.isIdentifier(finalArg) ? variable(file, finalArg.text) : finalArg;
    assert.ok(calls(file, "approvedMockupImages").length, `${file.fileName} selects explicitly approved artwork`);
    assert.match(variable(file, "approvedImages").getText(), /approvedMockupImages\(/);
    for (const stage of ["deposit", "full"]) {
      const actual = native(evaluate(finalExpression, { ...scope, stage })) as Record<string, unknown>;
      assert.deepEqual(actual.roster, native(expectedRoster), `${file.fileName}: ${stage} retains every size/design/note and exact quantity`);
      assert.deepEqual(actual.designProofs, [{ image: "approved-blue", label: "Blue" }, { image: "approved-gold", label: "Gold" }]);
      assert.equal(actual.requiresNames, false);
      assert.equal(actual.namePlacement, "none");
      assert.equal(actual.jerseyStyle, savedOrder.jerseyStyle);
      assert.equal(actual.jerseyMaterial, savedOrder.jerseyMaterial);
    }
    assert.ok(calls(file, "scheduleDiscordThreadSummaryRefresh").length);
    assert.equal(calls(file, "setThreadStageTag").length, 0, "Payments refresh the aggregate project stage rather than overwriting siblings");
  }

  const invoicePayment = calls(webhook, "postTeamOrderPaidToDiscord").find((call) => ts.isObjectLiteralExpression(call.arguments[0]) && property(call.arguments[0], "finalRoster"))!;
  const invoiceStage = property(invoicePayment.arguments[0] as ts.ObjectLiteralExpression, "stage")!;
  for (const [isDeposit, isFull, expected] of [[true, false, "deposit"], [false, true, "full"], [false, false, "balance"]]) {
    assert.equal(evaluate(invoiceStage, { isDeposit, isFull }), expected);
  }
  const addonPayment = calls(webhook, "postTeamOrderPaidToDiscord").find((call) => ts.isObjectLiteralExpression(call.arguments[0]) && !property(call.arguments[0], "finalRoster"))!;
  assert.equal(evaluate(property(addonPayment.arguments[0] as ts.ObjectLiteralExpression, "stage")!, {}), "full", "A fully paid add-on is labeled full payment, not balance");
  const addon = calls(webhook, "postAddonToDesignerDiscord");
  assert.equal(addon.length, 1);
  const addonPayload = addon[0].arguments[0] as ts.ObjectLiteralExpression;
  assert.equal(property(addonPayload, "notify")?.kind, ts.SyntaxKind.FalseKeyword, "The designer add-on follows the payment alert quietly");
  assert.equal(property(addonPayload, "rows")?.getText(), "result.addon.rows", "All add-on metadata reaches the designer formatter");

  const ship = parse("src/app/api/admin/ship/route.ts");
  assert.equal(calls(ship, "markShipped").length, 1);
  assert.equal(calls(ship, "setThreadStageTag").length, 0, "The admin shipment route cannot independently tag a shared project shipped");
  assert.doesNotMatch(read(ship.fileName), /import[^;]*setThreadStageTag/);
  const archive = parse("src/app/api/admin/archive/route.ts");
  const restores = nodes(archive, ts.isIfStatement).filter((statement) => /!body\.archive/.test(statement.expression.getText()) && /body\.kind/.test(statement.expression.getText()) && calls(statement.thenStatement, "unarchiveDiscordThread").length > 0);
  assert.equal(restores.length, 2);
  for (const restore of restores) {
    const reopen = calls(restore.thenStatement, "unarchiveDiscordThread");
    const refresh = calls(restore.thenStatement, "scheduleDiscordThreadSummaryRefresh");
    assert.equal(reopen.length, 1);
    assert.equal(refresh.length, 1);
    assert.ok(reopen[0].pos < refresh[0].pos, "Restores reopen before requesting aggregate refresh");
    assert.equal(calls(restore.thenStatement, "setThreadStageTag").length, 0);
  }

  const restored = designHarness({ status: "proof_sent", archivedAt: new Date("2026-09-01"), archivedNote: "Unresponsive - no reply", discordThreadId: "111111111111111111" });
  assert.equal(await restored.api.reactivateUnresponsiveDesignRequest("d1"), true);
  assert.deepEqual(restored.events, ["save", "unarchive", "aggregate-refresh"]);
  assert.equal(restored.patches[0].archivedAt, null);
  const deliberateArchive = designHarness({ archivedAt: new Date("2026-09-01"), archivedNote: "Duplicate - staff choice", discordThreadId: "111111111111111111" });
  assert.equal(await deliberateArchive.api.reactivateUnresponsiveDesignRequest("d1"), false);
  assert.deepEqual(deliberateArchive.events, [], "Deliberate staff archives stay closed");
  console.log("PASS: actual approved artwork selection, payment roster/proof/quantity wiring, full-payment labels, one add-on ping, shared shipment stages, and aggregate restore refreshes.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
