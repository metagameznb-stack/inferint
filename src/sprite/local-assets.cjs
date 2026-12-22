"use strict";
// Optional, explicit, pinned setup. No model or runtime is a display dependency.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  os = require("node:os");
const { pipeline } = require("node:stream/promises"),
  { Transform, Writable } = require("node:stream"),
  { execFile } = require("node:child_process");
const { atomic } = require("../core.cjs"),
  SOURCE =
    process.platform === "linux"
      ? require("./assets.linux.json")
      : require("./assets.json");
async function digest(file, signal) {
  const h = crypto.createHash("sha256");
  for await (const b of fs.createReadStream(file)) {
    signal?.throwIfAborted();
    h.update(b);
  }
  return h.digest("hex");
}
function plain(file) {
  const s = fs.lstatSync(file);
  if (s.isSymbolicLink() || !s.isFile())
    throw Error("Linked or non-file generation asset rejected");
  return s;
}
function contained(base, relative) {
  if (
    typeof relative !== "string" ||
    relative.includes("\\") ||
    relative.includes(":") ||
    relative.split("/").some((p) => !p || p === "." || p === "..")
  )
    throw Error("Invalid local asset path");
  const p = path.resolve(base, ...relative.split("/"));
  if (!p.startsWith(path.resolve(base) + path.sep))
    throw Error("Asset escapes its directory");
  return p;
}
const exec = (command, args, options = {}) =>
  new Promise((resolve, reject) =>
    execFile(
      command,
      args,
      {
        windowsHide: true,
        encoding: "utf8",
        timeout: 20000,
        maxBuffer: 1024 ** 2,
        ...options,
      },
      (e, out) => (e ? reject(e) : resolve(out)),
    ),
  );
