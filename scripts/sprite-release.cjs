"use strict";
// Only catalogued, original starter artwork belongs in the release. Optional
// generator weights, private references and generated user avatars stay outside it.
const fs = require("node:fs"),
  path = require("node:path"),
  a = require("./alpha-files.cjs");
const M = require("../src/sprite/manifest.cjs"),
  { header } = require("../src/vision/image.cjs");
function read(root, name, max) {
  const file = a.inside(root, name),
    stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.size > max)
    throw Error("Invalid starter resource: " + name);
  return fs.readFileSync(file);
}
async function starterResources(project = path.resolve(__dirname, "..")) {
  const root = path.join(project, "resources/sprite/starters"),
    catalog = JSON.parse(read(root, "catalog.json", 65536));
  if (
    catalog.schema !== "inferint.starter-avatars/1" ||
    !Array.isArray(catalog.avatars) ||
    !catalog.avatars.length ||
    catalog.avatars.length > 32
  )
    throw Error("Invalid starter catalog");
  const names = new Set([
      "catalog.json",
      "README.md",
      "provenance.json",
      "style.png",
    ]),
    ids = new Set();
  header(read(root, "style.png", M.LIMITS.imageBytes));
  JSON.parse(read(root, "provenance.json", 65536));
  read(root, "README.md", 65536);
  for (const entry of catalog.avatars) {
    if (
      !/^[a-z0-9-]{1,40}$/.test(entry.id) ||
      ids.has(entry.id) ||
      entry.file !== entry.id + "/manifest.json" ||
      !/^[a-f0-9]{64}$/.test(entry.sheetSha256)
    )
      throw Error("Invalid starter catalog entry");
    ids.add(entry.id);
    const input = JSON.parse(read(root, entry.file, M.LIMITS.manifestBytes));
    const sheet = entry.id + "/" + M.leaf(input.image),
      bytes = read(root, sheet, M.LIMITS.imageBytes),
      dimensions = header(bytes);
    M.manifest(input, dimensions);
    if (
      dimensions.mime !== "image/png" ||
      (await a.hash(a.inside(root, sheet))) !== entry.sheetSha256
    )
      throw Error("Starter sheet differs from its catalog pin: " + sheet);
    names.add(entry.file);
    names.add(sheet);
  }
  const actual = a.files(root);
  if (actual.length !== names.size || actual.some((n) => !names.has(n)))
    throw Error("Unexpected files in starter resources");
  const pins = [];
  for (const name of [...names].sort()) {
    const file = a.inside(root, name);
    pins.push({
      bundle: "sprite",
      file: "starters/" + name,
      bytes: fs.statSync(file).size,
      sha256: await a.hash(file),
    });
  }
  return pins;
}
function assertStarterInventory(inventory, pins) {
  const actual = inventory.files?.filter((p) => p.bundle === "sprite");
  if (
    !actual ||
    actual.length !== pins.length ||
    pins.some(
      (p) =>
        !actual.some(
          (q) =>
            q.file === p.file && q.bytes === p.bytes && q.sha256 === p.sha256,
        ),
    )
  )
    throw Error(
      "Release inventory is missing or has changed starter resources; prepare release resources again",
    );
}
async function verifyStarterResources(project, resources) {
  const pins = await starterResources(project),
    names = new Set(pins.map((p) => p.file));
  for (const pin of pins) {
    const file = a.inside(resources, pin.bundle + "/" + pin.file);
    try {
      if (
        fs.statSync(file).size !== pin.bytes ||
        (await a.hash(file)) !== pin.sha256
      )
        throw Error();
    } catch {
      throw Error(
        "Packaged starter resource is missing or changed: " + pin.file,
      );
    }
  }
  const actual = a.files(path.join(resources, "sprite"));
  if (actual.length !== names.size || actual.some((n) => !names.has(n)))
    throw Error("Unexpected files in packaged sprite resources");
  return pins;
}
module.exports = {
  starterResources,
  assertStarterInventory,
  verifyStarterResources,
};
