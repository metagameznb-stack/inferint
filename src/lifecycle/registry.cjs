'use strict';
// UA-S01 stage 1: owned-service registry. Records owned executables with a
// fingerprint, a safe argument list (never interpolated shell), dependencies,
// a health probe, a credential REFERENCE (never a secret), a launch mode and
// a restart budget. A grant binds the descriptor fingerprint and the
// executable bytes — editing either invalidates it (the runnerGrant
// semantics generalized). Externally discovered services are recorded for
// visibility only: discovery never confers stop/restart/uninstall authority.
// Restart policy and restart counters persist across restarts.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { atomic } = require('../core.cjs');

const LAUNCH_MODES = Object.freeze(['manual', 'boot', 'on-demand']);
const PROBE_TYPES = Object.freeze(['http', 'process', 'port']);
const MAX_SERVICES = 64;
const MAX_FILE = 1024 * 1024;

const text = (value, label, max) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    throw Error('Invalid ' + label);
  return value;
};
const boundedInt = (value, label, min, max) => {
  if (!Number.isSafeInteger(value) || value < min || value > max)
    throw Error('Invalid ' + label);
  return value;
};
const digest = (file) =>
  crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const fingerprint = (value) =>
  crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');

function validateDescriptor(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d))
    throw Error('Invalid service descriptor');
  const allowed = new Set([
    'serviceId',
    'provider',
    'executable',
    'args',
    'cwd',
    'dependsOn',
    'healthProbe',
    'credentialRef',
    'launchMode',
    'restartBudget',
  ]);
  for (const key of Object.keys(d))
    if (!allowed.has(key)) throw Error('Unknown descriptor field: ' + key);
  if (!Array.isArray(d.args) || d.args.length > 64)
    throw Error('Invalid args: a bounded array of strings is required; shell strings are never accepted');
  for (const arg of d.args)
    if (typeof arg !== 'string' || arg.length > 4096)
      throw Error('Invalid arg entry');
  if (!Array.isArray(d.dependsOn) || d.dependsOn.some((x) => typeof x !== 'string' || !x.trim() || x.length > 128))
    throw Error('Invalid dependsOn');
  if (!d.healthProbe || typeof d.healthProbe !== 'object')
    throw Error('Invalid health probe');
  if (!PROBE_TYPES.includes(d.healthProbe.type))
    throw Error('Invalid probe type');
  if (!LAUNCH_MODES.includes(d.launchMode))
    throw Error('Invalid launch mode');
  if (!d.restartBudget || typeof d.restartBudget !== 'object')
    throw Error('Invalid restart budget');
  return {
    serviceId: text(d.serviceId, 'service id', 128),
    provider: text(d.provider, 'provider', 128),
    executable: text(d.executable, 'executable path', 1024),
    args: [...d.args],
    cwd: text(d.cwd, 'working directory', 1024),
    dependsOn: [...new Set(d.dependsOn)],
    healthProbe: {
      type: d.healthProbe.type,
      target: text(d.healthProbe.target, 'probe target', 1024),
      timeoutMs: boundedInt(d.healthProbe.timeoutMs, 'probe timeout', 1, 300000),
    },
    credentialRef:
      d.credentialRef === undefined || d.credentialRef === null
        ? null
        : text(d.credentialRef, 'credential reference', 256),
    launchMode: d.launchMode,
    restartBudget: {
      max: boundedInt(d.restartBudget.max, 'restart budget max', 0, 1000),
      windowMs: boundedInt(d.restartBudget.windowMs, 'restart window', 1, 30 * 24 * 3600 * 1000),
    },
  };
}

// A grant binds the complete descriptor and the executable bytes; editing
// either, or letting it expire, invalidates it (runnerGrant semantics).
function serviceGrant(descriptor, executableHash, {now = Date.now, expiresAt} = {}) {
  return {
    id: crypto.randomUUID(),
    descriptorHash: fingerprint(descriptor),
    executableHash: executableHash || null,
    issuedAt: now(),
    ...(expiresAt === undefined ? {} : {expiresAt}),
  };
}

