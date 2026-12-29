import assert from "node:assert/strict";
import { test } from "node:test";
import { queueOrders, queueReview, reviewPending } from "../src/lib/design-queue-state";

const approved = {
  id: "request", status: "approved", archivedAt: null, approvedAt: new Date("2026-12-20"),
  proofSentAt: new Date("2026-12-18"), followedUpAt: null,
};
const draft = { designRequestId: approved.id, status: "draft", archivedAt: null, funded: false, hasRoster: false };
const clear = new Set<string>();

test("approved artwork prompts staff for an empty roster or missing order, never for a paid or retired order", () => {
  assert.equal(queueReview(approved, undefined, clear), "missing_order");
  assert.equal(queueReview(approved, draft, clear), "empty_roster");
  assert.equal(queueReview({ ...approved, status: "ordered" }, { ...draft, status: "collecting" }, clear), "empty_roster");
  assert.equal(queueReview({ ...approved, archivedAt: new Date() }, draft, clear), null);
  for (const status of ["submitted", "quoted", "paid", "in_production", "shipped", "cancelled"]) {
    assert.equal(queueReview(approved, { ...draft, status }, clear), null);
  }
  for (const change of [{ funded: true }, { hasRoster: true }, { archivedAt: new Date() }]) {
    assert.equal(queueReview(approved, { ...draft, ...change }, clear), null);
  }
});

test("a duplicate draft cannot hide an existing roster or funded order", () => {
  const populated = { ...draft, hasRoster: true };
  const paid = { ...draft, status: "paid" };
  const selected = (rows: typeof draft[]) => queueOrders(rows).get(approved.id);
  assert.equal(selected([draft, populated]), populated);
  assert.equal(selected([draft, populated, paid]), paid);
  assert.equal(selected([paid, draft]), paid);
});

test("followed-up staff marks respect approval, reply and hold state", () => {
  const marked = { ...approved, followedUpAt: new Date("2026-12-19") };
  assert.equal(reviewPending(marked, "empty_roster"), true);
  const proof = { ...marked, status: "proof_sent" };
  const hold = queueReview(proof, undefined, new Set([proof.id]));
  assert.equal(hold, "reply_hold");
  assert.equal(reviewPending(proof, hold), false);
  assert.equal(reviewPending({ ...proof, lastMessage: { from: "client", at: "2026-12-21" } }, hold), true);
  assert.equal(queueReview(proof, undefined, clear), null);
  assert.equal(queueReview(proof, undefined, null), "check_replies");
});

test("quiet proofs need an inbox check after three reminders and four full days", () => {
  const proof = {
    ...approved, status: "proof_sent", approvedAt: null,
    followUpsSent: 3, lastFollowUpAt: new Date("2026-12-28"), followedUpAt: new Date("2026-12-29"),
  };
  const now = new Date("2027-01-01");
  const review = queueReview(proof, undefined, clear, now);
  assert.equal(review, "check_email");
  assert.equal(reviewPending(proof, review), true);
  assert.equal(queueReview(proof, undefined, clear, new Date(+now - 1)), null);
  assert.equal(queueReview(proof, undefined, new Set([proof.id]), now), "reply_hold");
  assert.equal(queueReview(proof, undefined, null, now), "check_replies");
  assert.equal(queueReview(proof, { ...draft, funded: true }, clear, now), null);
  for (const change of [
    { archivedAt: now }, { followUpsSent: 2 }, { followUpSnoozedUntil: new Date("2027-01-02") },
    { lastMessage: { from: "client", at: "2026-12-29" } }, { lastMessage: { from: "designer", at: "2026-12-30" } },
  ]) assert.equal(queueReview({ ...proof, ...change }, undefined, clear, now), null);
});
