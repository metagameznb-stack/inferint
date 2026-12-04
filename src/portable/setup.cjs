"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  IO = require("../deployment/io.cjs");
const Projects = require("./projects.cjs"),
  Avatars = require("./avatars.cjs");
function validate(m, packageFiles = null) {
  if (m?.schema !== "inferint.portable-setup/1")
    throw Error("Invalid portable setup manifest");
  const files = [...Projects.files(m.projects), ...Avatars.files(m.avatars)];
  if (packageFiles) {
    const by = new Map(packageFiles.map((f) => [f.target, f]));
    for (const d of files) {
      const f = by.get(d.target);
      if (!f || f.sha256 !== d.sha256 || f.bytes !== d.bytes)
        throw Error("Portable setup payload reference mismatch");
    }
  }
  return m;
}
// Include directory/file identity in review currentness: additions and settings
// edits must invalidate an inventory even when state.json has not changed.
function fingerprint(root) {
  if (!root) return null;
  const rows = [];
  const visit = (dir) => {
    let s;
    try {
      s = fs.lstatSync(dir);
    } catch (error) {
      if (error.code === "ENOENT") return;
      throw error;
    }
    if (s.isSymbolicLink()) throw Error("Linked portable data is not allowed");
    rows.push([path.relative(root, dir), s.size, s.mtimeMs, s.ino]);
    if (s.isDirectory())
      for (const name of fs.readdirSync(dir).sort())
        visit(path.join(dir, name));
  };
  for (const dir of [
    "projects",
    "project-evidence",
    "project-imports",
    "sprite-display",
  ])
    visit(path.join(root, dir));
  return IO.hash(rows);
}
async function capture(root, { signal, chats = [] } = {}) {
  signal?.throwIfAborted();
  const before = fingerprint(root),
    projects = await Projects.capture(root, null, { signal, chats }),
    avatars = await Avatars.capture(root, { signal });
  if (before !== fingerprint(root))
    throw Error("Portable setup changed during capture; refresh inventory");
  return {
    manifest: validate({
      schema: "inferint.portable-setup/1",
      projects: projects.manifest,
      avatars: avatars.manifest,
    }),
    sources: [
      ...new Map(
        [...projects.sources, ...avatars.sources].map((f) => [f.target, f]),
      ).values(),
    ],
  };
}
async function restore({
  manifest,
  root,
  namespace,
  sourceFor,
  chatIds,
  created = [],
}) {
  validate(manifest);
  const projects = await Projects.restore({
    manifest: manifest.projects,
    root,
    namespace,
    sourceFor,
    chatIds,
    created,
  });
  const avatars = await Avatars.restore({
    manifest: manifest.avatars,
    root,
    namespace,
    sourceFor,
    created,
  });
  return { projects, avatars };
}
function materializationBytes(m) {
  validate(m);
  return (
    Projects.materializationBytes(m.projects) +
    Avatars.materializationBytes(m.avatars)
  );
}
module.exports = {
  capture,
  restore,
  validate,
  fingerprint,
  materializationBytes,
};
