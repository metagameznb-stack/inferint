'use strict';
const os = require('node:os');

// Memory telemetry + pressure-aware sharing for the runtime's model hogs.
//
// This never changes a model's output. It only observes system RAM and, under
// real memory pressure, releases the *lowest-priority idle* model lease so a
// more important workload can load. Busy/active models are never evicted.
//
// Priority (evict first -> last): sprite/image generation, memory embeddings,
// speech, vision, then the chat model (what a user is actively waiting on).

function systemMemory(host) {
  const total = host.totalmem(), free = host.freemem();
  const used = Math.max(0, total - free);
  return { totalBytes: total, freeBytes: free, usedBytes: used, usedPercent: total > 0 ? used / total : 0 };
}

class MemoryBudget {
  constructor({ modelIdle, host = os, floorPercent = 0.1, criticalPercent = 0.05, sampleIntervalMs = 5000, cooldownMs = 30000,
    enabled = true, onEvict = () => {}, onPressure = () => {}, setTimer = setTimeout, clearTimer = clearTimeout,
    now = () => Date.now() } = {}) {
    if (!Number.isFinite(floorPercent) || floorPercent < 0 || floorPercent >= 1) throw Error('Invalid memory floor');
    if (!Number.isFinite(criticalPercent) || criticalPercent < 0 || criticalPercent >= 1) throw Error('Invalid critical memory floor');
    if (!Number.isSafeInteger(sampleIntervalMs) || sampleIntervalMs < 250) throw Error('Invalid sample interval');
    if (!Number.isSafeInteger(cooldownMs) || cooldownMs < 0) throw Error('Invalid eviction cooldown');
    Object.assign(this, { modelIdle, host, floorPercent, criticalPercent, sampleIntervalMs, cooldownMs, enabled, onEvict, onPressure, setTimer, clearTimer, now });
    this.lastSample = null; this.evictions = 0; this.lastEvictAt = null; this.pressure = false; this.timer = null;
  }
  floorBytes() { return Math.floor(this.host.totalmem() * this.floorPercent); }
  criticalBytes() { return Math.floor(this.host.totalmem() * this.criticalPercent); }
  // Live memory snapshot for user-facing idle/pressure notices: how much RAM is
  // free, the safety floor (pressure) and the OOM-risk floor (critical). Read
  // fresh at call time so an idle prompt always reflects current resource state.
  context() {
    const totalBytes = this.host.totalmem(), freeBytes = this.host.freemem();
    const floorBytes = this.floorBytes(), criticalBytes = this.criticalBytes();
    return { freeBytes, totalBytes, floorBytes, criticalBytes, floorPercent: this.floorPercent,
      criticalPercent: this.criticalPercent, pressure: freeBytes < floorBytes, critical: freeBytes < criticalBytes, at: this.now() };
  }
  sample() {
    const system = systemMemory(this.host);
    const floorBytes = this.floorBytes();
    const pressure = system.freeBytes < floorBytes;
    this.lastSample = { at: this.now(), system, floorBytes, pressure, hogs: this.modelIdle?.status?.() ?? [] };
    return this.lastSample;
  }
  // One observation tick: record the sample, notify pressure transitions, and
  // (only under pressure, past the cooldown) release the lowest-priority idle
  // model. Returns the sample. Safe to call directly from tests.
  tick() {
    const s = this.sample();
    const onset = s.pressure && !this.pressure, clear = !s.pressure && this.pressure;
    this.pressure = s.pressure;
    if (onset || clear) this.onPressure({ pressure: s.pressure, freeBytes: s.system.freeBytes, floorBytes: s.floorBytes, at: s.at });
    if (!s.pressure || !this.enabled) return s;
    if (this.lastEvictAt !== null && this.now() - this.lastEvictAt < this.cooldownMs) return s;
    const evicted = this.modelIdle?.evictLowestPriority?.() ?? null;
    if (evicted) { this.evictions++; this.lastEvictAt = this.now(); this.onEvict({ ...evicted, at: this.now(), freeBytes: s.system.freeBytes }); }
    return s;
  }
  status() {
    return { enabled: this.enabled, floorPercent: this.floorPercent, floorBytes: this.floorBytes(),
      criticalPercent: this.criticalPercent, criticalBytes: this.criticalBytes(),
      sampleIntervalMs: this.sampleIntervalMs, cooldownMs: this.cooldownMs, evictions: this.evictions,
      pressure: this.pressure, running: !!this.timer, lastSample: this.lastSample };
  }
  start() {
    if (this.timer || !this.enabled) return this;
    this.timer = this.setTimer(() => { try { this.tick(); } catch {} }, this.sampleIntervalMs);
    this.timer?.unref?.();
    return this;
  }
  stop() { if (this.timer) { this.clearTimer(this.timer); this.timer = null; } return this; }
}
module.exports = { MemoryBudget, systemMemory };