async function extract(file, target, signal, policy = {}) {
  const yauzl = require("yauzl"),
    maxEntries = policy.maxEntries || 128,
    maxTotalBytes = policy.maxTotalBytes || 256 * 1024 ** 2,
    maxEntryBytes = policy.maxEntryBytes || 128 * 1024 ** 2,
    prefix = typeof policy.prefix === "string" ? policy.prefix : "",
    zip = await new Promise((r, j) =>
      yauzl.open(file, { lazyEntries: true, strictFileNames: true }, (e, z) =>
        e ? j(e) : r(z),
      ),
    );
  const seen = new Set(),
    pins = [],
    links = [];
  let total = 0;
  try {
    await new Promise((resolve, reject) => {
      zip.on("error", reject);
      zip.on("end", resolve);
      zip.on("entry", (entry) => {
        (async () => {
          signal?.throwIfAborted();
          if (
            (seen.size >= maxEntries && !entry.fileName.endsWith("/")) ||
            seen.has(entry.fileName) ||
            entry.generalPurposeBitFlag & 1
          )
            throw Error("Unsupported runtime archive");
          if (entry.fileName.endsWith("/")) {
            // Directory entries: skipped under an explicit extract prefix
            // (the Linux runtime nests everything below build/bin/); anywhere
            // else they remain an unexpected nested archive.
            if (!prefix) throw Error("Unexpected nested runtime archive");
            zip.readEntry();
            return;
          }
          let name = entry.fileName;
          if (prefix) {
            if (!name.startsWith(prefix)) {
              // Launcher scripts outside the runtime prefix are not part of it.
              zip.readEntry();
              return;
            }
            name = name.slice(prefix.length);
            if (!name || name.includes("/") || name.includes("\\"))
              throw Error("Unexpected nested runtime archive");
          }
          if (((entry.externalFileAttributes >>> 16) & 0xf000) === 0xa000) {
            // SONAME links (libggml.so.1 -> libggml.so.1.0.0) carry the target
            // path as their content. Record them and materialize verified
            // copies of the resolved target after the pass; the prepared
            // runtime never contains symlinks (plain() keeps rejecting them).
            const stream = await new Promise((r, j) =>
              zip.openReadStream(entry, (e, s) => (e ? j(e) : r(s))),
            );
            const chunks = [];
            let size = 0;
            await pipeline(
              stream,
              new Transform({
                transform(b, _e, cb) {
                  size += b.length;
                  if (size > 4096)
                    return cb(Error("Unsupported runtime archive"));
                  cb(null, b);
                },
              }),
              new Writable({
                write(b, _e, cb) {
                  chunks.push(b);
                  cb();
                },
              }),
            );
            const to = Buffer.concat(chunks).toString("utf8");
            if (
              !to ||
              to.includes("/") ||
              to.includes("\\") ||
              to === "." ||
              to === ".."
            )
              throw Error("Unsupported runtime archive");
            seen.add(entry.fileName);
            links.push({ name, to });
            zip.readEntry();
            return;
          }
          const unixMode = (entry.externalFileAttributes >>> 16) & 0o777;
          const writeMode = target ? 0o600 | (unixMode & 0o100) : 0o600;
          const out = contained(
            target || path.join(os.tmpdir(), "sprite-archive-inspection"),
            name,
          );
          seen.add(entry.fileName);
          total += entry.uncompressedSize;
          if (
            total > maxTotalBytes ||
            entry.uncompressedSize > maxEntryBytes
          )
            throw Error("Runtime archive exceeds setup budget");
          const stream = await new Promise((r, j) =>
            zip.openReadStream(entry, (e, s) => (e ? j(e) : r(s))),
          );
          let bytes = 0;
          const h = crypto.createHash("sha256");
          await pipeline(
            stream,
            new Transform({
              transform(b, _e, cb) {
                try {
                  signal?.throwIfAborted();
                  bytes += b.length;
                  if (bytes > entry.uncompressedSize)
                    throw Error("Runtime entry exceeds its size");
                  h.update(b);
                  cb(null, b);
                } catch (e) {
                  cb(e);
                }
              },
            }),
            target
              ? fs.createWriteStream(out, { flags: "wx", mode: writeMode })
              : new Writable({
                  write(_b, _e, cb) {
                    cb();
                  },
                }),
          );
          if (bytes !== entry.uncompressedSize)
            throw Error("Incomplete runtime entry");
          pins.push({ file: name, bytes, sha256: h.digest("hex") });
          zip.readEntry();
        })().catch(reject);
      });
      zip.readEntry();
    });
  } finally {
    zip.close();
  }
  // SONAME links (libggml.so.1 -> libggml.so.1.0.0) are materialized as
  // verified copies of their resolved target; links may chain. Pins describe
  // the copies in both inspection and install modes so verify() stays exact.
  if (links.length > 0) {
    const fileMap = new Map(pins.map((p) => [p.file, p]));
    for (const link of links) {
      let current = link.to;
      const walked = new Set([link.name]);
      while (!fileMap.has(current)) {
        if (walked.has(current))
          throw Error(`Cyclic runtime symlink: ${link.name}`);
        const next = links.find((l) => l.name === current);
        if (!next) throw Error(`Symlink target not found: ${current}`);
        walked.add(current);
        current = next.to;
      }
      const resolved = fileMap.get(current);
      if (target) {
        const linkPath = contained(target, link.name),
          targetPath = contained(target, current);
        if (!fs.existsSync(targetPath))
          throw Error(`Symlink target not extracted: ${current}`);
        const targetStat = fs.statSync(targetPath);
        if (!targetStat.isFile() || targetStat.size !== resolved.bytes)
          throw Error(`Symlink target does not match its pin: ${current}`);
        fs.copyFileSync(targetPath, linkPath, fs.constants.COPYFILE_EXCL);
        fs.chmodSync(linkPath, targetStat.mode & 0o777);
        total += targetStat.size;
        if (total > maxTotalBytes)
          throw Error("Runtime archive exceeds setup budget");
      }
      pins.push({
        file: link.name,
        bytes: resolved.bytes,
        sha256: resolved.sha256,
      });
    }
  }
  return pins;
}
class LocalAssets {
  constructor({
    root,
    source = SOURCE,
    reuse = [],
    fetcher = fetch,
    platform = process.platform,
    arch = process.arch,
    execute = exec,
  }) {
    Object.assign(this, { source, reuse, fetcher, platform, arch, execute });
    this.root = path.join(root, "sprite-generator", source.id);
    this.installing = false;
    this.runtimePins = new Map();
  }
  supported() {
    return (
      this.platform === this.source.platform &&
      this.arch === this.source.architecture
    );
  }
  roles() {
    return this.platform === "linux" ? ["gpu"] : ["cpu", "vulkan"];
  }
  executable() {
    return this.platform === "win32" ? "sd-cli.exe" : "sd-cli";
  }
  file(role) {
    const entry = this.source.files.find((f) => f.role === role);
    if (!entry) throw Error("Missing generator component");
    return contained(this.root, entry.file);
  }
  runtime(compute) {
    if (this.platform === "linux")
      return path.join(this.root, "runtime-gpu");
    return path.join(
      this.root,
      compute === "cpu" ? "runtime-cpu" : "runtime-vulkan",
    );
  }
  status() {
    let installed = false;
    try {
      const r = JSON.parse(fs.readFileSync(path.join(this.root, "ready.json")));
      installed =
        r.id === this.source.id &&
        this.source.files.every(
          (f) => plain(contained(this.root, f.file)).size === f.bytes,
        ) &&
        this.roles().every(
          (k) =>
            plain(path.join(this.runtime(k), this.executable())).size > 0,
        );
    } catch {}
    return {
      supported: this.supported(),
      installed,
      installing: this.installing,
      bytes: this.source.files.reduce((n, f) => n + f.bytes, 0),
      model: "FLUX.2 Klein 4B Q4_0",
      runtime: this.source.release,
      reason: !this.supported()
        ? "The included native setup is currently Windows x64 and Linux x64 (Ubuntu 24.04, ROCm). Import/static display remains available on other systems."
        : null,
    };
  }
  async verify({ signal, progress = () => {} } = {}) {
    if (!this.status().installed)
      throw Error("Set up the optional local generator first");
    progress("Verifying local generator files");
    for (const pin of this.source.files) {
      const f = contained(this.root, pin.file);
      if (
        plain(f).size !== pin.bytes ||
        (await digest(f, signal)) !== pin.sha256
      )
        throw Error("Generator file changed: " + pin.file);
    }
    await this.verifyRuntimes(signal);
  }
  async verifyRuntimes(signal) {
    for (const k of this.roles()) {
      const archive = this.file("runtime-" + k),
        expected = this.source.files.find((p) => p.role === "runtime-" + k),
        stat = plain(archive),
        signature = [archive, stat.size, stat.mtimeMs, stat.ctimeMs].join("|");
      let pins = this.runtimePins.get(signature);
      if (!pins) {
        if (
          stat.size !== expected.bytes ||
          (await digest(archive, signal)) !== expected.sha256
        )
          throw Error("Runtime archive differs from its immutable pin");
        pins = await extract(archive, null, signal, this.source.extract);
        this.runtimePins.set(signature, pins);
      }
      if (!pins.some((p) => p.file === this.executable()))
        throw Error("Local runtime needs setup again");
      const runtime = this.runtime(k),
        directory = fs.lstatSync(runtime),
        names = fs.readdirSync(runtime),
        expectedNames = new Set(pins.map((p) => p.file));
      if (
        directory.isSymbolicLink() ||
        !directory.isDirectory() ||
        names.length !== pins.length ||
        names.some((n) => !expectedNames.has(n))
      )
        throw Error(
          "Prepared runtime contains unexpected files; prepare it again",
        );
      for (const p of pins) {
        const f = contained(this.runtime(k), p.file);
        if (plain(f).size !== p.bytes || (await digest(f, signal)) !== p.sha256)
          throw Error("Prepared runtime changed: " + p.file);
      }
    }
    if (this.platform === "win32") {
      const probe = path.join(this.root, "probe-native.ps1");
      if (
        (await digest(probe, signal)) !==
        (await digest(path.join(__dirname, "probe-native.ps1"), signal))
      )
        throw Error("Hardware probe needs setup again");
    }
  }
  async install({ signal, progress = () => {} } = {}) {
    if (this.installing) throw Error("Generator setup is already running");
    if (!this.supported()) throw Error(this.status().reason);
    this.installing = true;
    try {
      fs.mkdirSync(this.root, { recursive: true });
      if (fs.lstatSync(this.root).isSymbolicLink())
        throw Error("Linked generator directory rejected");
      const disk = fs.statfsSync(this.root),
        missing = this.source.files.filter(
          (p) => !fs.existsSync(contained(this.root, p.file)),
        );
      if (
        disk.bavail * disk.bsize <
        missing.reduce((n, f) => n + f.bytes, 0) + 2 * 1024 ** 3
      )
        throw Error("Not enough disk headroom for optional generation setup");
      for (const pin of this.source.files) {
        signal?.throwIfAborted();
        const file = contained(this.root, pin.file);
        progress("Preparing " + pin.file);
        if (fs.existsSync(file)) {
          if (
            plain(file).size !== pin.bytes ||
            (await digest(file, signal)) !== pin.sha256
          )
            throw Error("Existing component differs from its pin: " + pin.file);
          continue;
        }
        let reused = false;
        for (const base of this.reuse) {
          const candidate = path.join(base, pin.file);
          try {
            if (
              plain(candidate).size === pin.bytes &&
              (await digest(candidate, signal)) === pin.sha256
            ) {
              try {
                fs.linkSync(candidate, file);
              } catch {
                fs.copyFileSync(candidate, file, fs.constants.COPYFILE_EXCL);
              }
              reused = true;
              break;
            }
          } catch (e) {
            if (signal?.aborted) throw e;
          }
        }
        if (reused) continue;
        const temp = file + ".partial-" + crypto.randomUUID();
        try {
          const response = await this.fetcher(pin.url, {
            signal: AbortSignal.any([
              signal || new AbortController().signal,
              AbortSignal.timeout(30 * 60 * 1000),
            ]),
          });
          if (!response.ok)
            throw Error("Generator download HTTP " + response.status);
          let size = 0,
            last = 0;
          const h = crypto.createHash("sha256");
          await pipeline(
            response.body,
            new Transform({
              transform(b, _e, cb) {
                try {
                  signal?.throwIfAborted();
                  size += b.length;
                  if (size > pin.bytes)
                    throw Error("Download exceeds pinned size");
                  h.update(b);
                  if (Date.now() - last > 1500) {
                    last = Date.now();
                    progress(
                      "Downloading " +
                        pin.file +
                        " · " +
                        Math.floor((size / pin.bytes) * 100) +
                        "%",
                    );
                  }
                  cb(null, b);
                } catch (e) {
                  cb(e);
                }
              },
            }),
            fs.createWriteStream(temp, { flags: "wx", mode: 0o600 }),
          );
          if (size !== pin.bytes || h.digest("hex") !== pin.sha256)
            throw Error("Downloaded component failed verification");
          fs.renameSync(temp, file);
        } finally {
          fs.rmSync(temp, { force: true });
        }
      }
      const runtimes = {};
      for (const kind of this.roles()) {
        signal?.throwIfAborted();
        const target = this.runtime(kind),
          temp = target + "-" + crypto.randomUUID();
        fs.mkdirSync(temp);
        try {
          runtimes[kind] = await extract(
            this.file("runtime-" + kind),
            temp,
            signal,
            this.source.extract,
          );
          if (fs.existsSync(target)) {
            // Only the verified, fixed setup-owned runtime directory is replaced.
            if (fs.lstatSync(target).isSymbolicLink())
              throw Error("Linked runtime directory rejected");
            fs.rmSync(target, { recursive: true });
          }
          fs.renameSync(temp, target);
        } finally {
          if (fs.existsSync(temp))
            fs.rmSync(temp, { recursive: true, force: true });
        }
      }
      if (this.platform === "win32")
        fs.copyFileSync(
          path.join(__dirname, "probe-native.ps1"),
          path.join(this.root, "probe-native.ps1"),
        );
      atomic(path.join(this.root, "ready.json"), {
        id: this.source.id,
        at: new Date().toISOString(),
        runtimes,
      });
      return this.status();
    } finally {
      this.installing = false;
    }
  }
  async devices() {
    if (!this.status().installed) return [];
    await this.verifyRuntimes();
    if (this.platform === "linux") return this.linuxDevices();
    try {
      const text = await this.execute("powershell.exe", [
        "-NoProfile",
        "-NonInteractive",
        "-File",
        path.join(this.root, "probe-native.ps1"),
        "-RuntimeDirectory",
        this.runtime("vulkan"),
      ]);
      const rows = JSON.parse(text);
      if (!Array.isArray(rows) || rows.length > 32)
        throw Error("Invalid Vulkan inventory");
      return rows
        .filter((r) => /^Vulkan\d+$/.test(r.id) && typeof r.name === "string")
        .map((r) => ({
          id: r.id,
          name: r.name.slice(0, 200),
          freeBytes:
            Number.isSafeInteger(r.freeBytes) && r.freeBytes >= 0
              ? r.freeBytes
              : null,
          totalBytes:
            Number.isSafeInteger(r.totalBytes) && r.totalBytes > 0
              ? r.totalBytes
              : null,
          source: r.source,
        }));
    } catch (e) {
      this.probeWarning =
        "Vulkan memory could not be established: " + e.message;
      return [];
    }
  }
  async linuxDevices() {
    const text = await this.execute(
        path.join(this.runtime("gpu"), this.executable()),
        ["--list-devices"],
      ),
      memory = this.linuxVram();
    return String(text || "")
      .split("\n")
      .map((line) => line.split("\t"))
      .filter(
        (parts) => parts.length >= 2 && /^ROCm\d+$/.test(parts[0].trim()),
      )
      .map(([id, name]) => ({
        id: id.trim(),
        name: (name || "").trim().slice(0, 200),
        freeBytes: memory ? memory.freeBytes : null,
        totalBytes: memory ? memory.totalBytes : null,
        source: "sd-cli --list-devices",
      }));
  }
  linuxVram() {
    try {
      for (const card of fs
        .readdirSync("/sys/class/drm")
        .filter((n) => /^card\d+$/.test(n))) {
        try {
          const total = Number(
              fs.readFileSync(
                path.join(
                  "/sys/class/drm",
                  card,
                  "device",
                  "mem_info_vram_total",
                ),
                "utf8",
              ),
            ),
            used = Number(
              fs.readFileSync(
                path.join(
                  "/sys/class/drm",
                  card,
                  "device",
                  "mem_info_vram_used",
                ),
                "utf8",
              ),
            );
          if (Number.isSafeInteger(total) && total > 0)
            return {
              totalBytes: total,
              freeBytes:
                Number.isSafeInteger(used) && used >= 0
                  ? Math.max(0, total - used)
                  : null,
            };
        } catch {}
      }
    } catch {}
    return null;
  }
  async hardware() {
    return {
      ramAvailableBytes: os.freemem(),
      ramTotalBytes: os.totalmem(),
      devices: await this.devices(),
      at: new Date().toISOString(),
    };
  }
}
module.exports = { LocalAssets, digest, contained, extract };
