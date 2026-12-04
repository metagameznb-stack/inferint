"use strict";
// One identity drives the distribution label, launcher profile and user-facing
// instructions. The app keeps its numeric source version for existing checks.
const fs = require("node:fs"),
  path = require("node:path");
function identity(version) {
  if (
    typeof version !== "string" ||
    version !== version.trim() ||
    !/^\d+\.\d+\.\d+$/.test(version)
  )
    throw Error("Use a numeric source version for alpha packaging");
  const build = version + "-alpha.1";
  return { version, build, profileDirectory: "Inferint-Alpha\\" + build };
}
function writeAlphaMetadata(root, version) {
  const id = identity(version),
    rendered = ["Start-Alpha.cmd", "README_ALPHA.md"].map((name) => {
      const file = path.join(root, name),
        input = fs.readFileSync(file, "utf8");
      if (!input.includes("@@ALPHA_BUILD@@"))
        throw Error("Missing alpha build placeholder: " + name);
      const content = input.replaceAll("@@ALPHA_BUILD@@", id.build);
      if (/@@[A-Z_]+@@/.test(content))
        throw Error("Unresolved alpha template variable: " + name);
      return { file, content };
    });
  for (const { file, content } of rendered) fs.writeFileSync(file, content);
  fs.writeFileSync(
    path.join(root, "alpha-build.json"),
    JSON.stringify({ schema: "inferint.alpha-build/1", ...id }, null, 2) + "\n",
  );
  return id;
}
module.exports = { identity, writeAlphaMetadata };
