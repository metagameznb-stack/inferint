"use strict";
// Move saved images and presentation only. Generator binaries, jobs and machine
// release/reload grants must be configured and authorized on the destination.
const fs = require("node:fs"),
  path = require("node:path");
const IO = require("../deployment/io.cjs"),
  M = require("../sprite/manifest.cjs");
const { settings } = require("../sprite/service.cjs"),
  { header } = require("../vision/image.cjs");
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const limits = {
  "sheet.png": M.LIMITS.imageBytes,
  "manifest.json": M.LIMITS.manifestBytes,
  "reference.png": M.LIMITS.imageBytes,
  "reference.json": 8192,
};
function validate(m) {
  if (
    m?.schema !== "inferint.avatars/1" ||
    !Array.isArray(m.entries) ||
    m.entries.length > M.LIMITS.avatars
  )
    throw Error("Invalid portable avatar library");
  if (m.settings) settings(m.settings);
  const ids = new Set();
  for (const e of m.entries) {
    if (!UUID.test(e.id) || ids.has(e.id))
      throw Error("Invalid or duplicate avatar ID");
    ids.add(e.id);
    for (const [key, name] of [
      ["sheet", "sheet.png"],
      ["manifest", "manifest.json"],
    ])
      check(e[key], "avatar-data/" + e.id + "/" + name, limits[name]);
  }
  if (m.settings?.activeId && !ids.has(m.settings.activeId))
    throw Error("The selected avatar is missing from the export");
  if (m.reference) {
    check(
      m.reference.image,
      "avatar-data/reference.png",
      limits["reference.png"],
    );
    check(m.reference.metadata, "avatar-data/reference.json", 8192);
  }
  if (
    m.starters &&
    (typeof m.starters !== "object" ||
      Array.isArray(m.starters) ||
      Object.entries(m.starters).some(
        ([k, v]) => !/^[-a-z0-9_]{1,100}$/i.test(k) || !ids.has(v),
      ))
  )
    throw Error("Invalid starter registration");
  return m;
}
function check(d, target, max) {
  if (
    !d ||
    d.target !== target ||
    !IO.HASH.test(d.sha256) ||
    !Number.isSafeInteger(d.bytes) ||
    d.bytes < 0 ||
    d.bytes > max
  )
    throw Error("Invalid portable avatar file");
}
function files(m) {
  validate(m);
  return [
    ...m.entries.flatMap((e) => [e.sheet, e.manifest]),
    ...(m.reference ? [m.reference.image, m.reference.metadata] : []),
  ];
}
async function capture(root, { signal } = {}) {
  signal?.throwIfAborted();
  await IO.ancestors(path.join(root, "sprite-display"));
  const directory = path.join(root, "sprite-display"),
    sources = [],
    entries = [];
  const add = async (source, target, max) => {
    const h = await IO.digest(source, { signal });
    if (h.bytes > max) throw Error("Avatar exceeds portable budget");
    const d = { target, ...h };
    sources.push({ source, ...d });
    return d;
  };
  let config = null,
    starters = {};
  if (fs.existsSync(directory)) {
    await IO.ancestors(directory);
    if (fs.existsSync(path.join(directory, "settings.json")))
      config = settings(
        await IO.json(path.join(directory, "settings.json"), 8192),
      );
    const avatars = path.join(directory, "avatars");
    if (fs.existsSync(avatars))
      for (const id of (await fs.promises.readdir(avatars)).sort()) {
        if (!UUID.test(id)) throw Error("Unexpected avatar storage entry");
        const dir = path.join(avatars, id),
          sheet = await add(
            path.join(dir, "sheet.png"),
            "avatar-data/" + id + "/sheet.png",
            M.LIMITS.imageBytes,
          ),
          manifest = await add(
            path.join(dir, "manifest.json"),
            "avatar-data/" + id + "/manifest.json",
            M.LIMITS.manifestBytes,
          );
        const png = fs.readFileSync(path.join(dir, "sheet.png")),
          info = header(png);
        if (info.mime !== "image/png") throw Error("Avatar sheet must be PNG");
        M.manifest(
          await IO.json(
            path.join(dir, "manifest.json"),
            M.LIMITS.manifestBytes,
          ),
          info,
        );
        entries.push({ id, sheet, manifest });
      }
    if (fs.existsSync(path.join(directory, "starter-index.json")))
      starters = await IO.json(
        path.join(directory, "starter-index.json"),
        8192,
      );
  }
  const manifest = {
    schema: "inferint.avatars/1",
    entries,
    settings: config,
    starters,
  };
  if (
    fs.existsSync(path.join(directory, "reference.png")) ||
    fs.existsSync(path.join(directory, "reference.json"))
  )
    manifest.reference = {
      image: await add(
        path.join(directory, "reference.png"),
        "avatar-data/reference.png",
        M.LIMITS.imageBytes,
      ),
      metadata: await add(
        path.join(directory, "reference.json"),
        "avatar-data/reference.json",
        8192,
      ),
    };
  return { manifest: validate(manifest), sources };
}
async function restore({ manifest, root, namespace, sourceFor, created = [] }) {
  validate(manifest);
  const sources = new Map();
  for (const d of files(manifest)) {
    const source = sourceFor(d),
      h = await IO.digest(source);
    if (h.sha256 !== d.sha256 || h.bytes !== d.bytes)
      throw Error("Avatar payload missing or corrupt");
    sources.set(d.target, source);
  }
  const prepared = [];
  for (const e of manifest.entries) {
    const png = fs.readFileSync(sources.get(e.sheet.target)),
      info = header(png);
    if (info.mime !== "image/png") throw Error("Avatar sheet must be PNG");
    prepared.push({
      e,
      m: M.manifest(
        await IO.json(sources.get(e.manifest.target), M.LIMITS.manifestBytes),
        info,
      ),
    });
  }
  let reference = null;
  if (manifest.reference) {
    const info = header(
      fs.readFileSync(sources.get(manifest.reference.image.target)),
    );
    if (info.mime !== "image/png" || info.width > 512 || info.height > 512)
      throw Error("Invalid portable reference image");
    const meta = await IO.json(
      sources.get(manifest.reference.metadata.target),
      8192,
    );
    if (typeof meta.name !== "string")
      throw Error("Invalid reference metadata");
    reference = { meta };
  }
  const directory = path.join(root, "sprite-display"),
    avatars = path.join(directory, "avatars");
  await IO.ancestors(avatars);
  await fs.promises.mkdir(avatars, { recursive: true });
  const map = new Map();
  let count = fs.readdirSync(avatars).filter((n) => UUID.test(n)).length;
  for (const { e, m } of prepared) {
    let id,
      dir,
      reused = false;
    for (let n = 0; n < 128; n++) {
      id = IO.uuid(
        namespace,
        "avatar:" +
          e.id +
          ":" +
          e.sheet.sha256 +
          ":" +
          e.manifest.sha256 +
          ":" +
          n,
      );
      dir = path.join(avatars, id);
      await IO.ancestors(dir);
      if (!fs.existsSync(dir)) break;
      try {
        const sheet = await IO.digest(path.join(dir, "sheet.png")),
          old = await IO.json(
            path.join(dir, "manifest.json"),
            M.LIMITS.manifestBytes,
          );
        if (
          sheet.sha256 === e.sheet.sha256 &&
          IO.hash(old) === IO.hash({ ...m, image: "sheet.png" })
        ) {
          reused = true;
          break;
        }
      } catch (error) {
        if (error.code !== "ENOENT" && !(error instanceof SyntaxError))
          throw error;
      }
      if (n === 127) throw Error("Avatar ID collision budget exceeded");
    }
    map.set(e.id, id);
    if (reused) continue;
    if (++count > M.LIMITS.avatars)
      throw Error(
        "Destination avatar library is full; no avatar was overwritten",
      );
    await IO.copy(sources.get(e.sheet.target), path.join(dir, "sheet.png"), {
      expected: e.sheet,
    });
    created.push(path.join(dir, "sheet.png"));
    IO.atomic(path.join(dir, "manifest.json"), { ...m, image: "sheet.png" });
    created.push(path.join(dir, "manifest.json"));
  }
  const warnings = [],
    configFile = path.join(directory, "settings.json");
  await IO.ancestors(configFile);
  if (manifest.settings && !fs.existsSync(configFile)) {
    IO.atomic(
      configFile,
      settings({
        ...manifest.settings,
        activeId: map.get(manifest.settings.activeId) || null,
      }),
    );
    created.push(configFile);
  } else if (manifest.settings)
    warnings.push(
      "Existing destination avatar selection and display settings retained",
    );
  const index = path.join(directory, "starter-index.json");
  await IO.ancestors(index);
  if (Object.keys(manifest.starters || {}).length && !fs.existsSync(index)) {
    IO.atomic(
      index,
      Object.fromEntries(
        Object.entries(manifest.starters).map(([k, v]) => [k, map.get(v)]),
      ),
    );
    created.push(index);
  }
  if (reference) {
    const image = path.join(directory, "reference.png"),
      meta = path.join(directory, "reference.json");
    await IO.ancestors(image);
    await IO.ancestors(meta);
    if (!fs.existsSync(image) && !fs.existsSync(meta)) {
      await IO.copy(sources.get(manifest.reference.image.target), image, {
        expected: manifest.reference.image,
      });
      created.push(image);
      IO.atomic(meta, reference.meta);
      created.push(meta);
    } else warnings.push("Existing destination avatar reference retained");
  }
  return { ids: map, warnings };
}
function materializationBytes(m) {
  return (
    files(m).reduce((n, d) => n + d.bytes, 0) +
    m.entries.length * M.LIMITS.manifestBytes +
    3 * 8192
  );
}
module.exports = { capture, restore, validate, files, materializationBytes };
