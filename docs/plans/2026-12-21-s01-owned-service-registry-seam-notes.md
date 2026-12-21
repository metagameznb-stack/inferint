# UA-S01 stage 1 — owned-service registry (seam map + plan)

## The gap (ledger)
"Discovery vs owned-service distinction and restart-policy persistence are
the gaps." Spec S01: record owned executable, dependencies, health probe,
startup policy, credential reference, restart budget and grant; reuse the
native supervisor. Detailed requirements: owned-service descriptors
(provider, executable fingerprint, argument schema, working directory,
dependency IDs, health probe, credential reference, startup mode, resource
lease, restart budget, grant); discovery never confers stop/restart
authority; safe argument handling (never interpolated shell); persist actual
provider receipt and compare desired/observed; detect dependency cycles;
uninstall only owned matching definitions. Tests: tampered executable,
external service, missing dependency, stale grant.

## Existing contracts (inspected)
- LifecycleService (src/lifecycle/service.cjs): Inferint-itself service
  policy — atomic JSON persistence under store.root/lifecycle/, safe read()
  (symlink/size guards), runnerGrant binds profileHash + executableHash
  (editing invalidates the grant — the stale-grant semantics to generalize).
- managed-runner-process.cjs: endpoint ownership is an OS fact; tracked
  children only. Discovery never confers authority — same principle.
- atomic(file, value) from core.cjs: fsync + rename, 0600.
- Deps C02 (settings transactions) + L01 (correlation) verified-source.

## Smallest vertical slice
`src/lifecycle/registry.cjs` — additive module, no existing behavior touched:
1. Descriptor contract: exact-field validation; args are an ARRAY of bounded
   strings (execFile-style safe handling; a shell string is never accepted as
   the command); probe types closed set; restart budget {max, windowMs}
   bounded; credentialRef is a REFERENCE only (never a secret).
2. Owned vs discovered: register() = owned (grant + authority); discover() =
   recorded for visibility, authority() refuses stop/restart/uninstall.
3. Grant binds descriptor fingerprint + executable hash (runnerGrant
   semantics generalized); expiry supported; stale grant = edited descriptor
   or expired or missing -> control refused.
4. Dependency rules: unknown dependency refused; cycles detected at
   registration (walk the graph, never insert a cycle).
5. Restart budget: restartAllowed checks the persisted counter within the
   window; recordRestart persists — restart policy AND counters survive
   restarts (the ledger gap).
6. Uninstall: owned + valid grant + executable hash MATCHES (tampered
   executable refuses uninstall too).
7. verify(): recompute the executable digest; mismatch = tampered.

Supervisor wiring (native supervisor integration, desired/observed
comparison, provider receipts) is stage 2 — S02 covers probes/recovery.

## Tests (new test/service-registry.test.cjs)
- register persists; a fresh instance reloads (restart policy persists).
- tampered executable: verify refuses; uninstall refuses.
- discovered service: recorded, authority refused for every action.
- missing dependency refused; dependency cycle refused.
- stale grant (edited descriptor / expired) refused; valid grant allowed.
- restart budget enforced + persisted across reload.
- invalid descriptors refused (shell-string args, bad probe, bad budget,
  bad launch mode, unknown field).

## Gate
Focused → adjacent lifecycle suites → full pinned gate:
baseline 1942/1924/0/18, expected +N tests, exit 0.