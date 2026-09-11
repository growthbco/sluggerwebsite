import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID } from "node:crypto";
import { ISSUE_ACKNOWLEDGMENTS, ISSUE_POLICY_VERSION, LEGACY_ISSUE_ACKNOWLEDGMENTS, LEGACY_ISSUE_POLICY_VERSION } from "../src/lib/order-issue-policy";
import { issueReviewFlags, issueSubmissionSchema } from "../src/lib/order-issue-validation";
import { decryptIssuePhoto, encryptIssuePhoto, storeIssuePhotos } from "../src/lib/order-issue-photos";
import { postOrderIssueToDiscord } from "../src/lib/order-issue-discord";
import { POST } from "../src/app/api/order-issues/route";
import { notifyOrderIssue } from "../src/lib/order-issues";

function validSubmission() {
  return {
    submissionId: randomUUID(), contactName: "Sample Coach", email: " coach@example.com ",
    phone: "", teamName: "Sample team", orderReference: "to-example", receivedDate: "2020-01-15",
    firstReportedDate: "", priorContactDetails: "", category: "manufacturing",
    description: "The seam was open when the jersey came out of the package.",
    affectedItems: [{ piece: "Jersey", quantity: 2, expected: "Closed seam", received: "Open seam", playerName: "", playerNumber: "", size: "Youth Medium" }],
    proofComparison: "matches", condition: "new", photoUnavailableReason: "", requestedResolution: "Please review a repair or replacement.",
    signature: "Sample Coach", acknowledgments: { accuracy: true, proofPolicy: true, reportingWindow: true, reviewProcess: true },
    policyVersion: LEGACY_ISSUE_POLICY_VERSION,
  };
}

function validShortSubmission() {
  return {
    submissionId: randomUUID(), contactName: "Sample Coach", email: "coach@example.com", orderReference: "TO-EXAMPLE",
    category: "proof_mismatch", description: "The sleeve artwork differs from the change discussed by text.",
    affectedItems: [{ piece: "Jersey", quantity: 2 }], proofComparison: "differs",
    acceptedChangeDetails: "We discussed moving the sleeve artwork to the wearer's left side by text.",
    photoUnavailableReason: "I cannot take photos because the affected pieces are currently with the coach.",
    signature: "Sample Coach", acknowledgments: { accuracy: true, reviewProcess: true }, policyVersion: ISSUE_POLICY_VERSION,
  };
}

/** This is the old normalized property order, independent of the current
 * schema. Changing it would break an already-saved long-form retry hash. */
function legacySerializedFixture(submission: Omit<ReturnType<typeof validSubmission>, "submissionId"> & { submissionId: string }) {
  return JSON.stringify({
    submissionId: submission.submissionId, contactName: "Sample Coach", email: "coach@example.com",
    orderReference: "TO-EXAMPLE", teamName: "Sample team", receivedDate: "2020-01-15", deliveryNotReceived: false,
    category: "manufacturing", description: submission.description,
    affectedItems: [{ piece: "Jersey", size: "Youth Medium", quantity: 2, expected: "Closed seam", received: "Open seam" }],
    proofComparison: "matches", condition: "new", photoUnavailableReason: submission.photoUnavailableReason || undefined,
    requestedResolution: "Please review a repair or replacement.", signature: "Sample Coach",
    acknowledgments: { accuracy: true, proofPolicy: true, reportingWindow: true, reviewProcess: true }, policyVersion: LEGACY_ISSUE_POLICY_VERSION,
  });
}

