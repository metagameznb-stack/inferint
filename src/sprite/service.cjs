"use strict";
// Durable assets are immutable. New imports activate atomically after validation;
// a failed import/generation never replaces the current avatar.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { atomic } = require("../core.cjs"),
  M = require("./manifest.cjs"),
  { header } = require("../vision/image.cjs");
const DEFAULT = Object.freeze({
  enabled: false,
  opacity: 0.9,
  position: "prompt",
  size: 192,
  upscaling: "pixelated",
  windowWidth: 384,
  windowHeight: 448,
  activeId: null,
});
const idValid = (id) =>
  typeof id === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id);
function read(file, max) {
  const s = fs.lstatSync(file);
  if (s.isSymbolicLink() || !s.isFile() || s.size > max)
    throw Error("Choose an ordinary bounded local file");
  return fs.readFileSync(file);
}
function settings(patch, previous = DEFAULT) {
  if (
    !patch ||
    typeof patch !== "object" ||
    Array.isArray(patch) ||
    Object.keys(patch).some((k) => !Object.hasOwn(DEFAULT, k))
  )
    throw Error("Invalid avatar display settings");
  const next = { ...DEFAULT, ...previous, ...patch };
  if (
    typeof next.enabled !== "boolean" ||
    !Number.isFinite(next.opacity) ||
    next.opacity < 0 ||
    next.opacity > 1 ||
    !["prompt", "window", "corner", "background", "side"].includes(
      next.position,
    ) ||
    !["pixelated", "smooth"].includes(next.upscaling) ||
    !Number.isInteger(next.windowWidth) ||
    next.windowWidth < 160 ||
    next.windowWidth > 1920 ||
    !Number.isInteger(next.windowHeight) ||
    next.windowHeight < 180 ||
    next.windowHeight > 1920 ||
    !Number.isInteger(next.size) ||
    next.size < 64 ||
    next.size > 384 ||
    (next.activeId !== null && !idValid(next.activeId))
  )
    throw Error("Invalid avatar display settings");
  return next;
}
class SpriteService {
  constructor({
    root,
    decode,
    changed = () => {},
    generators = {},
    handoff = null,
    builtins = [],
  }) {
    this.root = path.join(root, "sprite-display");
    this.decode = decode;
    this.changed = (s) => {
      try {
        changed(s);
      } catch {}
    };
    this.generators = generators;
    this.handoff = handoff;
    this.builtins = builtins;
    this.config = { ...DEFAULT };
    this.warning = null;
    this.job = null;
    this.generationProfile = null;
    this.builtinIndex = {};
    fs.mkdirSync(path.join(this.root, "avatars"), { recursive: true });
    if (
      fs.lstatSync(this.root).isSymbolicLink() ||
      fs.lstatSync(path.join(this.root, "avatars")).isSymbolicLink()
    )
      throw Error("Linked sprite storage is not allowed");
    try {
      if (fs.existsSync(path.join(this.root, "settings.json")))
        this.config = settings(
          JSON.parse(read(path.join(this.root, "settings.json"), 8192)),
        );
    } catch {
      this.warning =
        "Avatar settings could not be read. The display is disabled; chat is unaffected.";
    }
    try {
      if (fs.existsSync(path.join(this.root, "generator.json"))) {
        const p = JSON.parse(
          read(path.join(this.root, "generator.json"), 512 * 1024),
        );
        this.generationProfile = this.adapter(p).validate(p);
      }
    } catch {
      this.warning = "The saved local avatar generator needs reconfiguration.";
    }
    try {
      const file = path.join(this.root, "generation.json");
      if (
        fs.existsSync(file) &&
        JSON.parse(read(file, 8192)).status === "running"
      )
        this.warning =
          "Previous avatar creation was interrupted. Check the local generator queue before trying again; its job may still finish. The saved avatar is retained.";
    } catch {
      this.warning =
        "The previous avatar-generation receipt needs review; no job was resumed.";
    }
    try {
      this.builtinIndex = JSON.parse(
        read(path.join(this.root, "starter-index.json"), 8192),
      );
    } catch {}
    if (!this.config.activeId && this.builtins.length && !this.list().length) {
      try {
        this.selectBuiltin(this.builtins[0].id);
      } catch (e) {
        this.warning = "Starter avatar unavailable: " + e.message;
      }
    }
  }
  adapter(profile) {
    const a = Object.hasOwn(this.generators, profile?.adapter)
      ? this.generators[profile.adapter]
      : null;
    if (
      !a ||
      typeof a.validate !== "function" ||
      typeof a.generate !== "function"
    )
      throw Error("Choose an installed local sprite-generation adapter");
    return a;
  }
  directory(id) {
    if (fs.lstatSync(path.join(this.root, "avatars")).isSymbolicLink())
      throw Error("Linked sprite storage is not allowed");
    if (!idValid(id)) throw Error("Unknown avatar");
    const file = path.join(this.root, "avatars", id);
    if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink())
      throw Error("Linked avatar directory is not allowed");
    return file;
  }
  load(id) {
    const dir = this.directory(id),
      image = read(path.join(dir, "sheet.png"), M.LIMITS.imageBytes),
      info = header(image);
    if (info.mime !== "image/png") throw Error("Sprites require a PNG sheet");
    return {
      image,
      manifest: M.manifest(
        JSON.parse(
          read(path.join(dir, "manifest.json"), M.LIMITS.manifestBytes),
        ),
        info,
      ),
    };
  }
  list() {
    return fs
      .readdirSync(path.join(this.root, "avatars"))
      .filter(idValid)
      .slice(0, M.LIMITS.avatars)
      .flatMap((id) => {
        try {
          const dir = this.directory(id),
            m = M.manifest(
              JSON.parse(
                read(path.join(dir, "manifest.json"), M.LIMITS.manifestBytes),
              ),
            );
          return [
            { id, name: m.name, presentation: m.presentation || "animated" },
          ];
        } catch {
          return [];
        }
      });
  }
  status() {
    return {
      settings: { ...this.config },
      avatars: this.list(),
      warning: this.warning,
      generator: this.generationProfile
        ? {
            adapter: this.generationProfile.adapter,
            endpoint: this.generationProfile.endpoint,
            backend: this.generationProfile.backend,
            configured: true,
          }
        : null,
      job: this.job ? {
        id: this.job.id, phase: this.job.phase, backend: this.job.backend,
        chatId: this.job.chatId, cancelling: this.job.controller.signal.aborted,
      } : null,
      builtins: this.builtins.map(({ id, name }) => ({ id, name })),
      handoff: this.handoff?.status() || null,
      reference: (() => {
        try {
          const r = this.reference();
          return { name: r.name, key: r.id, ready: true };
        } catch {
          return null;
        }
      })(),
    };
  }
  save(patch) {
    const next = settings(patch, this.config);
    if (next.activeId) this.load(next.activeId);
    atomic(path.join(this.root, "settings.json"), next);
    this.config = next;
    this.changed(this.status());
    return this.status();
  }
  active() {
    if (!this.config.enabled || !this.config.activeId) return null;
    const a = this.load(this.config.activeId);
    return {
      id: this.config.activeId,
      manifest: a.manifest,
      imageData: "data:image/png;base64," + a.image.toString("base64"),
    };
  }
  importBytes(input, png) {
    const info = header(png);
    if (info.mime !== "image/png") throw Error("Sprites require a PNG sheet");
    const m = M.manifest(input, info);
    if (!this.decode(png, info))
      throw Error("The sprite PNG could not be decoded");
    if (
      fs.readdirSync(path.join(this.root, "avatars")).filter(idValid).length >=
      M.LIMITS.avatars
    )
      throw Error(
        "Avatar library is full (32 sheets). Remove an old avatar before adding another.",
      );
    const id = crypto.randomUUID(),
      dir = this.directory(id);
    fs.mkdirSync(dir);
    try {
      fs.writeFileSync(path.join(dir, "sheet.png"), png, {
        flag: "wx",
        mode: 0o600,
      });
      atomic(path.join(dir, "manifest.json"), { ...m, image: "sheet.png" });
      this.save({ activeId: id });
    } catch (e) {
      fs.rmSync(dir, { recursive: true, force: true });
      throw e;
    }
    return this.status();
  }
  importFile(file) {
    if (this.job)
      throw Error("Finish or cancel creation before importing an avatar");
    const m = JSON.parse(read(file, M.LIMITS.manifestBytes));
    M.leaf(m.image);
    return this.importBytes(
      m,
      read(path.join(path.dirname(file), m.image), M.LIMITS.imageBytes),
    );
  }
  importStatic(png, name = "Static avatar") {
    if (this.job)
      throw Error("Finish or cancel creation before choosing a static avatar");
    const info = header(png);
    return this.importBytes(M.still(name, info.width, info.height), png);
  }
  selectBuiltin(id) {
    if (this.job)
      throw Error("Finish or cancel creation before choosing an avatar");
    const entry = this.builtins.find((a) => a.id === id);
    if (!entry) throw Error("Unknown starter avatar");
    const existing = this.builtinIndex?.[id];
    if (idValid(existing)) {
      try {
        this.load(existing);
        return this.save({ activeId: existing });
      } catch {}
    }
    const result = this.importFile(entry.file);
    this.builtinIndex[id] = result.settings.activeId;
    atomic(path.join(this.root, "starter-index.json"), this.builtinIndex);
    return result;
  }
  setReference(png, name = "Reference image") {
    if (this.job)
      throw Error("Finish or cancel creation before changing references");
    const info = header(png);
    if (
      info.mime !== "image/png" ||
      info.width > 512 ||
      info.height > 512 ||
      !this.decode(png, info)
    )
      throw Error("Reference normalization failed");
    const temp = path.join(
      this.root,
      "reference-" + crypto.randomUUID() + ".tmp",
    );
    try {
      fs.writeFileSync(temp, png, { flag: "wx", mode: 0o600 });
      fs.renameSync(temp, path.join(this.root, "reference.png"));
    } finally {
      fs.rmSync(temp, { force: true });
    }
    atomic(path.join(this.root, "reference.json"), {
      id: crypto.randomUUID(),
      name: String(name).slice(0, 100),
    });
    this.changed(this.status());
    return this.status();
  }
  reference() {
    const bytes = read(
      path.join(this.root, "reference.png"),
      M.LIMITS.imageBytes,
    );
    header(bytes);
    return {
      bytes,
      ...JSON.parse(read(path.join(this.root, "reference.json"), 8192)),
    };
  }
  configure(profile) {
    if (this.job)
      throw Error(
        "Finish or cancel avatar creation before changing its workflow",
      );
    const p = this.adapter(profile).validate(profile);
    atomic(path.join(this.root, "generator.json"), p);
    this.generationProfile = p;
    this.changed(this.status());
    return this.status();
  }
  generate(references, style = "", requestingChatId, profile = this.generationProfile) {
    if (this.job || this.running)
      return Promise.reject(Error("Avatar creation is already running"));
    const running = this.performGeneration(references, style, requestingChatId, profile);
    this.running = running;
    return running.finally(() => {
      if (this.running === running) this.running = null;
    });
  }
  async performGeneration(references, style = "", requestingChatId, profile) {
    if (this.job) throw Error("Avatar creation is already running");
    if (!profile)
      throw Error("Configure a local reference-image workflow first");
    if (
      !Array.isArray(references) ||
      references.length < 1 ||
      references.length > 4 ||
      typeof style !== "string" ||
      style.length > 500
    )
      throw Error("Choose 1-4 reference images and up to 500 style characters");
    for (const r of references) header(r.bytes);
    if (
      fs.readdirSync(path.join(this.root, "avatars")).filter(idValid).length >=
      M.LIMITS.avatars
    )
      throw Error(
        "Avatar library is full; archive an older sheet before generating",
      );
    const controller = new AbortController(),
      job = { id: crypto.randomUUID(), phase: "preparing", controller,
        chatId: requestingChatId || null,
        backend: profile.backend || profile.budget?.compute?.toUpperCase() };
    atomic(path.join(this.root, "generation.json"), {
      id: job.id,
      status: "running",
      adapter: profile.adapter,
      started: new Date().toISOString(),
    });
    let outcome = "failed";
    this.warning = null;
    this.job = job;
    this.changed(this.status());
    try {
      const adapter = this.adapter(profile);
      const handoff = this.handoff && (this.handoff.supports?.(profile) ?? true);
      if (adapter.prepare)
        await adapter.prepare(profile, {
          handoff: !!handoff,
          references,
          signal: controller.signal,
          progress: (phase) => {
            job.phase = phase;
            this.changed(this.status());
          },
        });
      controller.signal.throwIfAborted();
      const perform = async () => {
        const result = await adapter.generate(profile, {
          references,
          style,
          prompt: M.GENERATION_PROMPT,
          manifest: M.target(),
          signal: controller.signal,
          progress: (phase) => {
            if (this.job === job) {
              job.phase = phase;
              this.changed(this.status());
            }
          },
        });
        controller.signal.throwIfAborted();
        if (this.job !== job) throw Error("Avatar creation cancelled");
        const imported = this.importBytes(
          Buffer.isBuffer(result)
            ? { ...M.target(), name: "Generated avatar" }
            : result.manifest,
          Buffer.isBuffer(result) ? result : result.image,
        );
        return imported;
      };
      const result =
        handoff
          ? await this.handoff.run(
              {
                jobId: job.id,
                requestingChatId,
                profile,
                signal: controller.signal,
                progress: (phase) => {
                  job.phase = phase;
                  this.changed(this.status());
                },
              },
              perform,
            )
          : await perform();
      outcome = "completed";
      return result;
    } catch (e) {
      if (controller.signal.aborted) outcome = "cancelled";
      this.warning = String(e.message).slice(0, 1000);
      throw e;
    } finally {
      if (this.job === job) {
        try {
          atomic(path.join(this.root, "generation.json"), {
            id: job.id,
            status: outcome,
            finished: new Date().toISOString(),
          });
        } catch {
          this.warning =
            "Avatar generation ended, but its receipt could not be saved. Check local storage.";
        }
        this.job = null;
        this.changed(this.status());
      }
    }
  }
  cancel() {
    if (!this.job || this.job.controller.signal.aborted) return this.status();
    this.job.controller.abort(
      Error(
        "Avatar creation cancelled. Waiting for owned work to stop and model restoration. External custom workflows may still finish running work.",
      ),
    );
    this.changed(this.status());
    return this.status();
  }
  close() {
    this.cancel();
    return this.running?.catch(() => {});
  }
}
module.exports = { SpriteService, settings, DEFAULT, read };
