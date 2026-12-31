import assert from "node:assert/strict";
import { test } from "node:test";
import { queueFilters } from "../src/components/design-queue-filters";

const ordered = { archivedAt: null, status: "ordered", needsAction: false, review: null, followedUpAt: null };

test("orders default to Active until completion is verified, with All and stage filters intact", () => {
  for (const queueGroup of [undefined, "active", "completed"] as const) {
    const views = queueFilters({ ...ordered, queueGroup }, "normal");
    assert.equal(views.has("ordered"), true);
    assert.equal(views.has("all"), true);
    assert.equal(views.has("active"), queueGroup !== "completed");
    assert.equal(views.has("completed"), queueGroup === "completed");
    assert.equal(views.has("archived"), false);
  }
});

test("inactive leads remain accessible in Needs action, Approved and email review when applicable", () => {
  const lead = { ...ordered, status: "approved", needsAction: true, queueGroup: "review" } as const;
  const roster = queueFilters({ ...lead, review: "empty_roster" }, "normal");
  assert.deepEqual(roster, new Set(["all", "review", "action", "ready"]));
  const proof = queueFilters({ ...lead, status: "proof_sent", review: "check_email" }, "normal");
  assert.deepEqual(proof, new Set(["all", "review", "action", "email"]));
});

test("archived requests remain exclusive to Archived even with old task flags", () => {
  const item = { ...ordered, needsAction: true, archivedAt: "2026-12-31" };
  for (const queueGroup of ["active", "review", "completed"] as const) {
    assert.deepEqual(queueFilters({ ...item, queueGroup, review: "check_email" }, "overdue"), new Set(["archived"]));
  }
});

test("design and deadline filters stay available alongside the activity groups", () => {
  assert.deepEqual(queueFilters({ ...ordered, status: "in_design" }, "soon"), new Set(["active", "all", "design", "soon"]));
  assert.deepEqual(queueFilters({ ...ordered, status: "proof_sent" }, "overdue"), new Set(["active", "all", "waiting", "overdue"]));
});