async function checkSavedSubmissionPipeline() {
  process.env.DATABASE_URL = "postgresql://test:test@order-issue-test.invalid/test";
  const saved = new Map<string, Record<string, string | null>>();
  let insertCount = 0;
  let notificationCount = 0;
  let discordStatus = 503;
  let loseNextInsertResponse = false;
  const privateProof = "https://assets.example/approved-private-proof.png";
  const teamId = randomUUID();
  const designId = randomUUID();
  const source = "192.0.2.10";

  function result(columns: string[], records: Array<Record<string, string | null>>) {
    return new Response(JSON.stringify({
      command: "SELECT", rowCount: records.length,
      fields: columns.map((name) => ({ name, dataTypeID: 25 })),
      rows: records.map((row) => columns.map((column) => row[column] ?? null)),
    }), { status: 200 });
  }

  // Exercise Drizzle and Neon's real serialization/mapping using only an
  // in-memory HTTP response fixture. Unexpected URLs or SQL fail closed.
  globalThis.fetch = async (input, options) => {
    const url = new URL(String(input));
    if (url.hostname === "discord.com") {
      assert.equal(url.pathname, "/api/v10/channels/1546879267441213531/messages");
      notificationCount++;
      return new Response("{}", { status: discordStatus });
    }
    assert.ok(url.hostname.endsWith(".invalid"), "Only the synthetic database host may be requested");
    assert.equal(url.pathname, "/sql");
    const { query, params } = JSON.parse(String(options?.body)) as { query: string; params: Array<string | null> };
    if (query.startsWith('insert into "order_issue_reports"')) {
      const insertion = query.match(/insert into "order_issue_reports" \((.+?)\) values \((.+?)\) on conflict/);
      assert.ok(insertion, "Expected a guarded issue insert");
      const columns = insertion[1].split(",").map((column) => column.trim().replaceAll('"', ""));
      const values = insertion[2].split(",").map((value) => value.trim());
      const row: Record<string, string | null> = { id: randomUUID(), status: "new", submitted_at: new Date().toISOString(), photos: "[]" };
      columns.forEach((column, index) => {
        if (values[index] !== "default") row[column] = params[Number(values[index].slice(1)) - 1];
      });
      if (saved.has(row.submission_id!)) return result(["id"], []);
      insertCount++;
      saved.set(row.submission_id!, row);
      if (loseNextInsertResponse) {
        loseNextInsertResponse = false;
        throw new Error("Simulated lost response after durable insert");
      }
      return result(["id"], [row]);
    }
    if (query.startsWith('update "order_issue_reports" set "discord_notified_at"')) {
      const row = [...saved.values()].find((record) => record.id === params[1]);
      assert.ok(row);
      row.discord_notified_at = params[0];
      return result([], []);
    }
    if (query.startsWith("select count(*)")) return result(["count"], [{ count: String(saved.size) }]);
    const selected = query.match(/^select (.+) from "([^"]+)"/);
    assert.ok(selected, "Expected a known read query");
    const columns = selected[1].split(",").map((part) => [...part.matchAll(/"([^"]+)"/g)].at(-1)?.[1] ?? part.trim());
    const table = selected[2];
    if (table === "order_issue_reports") {
      const row = query.includes('"submission_id" =') ? saved.get(params[0]!) : [...saved.values()].find((record) => record.id === params[0]);
      return result(columns, row ? [row] : []);
    }
    if (table === "team_orders") return result(columns, [{ id: teamId, reference: "TO-EXAMPLE", contact_email: "coach@example.com", design_request_id: designId, delivered_at: "2020-01-15T15:00:00.000Z", spec_snapshot: JSON.stringify({ privateOrderData: "internal approved specification" }) }]);
    if (table === "team_order_roster") return result(columns, [{ player_name: "Private Player", player_number: "10", sizes: JSON.stringify({ jersey: "YM" }), quantity: "1" }]);
    if (table === "design_requests") return result(columns, [{ id: designId, approved_design_urls: JSON.stringify([privateProof]), proof_labels: JSON.stringify({ [privateProof]: "Private approved proof" }), approved_at: "2020-01-01T15:00:00.000Z" }]);
    throw new Error(`Unexpected test SQL table: ${table}`);
  };

  async function submit(details: unknown) {
    const form = new FormData();
    form.append("details", JSON.stringify(details));
    const response = await POST(new Request("https://sluggerathletics.com/api/order-issues", { method: "POST", headers: { "x-vercel-forwarded-for": source }, body: form }));
    return { response, body: await response.json() };
  }

  const submission = { ...validSubmission(), photoUnavailableReason: "I cannot take photos because the affected pieces are currently with the coach." };
  const first = await submit(submission);
  assert.equal(first.response.status, 201);
  assert.equal(first.body.ok, true);
  assert.match(first.body.reference, /^OI-[A-F0-9]{12}$/);
  assert.equal(first.body.notificationPending, true);
  assert.equal(insertCount, 1);
  assert.equal(notificationCount, 1);
  const row = saved.get(submission.submissionId)!;
  assert.deepEqual(JSON.parse(row.acknowledgment_copy!), LEGACY_ISSUE_ACKNOWLEDGMENTS);
  assert.equal(row.policy_version, LEGACY_ISSUE_POLICY_VERSION);
  assert.equal(row.submission_hash, createHash("sha256").update(legacySerializedFixture(submission)).digest("hex"));
  assert.equal(JSON.parse(row.submission!).acknowledgments.accuracy, true);
  assert.ok(row.order_snapshot?.includes(privateProof));
  assert.ok(row.order_snapshot?.includes("Private Player"));
  assert.deepEqual(Object.keys(first.body).sort(), ["notificationPending", "ok", "reference"]);
  assert.ok(!JSON.stringify(first.body).includes(privateProof));
  assert.ok(!JSON.stringify(first.body).includes("coach@example.com"));
  assert.ok(!JSON.stringify(first.body).includes("Private Player"));

  const retry = await submit(submission);
  assert.equal(retry.response.status, 201);
  assert.equal(retry.body.reference, first.body.reference);
  assert.equal(insertCount, 1);
  assert.equal(notificationCount, 1);
  const changed = await submit({ ...submission, description: "A different problem under an already used submission identifier." });
  assert.equal(changed.response.status, 409);
  assert.equal(insertCount, 1);

  loseNextInsertResponse = true;
  const lostResponse = await submit({ ...submission, submissionId: randomUUID() });
  assert.equal(lostResponse.response.status, 201);
  assert.equal(lostResponse.body.ok, true);
  assert.equal(lostResponse.body.notificationPending, true);
  assert.equal(insertCount, 2);

  discordStatus = 200;
  assert.equal(await notifyOrderIssue(row.id!), true);
  assert.ok(row.discord_notified_at);
  const notificationsAfterRecovery = notificationCount;
  assert.equal(await notifyOrderIssue(row.id!), true);
  assert.equal(notificationCount, notificationsAfterRecovery);
  const complete = await submit({ ...submission, submissionId: randomUUID() });
  assert.equal(complete.response.status, 201);
  assert.equal(complete.body.notificationPending, false);
  assert.equal(insertCount, 3);

  const concise = validShortSubmission();
  const conciseReceipt = await submit(concise);
  assert.equal(conciseReceipt.response.status, 201);
  const conciseRow = saved.get(concise.submissionId)!;
  const conciseSnapshot = JSON.parse(conciseRow.submission!);
  assert.deepEqual(JSON.parse(conciseRow.acknowledgment_copy!), ISSUE_ACKNOWLEDGMENTS);
  assert.equal(conciseRow.policy_version, ISSUE_POLICY_VERSION);
  assert.deepEqual(Object.keys(conciseSnapshot.acknowledgments), ["accuracy", "reviewProcess"]);
  for (const optional of ["receivedDate", "condition", "requestedResolution"]) assert.equal(optional in conciseSnapshot, false);
  for (const optional of ["expected", "received"]) assert.equal(optional in conciseSnapshot.affectedItems[0], false);
  assert.ok(JSON.parse(conciseRow.review_flags!).some((flag: string) => flag.includes("original SMS or email")));
  assert.ok(JSON.parse(conciseRow.review_flags!).some((flag: string) => flag.includes("outside")), "Private recorded delivery still guides staff when the short form date is absent");
  assert.deepEqual(Object.keys(conciseReceipt.body).sort(), ["notificationPending", "ok", "reference"]);
  const conciseRetry = await submit(concise);
  assert.equal(conciseRetry.body.reference, conciseReceipt.body.reference);
  assert.equal(insertCount, 4);
}

