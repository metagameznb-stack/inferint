"use strict";
// Durable resource lease. Intent precedes release; restoration precedes completion.
const fs = require("node:fs"),
  path = require("node:path"),
  { atomic } = require("../core.cjs");
const clone = (x) => JSON.parse(JSON.stringify(x));
function checkCapacity(h, b) {
  if (!Number.isSafeInteger(b?.ramBytes) || b.ramBytes < 0 ||
      !Number.isSafeInteger(b.vramBytes) || b.vramBytes < 0 ||
      !(b.ramBytes || b.vramBytes))
    throw Error("Model memory budget is missing or invalid");
  if (!Number.isFinite(h?.ramAvailableBytes) || h.ramAvailableBytes < 0)
    throw Error("Available RAM is unknown. No model will be released.");
  if (Number.isFinite(h.ramTotalBytes) && b.ramBytes > h.ramTotalBytes)
    throw Error("Model RAM requirement exceeds system capacity");
  if (b.vramBytes) {
    const d = h.devices?.find(d => d.id === b.device);
    if (!Number.isFinite(d?.freeBytes) || d.freeBytes < 0)
      throw Error("Available GPU memory is unknown. No model will be released.");
    if (Number.isFinite(d.totalBytes) && b.vramBytes > d.totalBytes)
      throw Error("Model VRAM requirement exceeds the selected GPU capacity");
  }
}
function free(h, b) {
  return { ramBytes: h.ramAvailableBytes, device: b.device,
    vramBytes: b.vramBytes ? h.devices.find(d => d.id === b.device).freeBytes : 0 };
}
function shortage(h, b) {
  const available = free(h, b);
  return { ramBytes: Math.max(0, b.ramBytes - available.ramBytes),
    vramBytes: Math.max(0, b.vramBytes - available.vramBytes) };
}
function fits(h, b) {
  return (
    Number.isFinite(h.ramAvailableBytes) &&
    h.ramAvailableBytes >= b.ramBytes &&
    (!b.vramBytes ||
      h.devices?.some(
        (d) =>
          d.id === b.device &&
          Number.isFinite(d.freeBytes) &&
          d.freeBytes >= b.vramBytes,
      ))
  );
}
class Handoff {
  constructor({
    root,
    host,
    resources,
    budget,
    cleanupConfirmed = () => true,
    onChange = () => {},
  }) {
    Object.assign(this, {
      host,
      resources,
      budget,
      cleanupConfirmed,
      onChange,
    });
    this.file = path.join(root, "sprite-display", "handoff.json");
    this.active = false;
    this.record = null;
    try {
      if (fs.existsSync(this.file)) {
        const stat = fs.lstatSync(this.file);
        if (stat.isSymbolicLink() || stat.size > 4 * 1024 ** 2)
          throw Error("Invalid handoff receipt");
        this.record = JSON.parse(fs.readFileSync(this.file));
        if (
          this.record.version !== 1 ||
          !Array.isArray(this.record.released) ||
          this.record.released.length > 64
        )
          throw Error("Invalid handoff receipt");
      }
    } catch (e) {
      this.record = {
        version: 1,
        released: [],
        stage: "recovery-required",
        error: e.message,
        invalid: true,
      };
    }
  }
  pending() {
    return (
      !!this.record && !["completed", "restored"].includes(this.record.stage)
    );
  }
  status() {
    return {
      active: this.active,
      stage: this.record?.stage || null,
      needsRecovery: this.pending() && !this.active,
      error: this.record?.error || null,
      released: (this.record?.released || []).map((r) => ({
        id: r.id,
        name: r.name,
        state: r.state,
      })),
      context: this.record?.context || null,
    };
  }
  save(stage, extra = {}) {
    Object.assign(
      this.record,
      { stage, updated: new Date().toISOString() },
      extra,
    );
    atomic(this.file, this.record);
    this.onChange(this.status());
  }
  async preview(profile) {
    const requirement = this.budget(profile),
      hardware = await this.resources(profile);
    checkCapacity(hardware, requirement);
    const enough = fits(hardware, requirement);
    return {
      requirement,
      hardware,
      needsRelease: !enough,
      targets: enough
        ? []
        : (await this.host.targets(null, shortage(hardware, requirement))).map((t) => ({ id: t.id, name: t.name })),
      waitingForIdle: true,
    };
  }
  async run({ jobId, profile, signal, requestingChatId, progress = () => {} }, work) {
    if (this.active || this.pending())
      throw Error(
        "Recover the previous avatar resource handoff before generating again",
      );
    this.active = true;
    this.record = {
      version: 1,
      id: jobId,
      stage: "preparing",
      profile: clone(profile),
      released: [],
      created: new Date().toISOString(),
    };
    let result, failure;
    try {
      this.save("waiting");
      progress("Waiting for current inference to finish safely");
      await this.host.quiesce(signal, requestingChatId);
      signal.throwIfAborted();
      const requirement = this.budget(profile);
      let h = await this.resources(profile);
      checkCapacity(h, requirement);
      this.record.requirement = requirement;
      this.record.initialFree = free(h, requirement);
      const attempted = new Set();
      while (!fits(h, requirement)) {
        signal.throwIfAborted();
        const target = (await this.host.targets(requestingChatId, shortage(h, requirement))).find(
          (t) => !attempted.has(t.id),
        );
        if (!target)
          throw Error(
            "Generation needs more free memory. No more authorized models can be released; choose CPU, close other workloads or grant scoped runner controls.",
          );
        attempted.add(target.id);
        progress("Saving conversations before releasing " + target.name);
        const entry = await this.host.capture(target, requestingChatId);
        signal.throwIfAborted();
        // Check again after checkpoint I/O. Pressure may have subsided.
        h = await this.resources(profile);
        checkCapacity(h, requirement);
        if (fits(h, requirement)) break;
        signal.throwIfAborted();
        entry.freeBefore = free(h, requirement);
        entry.state = "release-pending";
        this.record.released.push(entry);
        this.save("releasing");
        await this.host.release(entry);
        entry.state = "released";
        this.save("releasing");
        progress("Checking memory after releasing " + target.name);
        h = await this.resources(profile);
        checkCapacity(h, requirement);
        entry.freeAfter = free(h, requirement);
        this.save("releasing");
      }
      signal.throwIfAborted();
      this.save("generating", { admittedFree: free(h, requirement) });
      progress("Memory ready · generating avatar");
      result = await work();
      this.save("generated");
    } catch (e) {
      failure = e;
      this.record.error = String(e.message).slice(0, 1500);
    } finally {
      try {
        if (!(await this.cleanupConfirmed(false, this.record)))
          throw Error(
            "Generation-process cleanup is unconfirmed. Restore is paused until recovery verifies it has exited.",
          );
        progress("Restoring inference models and conversation context");
        await this.restore();
        this.save(failure ? "restored" : "completed", {
          error: failure ? String(failure.message).slice(0, 1500) : null,
        });
      } catch (e) {
        this.save("recovery-required", {
          error: String(e.message).slice(0, 1500),
        });
        failure = Error(
          (failure ? failure.message + ". " : "") +
            "Model restoration needs attention: " +
            e.message,
        );
      } finally {
        this.active = false;
        this.host.finished?.();
        this.onChange(this.status());
      }
    }
    if (failure) throw failure;
    return result;
  }
  async restore() {
    this.save("restoring");
    const errors = [];
    for (const entry of [...this.record.released].reverse()) {
      if (entry.state === "restored") continue;
      try {
        entry.state = "restore-pending";
        this.save("restoring");
        // A shared external generator can retain weights after its queue
        // drains. Recheck the observed footprint before reloading each model.
        const checkMemory = async () => {
          if (!entry.freeBefore || !entry.freeAfter || !this.record.admittedFree) return;
          const before = entry.freeBefore, after = entry.freeAfter;
          const needed = { device: after.device,
            ramBytes: Math.max(0, after.ramBytes - before.ramBytes),
            vramBytes: Math.max(0, after.vramBytes - before.vramBytes) };
          if (!fits(await this.resources(this.record.profile), needed))
            throw Error("Free memory has not recovered. Release retained generator weights and retry recovery.");
        };
        await this.host.restore(entry, checkMemory);
        entry.state = "restored";
        this.save("restoring");
      } catch (e) {
        entry.error = String(e.message).slice(0, 1000);
        entry.state = "recovery-required";
        this.host.failed?.(entry, e);
        errors.push(entry.name + ": " + e.message);
        this.save("restoring");
      }
    }
    if (errors.length) throw Error(errors.join("; "));
    this.record.context =
      "Compatible native cache restored where available; other context rebuilds from saved history. No tool actions were replayed.";
  }
  async recover() {
    if (this.active) throw Error("Avatar generation is still running");
    if (!this.pending()) return this.status();
    if (this.record.invalid)
      throw Error(
        "The handoff receipt is invalid. Review local recovery records before starting models.",
      );
    this.active = true;
    try {
      if (!(await this.cleanupConfirmed(true, this.record)))
        throw Error(
          "The recorded generation process has not been confirmed stopped",
        );
      await this.restore();
      this.save("restored", { error: null });
    } catch (e) {
      this.save("recovery-required", { error: e.message });
      throw e;
    } finally {
      this.active = false;
      this.host.finished?.();
      this.onChange(this.status());
    }
    return this.status();
  }
}
module.exports = { Handoff, fits };
