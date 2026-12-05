"use strict";
// Browser uploads are streamed to private staging, never accumulated in RAM.
// Download URLs identify session-bound grants; they are not filesystem paths.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  { Transform } = require("node:stream"),
  { pipeline } = require("node:stream/promises");
const ID = (x) => typeof x === "string" && /^[a-f0-9-]{36}$/.test(x),
  GiB = 1024 ** 3;
function name(value) {
  if (
    typeof value !== "string" ||
    !value ||
    value.length > 200 ||
    /[\\/\x00-\x1f:]/.test(value) ||
    value === "." ||
    value === ".."
  )
    throw Error("Choose a filename without folders");
  return value.replace(/[<>"|?*]/g, "_");
}
function regular(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1)
    throw Error("Only independent regular files can be transferred");
  const a = fs.realpathSync(file),
    b = path.resolve(file);
  if (
    (process.platform === "win32" ? a.toLowerCase() : a) !==
    (process.platform === "win32" ? b.toLowerCase() : b)
  )
    throw Error("File transfers cannot traverse links");
  return stat;
}
class Files {
  constructor(root, { now = Date.now } = {}) {
    this.root = path.join(root, "remote", "transfers");
    this.now = now;
    this.uploads = new Map();
    this.downloads = new Map();
    this.active = 0;
    this.activeDownloads = 0;
    this.reserved = 0;
    fs.mkdirSync(this.root, { recursive: true, mode: 0o700 });
    if (
      fs.lstatSync(this.root).isSymbolicLink() ||
      fs.lstatSync(path.dirname(this.root)).isSymbolicLink()
    )
      throw Error("Transfer storage cannot use links");
    this.prune();
  }
  prune() {
    for (const map of [this.uploads, this.downloads])
      for (const [id, row] of map) if (row.expires < this.now()) map.delete(id);
    let total = 0,
      count = 0;
    for (const e of fs.readdirSync(this.root, { withFileTypes: true })) {
      const target = path.join(this.root, e.name);
      if (fs.lstatSync(target).isSymbolicLink()) continue;
      if (e.isDirectory() && ID(e.name)) {
        for (const child of fs.readdirSync(target, { withFileTypes: true })) {
          if (!child.isFile()) continue;
          const f = path.join(target, child.name),
            s = regular(f);
          if (this.now() - s.mtimeMs > 86400000) fs.unlinkSync(f);
          else {
            total += s.size;
            count++;
          }
        }
        if (!fs.readdirSync(target).length) fs.rmdirSync(target);
      } else if (e.isFile() && /^[-a-f0-9]{36}(?:\.partial)?$/.test(e.name)) {
        const s = regular(target);
        if (this.now() - s.mtimeMs > 86400000) fs.unlinkSync(target);
        else {
          total += s.size;
          count++;
        }
      }
    }
    return { total, count };
  }
  async upload(req, session, check) {
    check();
    if (this.active >= 2) throw Error("Two file transfers are already running");
    const filename = name(
        decodeURIComponent(req.headers["x-inferint-filename"] || ""),
      ),
      bytes = Number(req.headers["content-length"]);
    const ext = path.extname(filename).toLowerCase(),
      max = /^\.(pdf|mp4|m4v|webm|inferint-session)$/.test(ext)
        ? 2 * GiB
        : 20 * 1024 ** 2;
    if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > max)
      throw Error(
        "File exceeds its transfer limit (20 MiB, or 2 GiB for PDF/video/session bundles)",
      );
    const used = this.prune(),
      disk = fs.statfsSync(this.root);
    if (
      used.count >= 256 ||
      used.total + this.reserved + bytes > 4 * GiB ||
      disk.bavail * disk.bsize < 2 * (bytes + this.reserved) + 2 * GiB
    )
      throw Error(
        "Not enough staging capacity or free disk space for a safe import",
      );
    const id = crypto.randomUUID(),
      file = path.join(this.root, id),
      partial = file + ".partial";
    let received = 0;
    this.active++;
    this.reserved += bytes;
    try {
      await pipeline(
        req,
        new Transform({
          transform(chunk, _enc, done) {
            try {
              check();
              received += chunk.length;
              if (received > bytes) throw Error("Upload size changed");
              done(null, chunk);
            } catch (e) {
              done(e);
            }
          },
        }),
        fs.createWriteStream(partial, { flags: "wx", mode: 0o600 }),
      );
      check();
      if (received !== bytes) throw Error("Upload was interrupted");
      fs.mkdirSync(file, { mode: 0o700 });
      const target = path.join(file, filename);
      fs.renameSync(partial, target);
      this.uploads.set(id, {
        id,
        session,
        file: target,
        name: filename,
        bytes,
        expires: this.now() + 86400000,
      });
      return { id, name: filename, bytes };
    } finally {
      this.active--;
      this.reserved -= bytes;
      fs.rmSync(partial, { force: true });
    }
  }
  take(id, session) {
    const r = this.uploads.get(id);
    if (!r || r.session !== session || r.expires < this.now())
      throw Error("Upload expired; choose the file again");
    regular(r.file);
    return r;
  }
  save(filename) {
    filename = name(filename || "download.bin");
    const dir = path.join(this.root, crypto.randomUUID());
    fs.mkdirSync(dir, { mode: 0o700 });
    return path.join(dir, filename);
  }
  grant(file, session) {
    for (const [id, row] of this.downloads)
      if (row.expires < this.now()) this.downloads.delete(id);
    if (this.downloads.size >= 256)
      throw Error(
        "Download ticket limit reached; wait for old tickets to expire",
      );
    const s = regular(file);
    if (s.size > 8 * GiB)
      throw Error("Download exceeds the 8 GiB transfer limit");
    const id = crypto.randomUUID();
    this.downloads.set(id, {
      id,
      session,
      file,
      name: path.basename(file),
      size: s.size,
      ino: s.ino,
      mtime: s.mtimeMs,
      expires: this.now() + 600000,
    });
    return { id, name: path.basename(file), bytes: s.size };
  }
  async download(id, session, res, check) {
    check();
    const r = this.downloads.get(id);
    if (!r || r.session !== session || r.expires < this.now())
      throw Error("Download expired; request the file again");
    const s = regular(r.file);
    if (s.ino !== r.ino || s.size !== r.size || s.mtimeMs !== r.mtime)
      throw Error("File changed; request a current download");
    const handle = fs.openSync(r.file, "r");
    this.activeDownloads++;
    try {
      const current = fs.fstatSync(handle);
      if (current.ino !== s.ino || current.size !== s.size)
        throw Error("File changed while opening");
      check();
      res.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Content-Length": r.size,
        "Content-Disposition":
          "attachment; filename*=UTF-8''" + encodeURIComponent(r.name),
        "X-Content-Type-Options": "nosniff",
      });
      await pipeline(
        fs.createReadStream(r.file, { fd: handle, autoClose: false }),
        new Transform({
          transform(chunk, _e, done) {
            try {
              check();
              done(null, chunk);
            } catch (e) {
              done(e);
            }
          },
        }),
        res,
      );
    } finally {
      this.activeDownloads--;
      fs.closeSync(handle);
    }
  }
  revoke(session) {
    for (const [id, r] of this.downloads)
      if (r.session === session) this.downloads.delete(id);
    for (const [id, r] of this.uploads)
      if (r.session === session) this.uploads.delete(id);
  }
}
module.exports = { Files, name, regular };
