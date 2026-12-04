"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
function target(root, packaged) {
  const version = require(path.join(root, "package.json")).version;
  const executable = path.join(
    root,
    ...(packaged
      ? ["dist-" + version, "win-unpacked", "Inferint.exe"]
      : [
          "node_modules",
          "electron",
          "dist",
          process.platform === "win32" ? "electron.exe" : "electron",
        ]),
  );
  const archive = packaged
    ? path.join(path.dirname(executable), "resources", "app.asar")
    : null;
  const hash = () =>
    archive
      ? crypto
          .createHash("sha256")
          .update(fs.readFileSync(archive))
          .digest("hex")
      : null;
  if (!fs.statSync(executable).isFile())
    throw Error("Qualification executable is missing");
  const archiveSha256 = hash();
  return {
    executable,
    prefix: packaged ? ["--packaged-increment-self-test"] : [root],
    env: packaged
      ? { INFERINT_QUALIFICATION_ARCHIVE_SHA256: archiveSha256 }
      : {},
    proof: { sourceApp: !packaged, packaged, archiveSha256 },
    verify() {
      if (hash() !== archiveSha256)
        throw Error("Archive changed during qualification");
    },
  };
}
module.exports = { target };
