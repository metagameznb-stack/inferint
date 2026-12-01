"use strict";
// Distribution inventory: only ordinary files below an explicit root are admitted.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
async function hash(file) {
  const h = crypto.createHash("sha256");
  for await (const b of fs.createReadStream(file)) h.update(b);
  return h.digest("hex");
}
function inside(root, relative) {
  if (
    typeof relative !== "string" ||
    !relative ||
    relative.includes("\\") ||
    relative.includes(":") ||
    relative
      .split("/")
      .some(
        (p) =>
          !p ||
          p === "." ||
          p === ".." ||
          /[. ]$/.test(p) ||
          /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p),
      )
  )
    throw Error("Unsafe package path");
  const base = path.resolve(root),
    file = path.resolve(base, ...relative.split("/"));
  if (!file.startsWith(base + path.sep))
    throw Error("Package path escapes root");
  let current = base;
  if (fs.lstatSync(current).isSymbolicLink())
    throw Error("Linked package root");
  for (const part of relative.split("/")) {
    current = path.join(current, part);
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink())
      throw Error("Linked package path");
  }
  return file;
}
function files(root) {
  const out = [];
  function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isSymbolicLink()) throw Error("Linked payload");
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.isFile())
        out.push(path.relative(root, f).split(path.sep).join("/"));
      else throw Error("Unsupported payload entry");
    }
  }
  walk(root);
  return out.sort();
}
async function inventory(root) {
  const rows = [];
  for (const name of files(root)) {
    if (
      ["package-manifest.json", "package-manifest.json.sha256"].includes(name)
    )
      continue;
    const f = inside(root, name);
    rows.push({
      path: name,
      bytes: fs.statSync(f).size,
      sha256: await hash(f),
    });
  }
  return rows;
}
async function verify(root, manifest) {
  if (
    manifest.schema !== "inferint.alpha-package/1" ||
    !Array.isArray(manifest.files)
  )
    throw Error("Invalid package inventory");
  const seen = new Set();
  for (const row of manifest.files) {
    const f = inside(root, row.path),
      key = row.path.toLowerCase();
    if (
      seen.has(key) ||
      !Number.isSafeInteger(row.bytes) ||
      row.bytes < 0 ||
      !/^[a-f0-9]{64}$/.test(row.sha256)
    )
      throw Error("Invalid or duplicate package entry");
    seen.add(key);
    if (
      !fs.statSync(f).isFile() ||
      fs.statSync(f).size !== row.bytes ||
      (await hash(f)) !== row.sha256
    )
      throw Error("Payload mismatch: " + row.path);
  }
  const actual = files(root).filter(
    (n) =>
      !["package-manifest.json", "package-manifest.json.sha256"].includes(n),
  );
  if (
    actual.length !== manifest.files.length ||
    actual.some((n) => !seen.has(n.toLowerCase()))
  )
    throw Error("Unexpected package contents");
  return {
    passed: true,
    files: seen.size,
    bytes: manifest.files.reduce((n, f) => n + f.bytes, 0),
  };
}
module.exports = { hash, inside, files, inventory, verify };
