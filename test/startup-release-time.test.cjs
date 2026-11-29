"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const { windowsTimestamp } = require("../scripts/qualify-startup-release.cjs");
test("actual Windows CIM process creation time is after the observed reboot", () => {
  const started = windowsTimestamp("/Date(1795954582319)/");
  const reboot = windowsTimestamp("2026-11-28T21:07:07.5000000Z");
  assert.equal(started, 1795954582319);
  assert.ok(started > reboot);
  assert.ok(windowsTimestamp("/Date(0)/") < reboot);
});
test("Windows JSON and explicit ISO timestamps compare in the same UTC clock", () => {
  for (const value of [
    "/Date(1795954582319)/",
    "/Date(1795954582319-0400)/",
    "2026-11-29T12:16:22.319Z",
    "2026-11-29T08:16:22.319-04:00",
  ])
    assert.equal(windowsTimestamp(value), 1795954582319);
});
test("unreadable Windows timestamps fail explicitly instead of producing a false boot comparison", () => {
  for (const value of [
    null,
    undefined,
    0,
    "",
    "yesterday",
    "/Date(NaN)/",
    "/Date(99999999999999999)/",
    "2026-99-99T12:00:00Z",
  ])
    assert.throws(() => windowsTimestamp(value), /timestamp/);
});
