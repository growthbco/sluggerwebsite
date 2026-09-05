import { test } from "node:test";
import assert from "node:assert/strict";
import { inquiryMessage, isKickballCampaign, KICKBALL_DESIGN_URL, LEAD_INQUIRIES, withKickballContext } from "../src/lib/lead-inquiries";

test("league and sample inquiries preserve structured details and fixed source attribution", () => {
  for (const kind of ["league", "sample"] as const) {
    const values = Object.fromEntries(LEAD_INQUIRIES[kind].fields.map(field => [field.name, `Value for ${field.name}`]));
    const message = inquiryMessage(kind, values, "Extra notes");
    assert.ok(message.includes(`Source: ${LEAD_INQUIRIES[kind].source}`));
    for (const field of LEAD_INQUIRIES[kind].fields) assert.ok(message.includes(`${field.label}: Value for ${field.name}`));
    assert.ok(message.includes("Extra notes"));
    assert.ok(message.includes("require confirmation"));
    assert.ok(inquiryMessage(kind, {}, "").includes("Not specified"));
  }
});

test("kickball campaign defaults are allowlisted and retain the source when the brief changes", () => {
  const url = new URL(KICKBALL_DESIGN_URL, "https://test.invalid");
  assert.equal(isKickballCampaign(url.searchParams.get("campaign")), true);
  assert.equal(url.searchParams.get("sport"), "Kickball");
  for (const value of [undefined, ["kickball"], "constructor", "__proto__", "christmas"]) assert.equal(isKickballCampaign(value), false);
  assert.match(withKickballContext(true, "Purple with silver"), /Source: \/custom-kickball-jerseys/);
  assert.match(withKickballContext(true, "Purple with silver"), /Purple with silver/);
  assert.equal(withKickballContext(false, "Ordinary brief"), "Ordinary brief");
});
