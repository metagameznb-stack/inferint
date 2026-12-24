"use strict";
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { pipeline } = require("node:stream/promises");
const { Transform } = require("node:stream");
const { promisify } = require("node:util");
const { execFile } = require("node:child_process");
const { binaryTarget, target, digest } = require("../native/artifacts.cjs");
const version = "b11960";
const pins = {
  linux: {
    tree: "6f0842b9a81bd2595d0e6a6ba149470cbfe8b02c1637036d3048baed338b3a26",
    archive: "ubuntu-x64.tar.gz",
    bytes: 22686210,
    sha256: "31cc3a6bc638ac6c48dc4b1b74888f1eaadf3d14227c1e5f67daf9a49541d97a",
    exe: "llama-server",
  },
  win32: {
    tree: "75fb23417528f3b224402409d9c8b2d7e813c70ab4d60d775bc43a351ca5f05f",
    archive: "win-cpu-x64.zip",
    bytes: 24407745,
    sha256: "73f962f82850d244db47eaacb9d913637027b82399124324298576d58c5f4287",
    exe: "llama-server.exe",
  },
};
function plan(root, platform = process.platform) {
  const { rid } = target(platform, process.arch);
  const pin = pins[platform];
  const url =
    "https://github.com/ggml-org/llama.cpp/releases/download/" +
    version +
    "/llama-" +
    version +
    "-bin-" +
    pin.archive;
  const location = path.join(
    root,
    "runtimes",
    "llama.cpp-" + version + "-" + rid,
  );
  return {
    ...pin,
    platform,
    version,
    url,
    location,
    executable: path.join(location, pin.exe),
  };
}
async function download(file, info, fetcher, signal, onProgress = () => {}) {
  const response = await fetcher(info.url, { signal, credentials: "omit" });
  if (!response.ok || !response.body || !response.url?.startsWith("https://"))
    throw Error(
      "Runtime download unavailable. Check your connection and retry.",
    );
  const hash = createHash("sha256");
  let size = 0;
  let reported = -1;
  const meter = new Transform({
    transform(chunk, encoding, done) {
      size += chunk.length;
      if (size > info.bytes)
        return done(Error("Runtime archive exceeds the reviewed size."));
      hash.update(chunk);
      // Honest progress: one report per whole percent, never ahead of the
      // bytes actually written, capped below 100 (verification is separate).
      const percent = Math.min(99, Math.floor((size * 100) / info.bytes));
      if (percent !== reported) {
        reported = percent;
        onProgress({ phase: "download", percent });
      }
      done(null, chunk);
    },
  });
  await pipeline(
    response.body,
    meter,
    fs.createWriteStream(file, { flags: "wx", mode: 0o600 }),
    { signal },
  );
  if (size !== info.bytes || hash.digest("hex") !== info.sha256)
    throw Error(
      "The runtime download is incomplete or corrupt. Retry to download a fresh copy.",
    );
}
// The pinned Windows distribution has a flat file list. Do not follow links or accept paths.
async function unzip(file, folder, signal) {
  const zip = await promisify(require("yauzl").open)(file, {
    lazyEntries: true,
    autoClose: false,
  });
  try {
    await new Promise((resolve, reject) => {
      zip.once("error", reject);
      zip.once("end", resolve);
      zip.on("entry", (entry) => {
        (async () => {
          signal.throwIfAborted();
          if (!/^[A-Za-z0-9_-]+(?:\.(?:dll|exe))?$/.test(entry.fileName))
            throw Error("Unexpected Windows runtime filename");
          const source = await promisify(zip.openReadStream.bind(zip))(entry);
          await pipeline(
            source,
            fs.createWriteStream(path.join(folder, entry.fileName), {
              flags: "wx",
            }),
            { signal },
          );
          zip.readEntry();
        })().catch(reject);
      });
      zip.readEntry();
    });
  } finally {
    zip.close();
  }
}
async function verify(folder, info) {
  const root = await fsp.lstat(folder);
  if (!root.isDirectory() || root.isSymbolicLink())
    throw Error("Invalid runtime installation folder.");
  // Hash sorted name + file digest (or symlink target) records from the verified archive.
  const entries = [];
  for (const item of await fsp.readdir(folder, { withFileTypes: true })) {
    const file = path.join(folder, item.name);
    if (item.isFile()) entries.push(item.name + " " + (await digest(file)));
    else if (item.isSymbolicLink() && info.platform === "linux")
      entries.push(item.name + " link:" + (await fsp.readlink(file)));
    else throw Error("Unexpected runtime contents.");
  }
  if (
    createHash("sha256").update(entries.sort().join("\n")).digest("hex") !==
    info.tree
  )
    throw Error(
      "Runtime files have changed. The existing folder has been preserved. Choose another server or move the damaged folder before retrying.",
    );
  const exe = path.join(folder, info.exe);
  if (
    !(await fsp.lstat(exe)).isFile() ||
    binaryTarget(exe).platform !== info.platform
  )
    throw Error("Unexpected runtime executable.");
  if (info.platform === "linux") await fsp.access(exe, fs.constants.X_OK);
}
async function install({
  root,
  platform = process.platform,
  confirm,
  fetcher = fetch,
  onProgress = () => {},
  signal = new AbortController().signal,
}) {
  const info = plan(root, platform);
  const parent = path.dirname(info.location);
  const existing = await fsp.lstat(parent).catch((e) => {
    if (e.code !== "ENOENT") throw e;
  });
  if (existing && !existing.isDirectory())
    throw Error("Choose a real runtime folder.");
  if (fs.existsSync(info.location)) {
    await verify(info.location, info);
    onProgress({ phase: "done", percent: 100 });
    return { executable: info.executable, reused: true };
  }
  if (!(await confirm({ ...info }))) return { cancelled: true };
  signal.throwIfAborted();
  const disk = await fsp.statfs(root);
  if (disk.bavail * disk.bsize < 256 * 1024 ** 2)
    throw Error("Free at least 256 MiB on the profile drive and retry.");
  await fsp.mkdir(parent, { recursive: true, mode: 0o700 });
  const temp = await fsp.mkdtemp(path.join(parent, ".install-"));
  try {
    const file = path.join(temp, "archive"),
      folder = path.join(temp, "runtime");
    const bounded = AbortSignal.any([signal, AbortSignal.timeout(300000)]);
    await download(file, info, fetcher, bounded, onProgress);
    bounded.throwIfAborted();
    onProgress({ phase: "extract", percent: null });
    await fsp.mkdir(folder, { mode: 0o700 });
    if (platform === "win32") await unzip(file, folder, bounded);
    else
      await promisify(execFile)(
        "/usr/bin/tar",
        ["-xzf", file, "--no-same-owner", "--strip-components=1", "-C", folder],
        { signal: bounded },
      );
    bounded.throwIfAborted();
    onProgress({ phase: "verify", percent: null });
    await verify(folder, info);
    bounded.throwIfAborted();
    onProgress({ phase: "install", percent: null });
    await fsp.rename(folder, info.location);
    onProgress({ phase: "done", percent: 100 });
    return { executable: info.executable, reused: false };
  } finally {
    await fsp.rm(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}
// Guided-surface inventory (master doc item 2, steps 1/6): what is actually
// installed under root/runtimes, honestly. The TARGET version gets the full
// reviewed-tree verification. Other versions (kept for rollback) get a
// structural check only — their reviewed tree hashes are not in this build,
// so `verified: null` means "structure looks sound, provenance not re-checked
// here", never a fake pass.
async function listInstalled(root, platform = process.platform) {
  const info = plan(root, platform);
  const parent = path.dirname(info.location);
  const suffix = "-" + target(platform).rid;
  let names = [];
  try {
    for (const entry of await fsp.readdir(parent, { withFileTypes: true }))
      if (entry.isDirectory() && !entry.isSymbolicLink()) names.push(entry.name);
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  const out = [];
  for (const name of names.sort()) {
    if (!name.startsWith("llama.cpp-") || !name.endsWith(suffix)) continue;
    const version = name.slice("llama.cpp-".length, -suffix.length);
    const folder = path.join(parent, name);
    const executable = path.join(folder, info.exe);
    const row = { name, version, executable, verified: null, reason: null };
    try {
      if (version === info.version) {
        await verify(folder, info);
        row.verified = true;
      } else {
        const stat = await fsp.lstat(executable);
        if (!stat.isFile() || stat.isSymbolicLink())
          throw Error("no executable for this platform");
        if (binaryTarget(executable).platform !== info.platform)
          throw Error("unexpected executable architecture");
        row.verified = null;
        row.reason = "older version kept for rollback; structural check only";
      }
    } catch (e) {
      row.verified = false;
      row.reason = e.message;
    }
    out.push(row);
  }
  return { target: info, installed: out };
}
module.exports = { install, plan, listInstalled };
