"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const a = require("../scripts/alpha-files.cjs");
test("alpha inventory rejects corruption, additions, duplicate names and traversal", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-alpha-files-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "hello.txt"), "alpha");
  const m = {
    schema: "inferint.alpha-package/1",
    files: await a.inventory(root),
  };
  assert.equal((await a.verify(root, m)).passed, true);
  fs.writeFileSync(path.join(root, "hello.txt"), "other");
  await assert.rejects(a.verify(root, m), /mismatch/);
  fs.writeFileSync(path.join(root, "hello.txt"), "alpha");
  fs.writeFileSync(path.join(root, "unexpected.txt"), "x");
  await assert.rejects(a.verify(root, m), /Unexpected/);
  fs.unlinkSync(path.join(root, "unexpected.txt"));
  await assert.rejects(
    a.verify(root, { ...m, files: [...m.files, ...m.files] }),
    /duplicate/,
  );
  for (const name of [
    "../secret",
    "a/../../secret",
    "C:/secret",
    "a\\b",
    "a/CON.txt",
    "a./b",
  ])
    assert.throws(() => a.inside(root, name), /Unsafe|escapes/);
});
