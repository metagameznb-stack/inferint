'use strict';
// Master doc item 2 (full source lifecycle), step 2: desired/observed
// reconciliation for owned runner services. Compares persisted intent
// (profile.desiredRunning) against the owned-service registry (ownership,
// grant, executable binding, persisted restart budget) and what the app
// actually tracks, and reports bounded drift.
//
// Reconciliation never starts, stops or restarts anything itself: every
// verdict carries an action, and acting stays with the existing authorities
// (the recovery gate, preflight admission, user-initiated control).
// Discovered (unowned) services remain visibility only — never authority.
//
// Verdicts: in-sync | missing | unexpected | tampered | stale-grant |
//           budget-exhausted | unhealthy | stopped | not-adopted | discovered
// Actions:  none | recover | stop | review | hold | legacy
function reconcile({ profiles, runnerServices, observed = {}, now = Date.now }) {
  if (!Array.isArray(profiles)) throw Error('Invalid profiles');
  if (!runnerServices || !runnerServices.registry)
    throw Error('Invalid runner service registry');
  const registry = runnerServices.registry;
  const isRunning =
    typeof observed.isRunning === 'function' ? observed.isRunning : () => false;
  const health =
    typeof observed.health === 'function' ? observed.health : () => 'unknown';
  const services = [];
  for (const profile of profiles) {
    if (!profile || typeof profile.id !== 'string' || !profile.id.trim())
      continue;
    const id = profile.id.trim();
    const serviceId = 'runner:' + id;
    const row = { serviceId, profileId: id };
    const entry = registry.get(serviceId);
    if (!entry) {
      services.push({
        ...row,
        verdict: 'not-adopted',
        action: 'legacy',
        reason: 'Not adopted; existing start/recovery behaviour governs.',
      });
      continue;
    }
    if (!entry.owned) {
      services.push({
        ...row,
        verdict: 'discovered',
        action: 'none',
        reason: 'Discovered service confers no authority.',
      });
      continue;
    }
    if (!registry.grantValid(entry, entry.grant)) {
      services.push({
        ...row,
        verdict: 'stale-grant',
        action: 'review',
        reason: 'Grant no longer binds the reviewed definition.',
      });
      continue;
    }
    try {
      registry.verify(serviceId);
    } catch (e) {
      services.push({
        ...row,
        verdict: 'tampered',
        action: 'review',
        reason: String(e.message).slice(0, 200),
      });
      continue;
    }
    const desired = profile.desiredRunning === true;
    const observedRunning = isRunning(id) === true;
    if (desired && observedRunning) {
      if (health(serviceId) === 'down') {
        services.push({
          ...row,
          verdict: 'unhealthy',
          action: 'review',
          reason: 'Running but the health probe fails.',
        });
      } else {
        services.push({ ...row, verdict: 'in-sync', action: 'none' });
      }
      continue;
    }
    if (desired && !observedRunning) {
      if (profile.recover === false) {
        services.push({
          ...row,
          verdict: 'missing',
          action: 'hold',
          reason: 'Recovery is disabled for this profile.',
        });
        continue;
      }
      if (!registry.restartAllowed(serviceId, entry.grant)) {
        services.push({
          ...row,
          verdict: 'budget-exhausted',
          action: 'hold',
          reason: 'Persisted restart budget is exhausted for this window.',
        });
        continue;
      }
      services.push({
        ...row,
        verdict: 'missing',
        action: 'recover',
        reason:
          'Desired running but not observed; recovery stays behind the existing gated path.',
      });
      continue;
    }
    if (!desired && observedRunning) {
      services.push({
        ...row,
        verdict: 'unexpected',
        action: 'stop',
        reason:
          'Owned service running without desired state; stop authority requires the valid grant above.',
      });
      continue;
    }
    services.push({ ...row, verdict: 'stopped', action: 'none' });
  }
  return { at: now(), services };
}

module.exports = { reconcile };