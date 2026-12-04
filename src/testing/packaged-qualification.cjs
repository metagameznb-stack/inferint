"use strict";
// Self-test fixtures remain opt-in. Packaged acceptance must name the exact
// archive and marked disposable data home; ordinary production startup never
// enters this path or receives fixture approvals/model responses.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
function authorize(
  app,
  root,
  { env = process.env, argv = process.argv, readFile = null } = {},
) {
  if (!app.isPackaged) return false;
  if (
    !argv.includes("--packaged-increment-self-test") ||
    path.resolve(env.INFERINT_PACKAGE_TEST_DIR || ".") !== path.resolve(root) ||
    !/^([a-f0-9]{64})$/.test(env.INFERINT_QUALIFICATION_ARCHIVE_SHA256 || "")
  )
    throw Error(
      "Packaged fixture needs its exact archive pin and isolated data home",
    );
  const archive = app.getAppPath();
  if (path.basename(archive) !== "app.asar")
    throw Error("Packaged qualification requires an application archive");
  if (!readFile) {
    try {
      readFile = require("original-fs").readFileSync;
    } catch {
      readFile = fs.readFileSync;
    }
  }
  const actual = crypto
    .createHash("sha256")
    .update(readFile(archive))
    .digest("hex");
  if (actual !== env.INFERINT_QUALIFICATION_ARCHIVE_SHA256)
    throw Error("Packaged qualification archive changed");
  return true;
}
module.exports = { authorize };
