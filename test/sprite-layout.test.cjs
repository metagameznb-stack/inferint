"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { settings, DEFAULT } = require("../src/sprite/service.cjs");
test("three avatar layouts and enlargement settings are bounded and older settings migrate", () => {
  for (const position of ["prompt", "window", "background"])
    assert.equal(
      settings({ position, opacity: 1, upscaling: "smooth" }).position,
      position,
    );
  const old = {
    enabled: false,
    activeId: null,
    position: "corner",
    opacity: 0.16,
    size: 192,
  };
  assert.equal(settings(old).windowWidth, DEFAULT.windowWidth);
  for (const patch of [
    { position: "script" },
    { upscaling: "remote" },
    { windowWidth: 99999 },
    { windowHeight: 0 },
    { opacity: 1.01 },
  ])
    assert.throws(() => settings(patch));
});