async function checkAdminAuthGates() {
  // Supply Next's request context locally so the actual cookie/role gate runs;
  // database or photo requests remain forbidden during these checks.
  globalThis.fetch = async () => { throw new Error("Auth gate allowed an unexpected external request"); };
  Object.defineProperty(globalThis, "AsyncLocalStorage", { value: AsyncLocalStorage, configurable: true });
  const { NextRequest } = await import("next/server");
  const { createRequestStoreForAPI } = await import("next/dist/server/async-storage/request-store");
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = await import("next/dist/server/app-render/work-unit-async-storage.external");
  const { makeSessionValue, ADMIN_COOKIE } = await import("../src/lib/admin-auth");
  const { PATCH } = await import("../src/app/api/admin/order-issues/[id]/route");
  const { POST: notify } = await import("../src/app/api/admin/order-issues/[id]/notify/route");
  const { GET: photo } = await import("../src/app/api/admin/order-issues/[id]/photos/[photoId]/route");
  const handlers = [PATCH, notify, photo];
  for (const role of [null, "designer", "follow_up", "staff"] as const) {
    for (const handler of handlers) {
      const request = new NextRequest("https://sluggerathletics.com/api/admin/order-issues/invalid", { headers: role ? { cookie: `${ADMIN_COOKIE}=${makeSessionValue(role, "Test staff")}` } : {} });
      const store = createRequestStoreForAPI(request, new URL(request.url), { tags: [], expirationsByCacheKind: new Map() }, undefined, undefined);
      const work = { route: "/api/admin/order-issues/invalid", page: "/api/admin/order-issues/[id]/route", isStaticGeneration: false } as import("next/dist/server/app-render/work-async-storage.external").WorkStore;
      const response = await workAsyncStorage.run(work, () => workUnitAsyncStorage.run(store, () => handler(request, { params: Promise.resolve({ id: "invalid", photoId: "invalid" }) })));
      assert.equal(response.status, role === null ? 401 : role === "staff" ? 404 : 403);
    }
  }
}