class ServiceRegistry {
  constructor({ root, now = Date.now } = {}) {
    Object.assign(this, { root, now });
    this.file = path.join(root, 'services.json');
    this.entries = new Map();
    this.load();
  }
  load() {
    if (!fs.existsSync(this.file)) return;
    const stat = fs.lstatSync(this.file);
    if (stat.isSymbolicLink() || stat.size > MAX_FILE)
      throw Error('Service registry needs inspection');
    const value = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    for (const entry of value.entries || []) {
      if (!entry || !entry.descriptor) throw Error('Corrupt service registry entry');
      this.entries.set(entry.descriptor.serviceId, entry);
    }
  }
  save() {
    atomic(this.file, { version: 1, entries: [...this.entries.values()] });
  }
  get(serviceId) {
    return this.entries.get(serviceId) || null;
  }
  // Owned registration: grant-bound, dependency-checked, cycle-free.
  register(descriptor, { grant = null, executableHash = null } = {}) {
    const d = validateDescriptor(descriptor);
    if (!this.entries.has(d.serviceId) && this.entries.size >= MAX_SERVICES)
      throw Error('Service registry is full');
    for (const dep of d.dependsOn)
      if (dep !== d.serviceId && !this.entries.has(dep))
        throw Error('Unknown dependency: ' + dep);
    if (this.createsCycle(d.serviceId, d.dependsOn))
      throw Error('Dependency cycle refused: ' + d.serviceId);
    const existing = this.entries.get(d.serviceId);
    this.entries.set(d.serviceId, {
      descriptor: d,
      owned: true,
      grant,
      executableHash: executableHash || (existing && existing.executableHash) || null,
      restarts: existing && existing.owned ? existing.restarts : [],
      registeredAt: existing && existing.owned ? existing.registeredAt : this.now(),
    });
    this.save();
    return { serviceId: d.serviceId, owned: true };
  }
  // Externally discovered service: recorded for visibility, never authority.
  discover(descriptor) {
    const d = validateDescriptor(descriptor);
    const existing = this.entries.get(d.serviceId);
    this.entries.set(d.serviceId, {
      descriptor: d,
      owned: false,
      grant: null,
      executableHash: null,
      restarts: [],
      discoveredAt: this.now(),
    });
    this.save();
    return { serviceId: d.serviceId, owned: false };
  }
  createsCycle(serviceId, dependsOn) {
    const seen = new Set();
    const walk = (id) => {
      if (id === serviceId) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      const entry = this.entries.get(id);
      return entry ? entry.descriptor.dependsOn.some(walk) : false;
    };
    return dependsOn.some(walk);
  }
  // Tamper check: recompute the executable digest against the recorded hash.
  verify(serviceId, { executableDigest = digest } = {}) {
    const entry = this.entries.get(serviceId);
    if (!entry) throw Error('Unknown service: ' + serviceId);
    const actual = executableDigest(entry.descriptor.executable);
    const matches = !entry.executableHash || actual === entry.executableHash;
    if (entry.executableHash && !matches)
      throw Error('Executable tampered: ' + serviceId);
    return { serviceId, sha256: actual, matches };
  }
  grantValid(entry, grant) {
    if (!grant || typeof grant !== 'object') return false;
    if (grant.descriptorHash !== fingerprint(entry.descriptor)) return false;
    if (entry.executableHash && grant.executableHash !== entry.executableHash)
      return false;
    if (grant.expiresAt !== undefined && this.now() >= grant.expiresAt)
      return false;
    return true;
  }
  // Stop/restart/uninstall authority: owned services with a valid grant
  // only. Discovered services are never authoritative.
  authority(serviceId, grant, action = 'control') {
    const entry = this.entries.get(serviceId);
    if (!entry) throw Error('Unknown service: ' + serviceId);
    if (!entry.owned)
      throw Error('Discovered service confers no ' + action + ' authority');
    if (!this.grantValid(entry, grant))
      throw Error('Stale or missing grant for ' + action + ' of ' + serviceId);
    return true;
  }
  restartAllowed(serviceId, grant) {
    const entry = this.entries.get(serviceId);
    this.authority(serviceId, grant, 'restart');
    const now = this.now();
    const recent = (entry.restarts || []).filter(
      (t) => now - t < entry.descriptor.restartBudget.windowMs,
    );
    return recent.length < entry.descriptor.restartBudget.max;
  }
  recordRestart(serviceId) {
    const entry = this.entries.get(serviceId);
    if (!entry) throw Error('Unknown service: ' + serviceId);
    const now = this.now();
    entry.restarts = (entry.restarts || []).filter(
      (t) => now - t < entry.descriptor.restartBudget.windowMs,
    );
    entry.restarts.push(now);
    this.save();
  }
  // Uninstall only owned matching definitions: owned + valid grant + the
  // executable still matches its recorded hash (a tampered executable is
  // refused too — it is no longer the reviewed definition).
  uninstall(serviceId, { grant, executableDigest = digest } = {}) {
    const entry = this.entries.get(serviceId);
    if (!entry) throw Error('Unknown service: ' + serviceId);
    this.authority(serviceId, grant, 'uninstall');
    const actual = executableDigest(entry.descriptor.executable);
    if (entry.executableHash && actual !== entry.executableHash)
      throw Error('Refusing to uninstall a definition whose executable changed');
    this.entries.delete(serviceId);
    this.save();
    return { uninstalled: serviceId, owned: true };
  }
}

module.exports = { ServiceRegistry, serviceGrant, validateDescriptor, LAUNCH_MODES, PROBE_TYPES };