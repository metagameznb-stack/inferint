"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  path = require("node:path");
const { configuration } = require("../src/alpha-mode.cjs");
test("alpha requires a separate explicit absolute profile and suppresses production shortcut registration", () => {
  for (const env of [{}, { INFERINT_DATA_DIR: "relative" }])
    assert.throws(
      () => configuration(["--inferint-alpha"], env),
      /own data folder/,
    );
  assert.deepEqual(
    configuration(["--inferint-alpha"], {
      INFERINT_DATA_DIR: path.resolve("alpha-test"),
    }),
    { enabled: true, registerNotificationShortcut: false },
  );
  assert.deepEqual(configuration([], {}), {
    enabled: false,
    registerNotificationShortcut: true,
  });
});
