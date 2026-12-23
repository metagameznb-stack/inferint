'use strict';
// Master doc item 2 (full source lifecycle), step 5: wire the owned-service
// registry (./registry.cjs) into the production runner lifecycle. Named
// consumer: src/main.cjs spawnRunner + crash-recovery path. The failing use
// case this closes: crash recovery is budgeted only by the in-memory attempts
// counter and nothing records durably which executables Inferint owns — so a
// crash-looping runner gets a fresh restart budget on every app restart and a
// changed executable is never noticed. Ownership facts stay with the OS
// (./managed-runner-process.cjs) and process control stays in main.cjs.
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { ServiceRegistry, serviceGrant } = require('./registry.cjs');
const { ReceiptStore } = require('./receipts.cjs');

// Mirrors the existing in-memory recovery gate (attempts < 2) but persists
// across app restarts: at most two automatic recoveries per window per runner.
const RECOVERY_BUDGET = Object.freeze({ max: 2, windowMs: 10 * 60 * 1000 });

const fileDigest = (file) =>
  crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// Profile -> registry descriptor. Never carries secrets (credentialRef stays
// null; profile environment/keys are never copied) and args stay a bounded
// array of strings (shell strings are never accepted).
function descriptorForProfile(profile) {
  if (!profile || typeof profile !== 'object')
    throw Error('Invalid runner profile');
  const id = typeof profile.id === 'string' ? profile.id.trim() : '';
  if (!id || id.length > 120) throw Error('Invalid runner profile id');
  const command = typeof profile.command === 'string' ? profile.command : '';
  if (!command.trim() || command.length > 1024)
    throw Error('Runner executable required');
  const base = typeof profile.base === 'string' ? profile.base.trim() : '';
  return {
    serviceId: 'runner:' + id,
    provider:
      typeof profile.runnerKind === 'string' && profile.runnerKind.trim()
        ? profile.runnerKind.trim()
        : 'inference',
    executable: command,
    args: Array.isArray(profile.args) ? profile.args.map((a) => String(a)) : [],
    cwd:
      typeof profile.cwd === 'string' && profile.cwd.trim()
        ? profile.cwd
        : path.dirname(command),
    dependsOn: [],
    healthProbe: base
      ? { type: 'http', target: base, timeoutMs: 2500 }
      : { type: 'process', target: command, timeoutMs: 2500 },
    credentialRef: null,
    launchMode: 'manual',
    restartBudget: { ...RECOVERY_BUDGET },
  };
}

class RunnerServiceRegistry {
  constructor({ root, now = Date.now } = {}) {
    this.registry = new ServiceRegistry({ root, now });
    this.now = now;
    // Durable, verifiable operation history (master doc item 2). Best-effort:
    // a receipts failure never blocks a lifecycle operation, same posture as
    // the registry itself.
    try {
      this.receipts = new ReceiptStore({ root, now });
    } catch {
      this.receipts = null;
    }
  }

  // Best-effort receipt recording; never throws into the caller.
  receipt(operation, profile, outcome, reason) {
    if (!this.receipts) return;
    try {
      const id =
        profile && typeof profile.id === 'string' ? profile.id.trim() : '';
      const entry = id ? this.registry.get('runner:' + id) : null;
      this.receipts.record({
        operation,
        serviceId: 'runner:' + (id || 'unknown'),
        provider: entry?.descriptor?.provider || '',
        executableHash: entry?.executableHash || null,
        descriptorHash: entry?.grant?.descriptorHash || null,
        outcome,
        reason,
      });
    } catch {
      // Receipts are history, never a gate.
    }
  }

  // Owned adoption at spawn: the grant binds the current descriptor and the
  // current executable bytes. Re-adoption (restart, upgrade) rebinds; restart
  // counters survive (registry semantics).
  adopt(profile) {
    const descriptor = descriptorForProfile(profile);
    const executableHash = fileDigest(descriptor.executable);
    const grant = serviceGrant(descriptor, executableHash, { now: this.now });
    this.registry.register(descriptor, { grant, executableHash });
    this.receipt('adopt', profile, 'owned', 'Adopted at spawn; grant binds reviewed bytes.');
    return { serviceId: descriptor.serviceId };
  }

  // Automatic-recovery gate. A profile that was never adopted (or a registry
  // that is not running) keeps the legacy in-memory behaviour; adopted
  // services require the executable to still match the reviewed bytes and the
  // persisted restart budget to hold.
  recoveryVerdict(profile) {
    const id =
      profile && typeof profile.id === 'string' ? profile.id.trim() : '';
    const entry = id ? this.registry.get('runner:' + id) : null;
    if (!entry) return { allowed: true, reason: 'not-adopted' };
    if (!entry.owned) {
      this.receipt('recovery', profile, 'refused', 'not-owned');
      return { allowed: false, reason: 'not-owned' };
    }
    if (!this.registry.grantValid(entry, entry.grant)) {
      this.receipt('recovery', profile, 'refused', 'stale-grant');
      return { allowed: false, reason: 'stale-grant' };
    }
    try {
      this.registry.verify(entry.descriptor.serviceId);
    } catch (e) {
      this.receipt('recovery', profile, 'refused', 'executable-changed');
      return {
        allowed: false,
        reason: 'executable-changed',
        detail: String(e.message).slice(0, 200),
      };
    }
    if (!this.registry.restartAllowed(entry.descriptor.serviceId, entry.grant)) {
      this.receipt('recovery', profile, 'refused', 'restart-budget-exhausted');
      return { allowed: false, reason: 'restart-budget-exhausted' };
    }
    this.receipt('recovery', profile, 'allowed', 'Registry gate holds; recovery proceeds.');
    return { allowed: true, reason: 'ok' };
  }

  recordRecovery(profile) {
    const id =
      profile && typeof profile.id === 'string' ? profile.id.trim() : '';
    const serviceId = 'runner:' + id;
    const entry = this.registry.get(serviceId);
    if (!entry || !entry.owned) return { recorded: false, reason: 'not-owned' };
    this.registry.recordRestart(serviceId);
    this.receipt('restart', profile, 'recorded', 'Gated recovery restart recorded.');
    return { recorded: true, serviceId };
  }

  // Runtime install receipt: records a verified runtime installation (or a
  // reuse of an existing verified install) into the same durable history.
  // Best-effort; a receipts failure never blocks or alters the install.
  // Cancellation is not a state change and is not recorded.
  recordInstall(plan, result) {
    if (!this.receipts) return;
    if (!result || result.cancelled) return;
    try {
      this.receipts.record({
        operation: 'install-runtime',
        serviceId: 'runtime:llama.cpp',
        provider: 'llama.cpp',
        executableHash: plan && plan.sha256,
        descriptorHash: null,
        outcome: result.reused ? 'reused' : 'installed',
        reason:
          'llama.cpp ' +
          ((plan && plan.version) || '?') +
          (result.reused ? ' (reused verified install)' : '') +
          ((plan && plan.location) ? ' at ' + plan.location : ''),
      });
    } catch {
      // Receipts are history, never a gate.
    }
  }
}

module.exports = { RunnerServiceRegistry, descriptorForProfile, RECOVERY_BUDGET };