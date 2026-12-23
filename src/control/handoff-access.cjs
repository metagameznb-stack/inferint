"use strict";
// Authorization only. The host rechecks live process ownership, identity,
// load state and available memory before acting on a candidate.
function supportsRelease(driver) {
  return !!(driver?.restore && driver.verify &&
    (driver.temporaryUnload || (driver.execute && driver.actions?.includes("unload"))));
}
function handoffAccess(connection, model, control, running) {
  const { base, kind } = connection;
  if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(base).hostname))
    return "remote";
  const binding = control?.binding(base, model);
  if (binding?.status === "recovery-required") return "recovery";
  for (const entry of running.values()) {
    if (entry.profile.base === base && entry.child?.pid &&
        entry.child.exitCode === null && entry.child.signalCode === null)
      return "managed";
  }
  if (!supportsRelease(control?.drivers?.[kind])) return "unsupported";
  if (!binding || binding.requestOnly || binding.kind !== kind) return "unauthorized";
  if (control.observations?.get(binding.id)?.online === false) return "unverified";
  return "authorized";
}
module.exports = { handoffAccess, supportsRelease };