async function run() {
  // No live services or credentials are used by these checks.
  globalThis.fetch = async () => { throw new Error("Unexpected external request during order-issue tests"); };
  process.env.ORDER_ISSUE_PHOTO_KEY = "test-only-stable-photo-key";
  process.env.ADMIN_PASSWORD = "test-only-admin-password";

  const parsed = issueSubmissionSchema.parse(validSubmission());
  assert.equal(parsed.email, "coach@example.com");
  assert.equal(parsed.orderReference, "TO-EXAMPLE");
  assert.equal(parsed.phone, undefined);
  assert.equal(parsed.firstReportedDate, undefined);
  assert.equal(parsed.photoUnavailableReason, undefined);
  assert.equal(parsed.affectedItems[0].playerName, undefined);
  assert.equal(JSON.stringify(parsed), legacySerializedFixture({ ...validSubmission(), submissionId: parsed.submissionId }));
  assert.equal(issueSubmissionSchema.safeParse({ ...validSubmission(), receivedDate: "2025-02-30" }).success, false);
  assert.equal(issueSubmissionSchema.safeParse({ ...validSubmission(), receivedDate: "2999-01-01" }).success, false);
  assert.equal(issueSubmissionSchema.safeParse({ ...validSubmission(), receivedDate: "" }).success, false);
  assert.equal(issueSubmissionSchema.safeParse({ ...validSubmission(), deliveryNotReceived: true }).success, false);
  assert.equal(issueSubmissionSchema.safeParse({ ...validSubmission(), firstReportedDate: "2020-01-16" }).success, false);
  assert.equal(issueSubmissionSchema.safeParse({ ...validSubmission(), acknowledgments: { ...parsed.acknowledgments, proofPolicy: false } }).success, false);
  assert.equal(issueSubmissionSchema.safeParse({ ...validSubmission(), affectedItems: [{ ...parsed.affectedItems[0], quantity: 0 }] }).success, false);
  assert.equal(issueSubmissionSchema.safeParse({ ...validSubmission(), policyVersion: "outdated" }).success, false);
  const concise = issueSubmissionSchema.parse(validShortSubmission());
  assert.equal(concise.receivedDate, undefined);
  assert.equal(concise.condition, undefined);
  assert.equal(concise.requestedResolution, undefined);
  assert.equal(concise.affectedItems[0].expected, undefined);
  assert.equal(concise.affectedItems[0].received, undefined);
  assert.deepEqual(concise.acknowledgments, { accuracy: true, reviewProcess: true });
  const optionalBlanks = issueSubmissionSchema.parse({ ...validShortSubmission(), receivedDate: "", condition: "", requestedResolution: "", acceptedChangeDetails: "" });
  assert.ok(optionalBlanks.policyVersion === ISSUE_POLICY_VERSION);
  assert.equal(optionalBlanks.receivedDate, undefined);
  assert.equal(optionalBlanks.condition, undefined);
  assert.equal(optionalBlanks.requestedResolution, undefined);
  assert.equal(optionalBlanks.acceptedChangeDetails, undefined);
  assert.equal(issueSubmissionSchema.safeParse({ ...validShortSubmission(), acceptedChangeDetails: "x".repeat(2001) }).success, false);
  assert.equal(issueSubmissionSchema.safeParse({ ...validShortSubmission(), acknowledgments: { accuracy: true, reviewProcess: false } }).success, false);
  assert.equal(issueSubmissionSchema.safeParse({ ...validSubmission(), acknowledgments: { accuracy: true, reviewProcess: true } }).success, false);
  assert.equal(issueSubmissionSchema.safeParse({ ...validSubmission(), condition: undefined }).success, false);
  assert.equal(issueSubmissionSchema.safeParse({ ...validSubmission(), requestedResolution: undefined }).success, false);
  assert.equal(issueSubmissionSchema.safeParse({ ...validSubmission(), affectedItems: [{ piece: "Jersey", quantity: 2 }] }).success, false);
  const shortFlags = issueReviewFlags(concise, null, new Date("2026-09-08T18:00:00Z"));
  assert.ok(shortFlags.some((flag) => flag.includes("original SMS or email")));
  assert.ok(shortFlags.some((flag) => flag.includes("cannot yet be assessed")));
  assert.ok(!shortFlags.some((flag) => flag.includes("outside") || flag.includes("Item condition:")));

  // An approved proof does not reject an actual manufacturing defect.
  assert.ok(issueReviewFlags(parsed, "2020-01-15T15:00:00Z", new Date("2020-01-16T15:00:00Z"))
    .some((flag) => flag.includes("manufacturing defects")));
  const shipping = issueSubmissionSchema.parse({ ...validSubmission(), category: "shipping", receivedDate: "", deliveryNotReceived: true });
  const shippingFlags = issueReviewFlags(shipping, null, new Date("2026-09-08T18:00:00Z"));
  assert.ok(shippingFlags.some((flag) => flag.includes("cannot yet be assessed")));
  assert.ok(!shippingFlags.some((flag) => flag.includes("outside") || flag.includes("after the reporting window")));

  // Crossing the DST change must not shorten the calendar-day review window.
  const march = issueSubmissionSchema.parse({ ...validSubmission(), receivedDate: "2025-03-08" });
  const onDaySeven = issueReviewFlags(march, "2025-03-08T15:00:00Z", new Date("2025-03-16T03:59:00Z"));
  assert.ok(!onDaySeven.some((flag) => flag.includes("outside")));
  const onDayEight = issueReviewFlags(march, "2025-03-08T15:00:00Z", new Date("2025-03-16T04:01:00Z"));
  assert.ok(onDayEight.some((flag) => flag.includes("outside")));
  const prior = issueSubmissionSchema.parse({ ...validSubmission(), firstReportedDate: "2020-01-16", priorContactDetails: "Texted the shop with photos on January 16." });
  assert.ok(issueReviewFlags(prior, null, new Date("2020-02-01T15:00:00Z")).some((flag) => flag.includes("earlier text or email")));

  const original = Buffer.from("private order-issue photo bytes");
  const encrypted = encryptIssuePhoto(original);
  assert.deepEqual(decryptIssuePhoto(encrypted), original);
  assert.notDeepEqual(encryptIssuePhoto(original), encrypted);
  assert.equal(encrypted.includes(original), false);
  const damaged = Buffer.from(encrypted);
  damaged[20] ^= 1;
  assert.throws(() => decryptIssuePhoto(damaged));
  process.env.ORDER_ISSUE_PHOTO_KEY = "different-test-only-key";
  assert.throws(() => decryptIssuePhoto(encrypted));
  delete process.env.ORDER_ISSUE_PHOTO_KEY;
  assert.throws(() => encryptIssuePhoto(original), /not configured/);
  process.env.ORDER_ISSUE_PHOTO_KEY = "test-only-stable-photo-key";
  await assert.rejects(storeIssuePhotos([new File(["not an image"], "forged.jpg", { type: "image/jpeg" })], randomUUID()));
  await assert.rejects(storeIssuePhotos([new File(["<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"10\" height=\"10\"/>"], "forged.png", { type: "image/png" })], randomUUID()));

  // Invalid public requests fail before any database or upload call.
  process.env.DATABASE_URL = "test-only-no-database";
  const endpoint = "https://sluggerathletics.com/api/order-issues";
  assert.equal((await POST(new Request(endpoint, { method: "POST" }))).status, 400);
  assert.equal((await POST(new Request(endpoint, { method: "POST", headers: { origin: "https://unrelated.example" } }))).status, 403);
  assert.equal((await POST(new Request(endpoint, { method: "POST", headers: { "content-type": "multipart/form-data; boundary=test", "content-length": "3500001" } }))).status, 413);
  assert.equal((await POST(new Request(endpoint, { method: "POST", headers: { "content-type": "multipart/form-data; boundary=test" }, body: Buffer.alloc(3_500_001) }))).status, 413);
  assert.equal((await POST(new Request(endpoint, { method: "POST", headers: { "content-type": "multipart/form-data; boundary=test" }, body: "broken multipart" }))).status, 400);
  const invalidJson = new FormData();
  invalidJson.append("details", "{");
  assert.equal((await POST(new Request(endpoint, { method: "POST", body: invalidJson }))).status, 400);
  const invalidSubmission = new FormData();
  invalidSubmission.append("details", "{}");
  assert.equal((await POST(new Request(endpoint, { method: "POST", body: invalidSubmission }))).status, 400);
  const fakeUpload = new FormData();
  fakeUpload.append("details", JSON.stringify(validSubmission()));
  fakeUpload.append("photos", "not a file");
  assert.equal((await POST(new Request(endpoint, { method: "POST", body: fakeUpload }))).status, 400);
  delete process.env.DATABASE_URL;
  assert.equal((await POST(new Request(endpoint, { method: "POST" }))).status, 503);

  // Capture the notification payload locally; this sends no Discord message.
  process.env.DISCORD_BOT_TOKEN = "test-only-token";
  process.env.DISCORD_ORDER_ISSUES_CHANNEL_ID = "1546879267441213531";
  let captured: Record<string, unknown> | undefined;
  globalThis.fetch = async (_url, options) => {
    captured = JSON.parse(String(options?.body));
    return new Response("{}", { status: 200 });
  };
  assert.equal(await postOrderIssueToDiscord({ reference: "OI-TEST", orderReference: "TO-TEST", teamName: "<@everyone> **Team**", categoryLabel: "Manufacturing", affectedItems: [{ piece: "Jersey", quantity: 2 }, { piece: "Jersey", quantity: 1 }, { piece: "Pants", quantity: 1 }], coverageFlags: [], photoCount: 2, adminUrl: "https://sluggerathletics.com/admin/order-issues/test" }), true);
  assert.ok(captured);
  assert.equal(captured.nonce, "OI-TEST");
  assert.equal(captured.enforce_nonce, true);
  assert.deepEqual(captured.allowed_mentions, { parse: [], users: [], roles: [], replied_user: false });
  assert.equal(JSON.stringify(captured).includes("<@everyone>"), false);
  const embeds = captured.embeds as Array<{ fields: Array<{ name: string; value: string }> }>;
  assert.equal(embeds[0].fields.find((field) => field.name === "Jersey")?.value, "3 affected pieces");
  assert.equal(embeds[0].fields.find((field) => field.name === "Pants")?.value, "1 affected piece");
  await checkSavedSubmissionPipeline();
  await checkAdminAuthGates();
  console.log("Order-issue checks passed: validation, timing, encryption, bounded uploads, grouped Discord payload, durable receipts, idempotent retry/conflict handling, saved acknowledgment evidence, public data minimization, and anonymous/designer/staff auth gates. All database and Discord HTTP calls were mocked; no live services were called.");
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
