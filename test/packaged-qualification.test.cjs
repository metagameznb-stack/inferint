"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const { authorize } = require("../src/testing/packaged-qualification.cjs");
const body = Buffer.from("owned candidate bytes"),
  pin = crypto.createHash("sha256").update(body).digest("hex"),
  path = require("node:path"),
  root = path.resolve(".cache/owned-fixture");
const app = {
  isPackaged: true,
  getAppPath: () => path.resolve("dist-test/resources/app.asar"),
};
const options = {
  env: {
    INFERINT_PACKAGE_TEST_DIR: root,
    INFERINT_QUALIFICATION_ARCHIVE_SHA256: pin,
  },
  argv: ["--packaged-increment-self-test"],
  readFile: () => body,
};
test("packaged fixture admission requires explicit mode, exact data home and actual archive bytes", () => {
  assert.equal(authorize(app, root, options), true);
  assert.throws(
    () => authorize(app, root, { ...options, argv: [] }),
    /exact archive pin/,
  );
  assert.throws(
    () => authorize(app, path.resolve("desktop-data"), options),
    /isolated data/,
  );
  assert.throws(
    () =>
      authorize(app, root, {
        ...options,
        readFile: () => Buffer.from("changed"),
      }),
    /archive changed/,
  );
  assert.throws(
    () =>
      authorize(
        { ...app, getAppPath: () => path.resolve("src") },
        root,
        options,
      ),
    /application archive/,
  );
  assert.equal(authorize({ ...app, isPackaged: false }, root, options), false);
});
