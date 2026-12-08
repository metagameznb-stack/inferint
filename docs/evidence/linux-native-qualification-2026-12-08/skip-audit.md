# 22 Linux platform-skip audit — native verification
Date: 2026-12-07 | Host: Strix Halo native Ubuntu 24.04 (NOT WSL) | Repo: metagameznb-stack/inferint @ main (0.54.4 baseline)

## Method
Ran the six skip-bearing test files natively with TAP reporter; extracted every SKIP.
Count matches docs/plans/2026-12-04-windows-linux-parity.md §3 table exactly (22/22).

## Audit result: skip inventory == plan's mapping table (no drift)

| Plan category | Plan count | Verified count | Tests |
|---|---|---|---|
| Native worker tests | 13 | 13 | native-worker.test.cjs (real child launch, AppContainer denial x3, descendant kill, malformed limits, MAX_PATH receipts, controller death, memory/process quotas, pipe denial, hard-link/junction scope checks, owner-token handoff, approved 10-min deadline) |
| Isolated executor tests | 3 | 3 | executor.test.cjs (network-denied bypass, instruction-only skills, isolated patch containment) |
| Native settings process tests | 2 | 2 | native-settings-process.test.cjs (Strata owned-child restart+rollback, declared-adapter generic restart) |
| Settings runtime ownership tests | 2 | 2 | settings-runtime.test.cjs (owned-process settings commit, foreign endpoint rejection) |
| Native project batch reader | 1 | 1 | project-code.test.cjs (Windows batch reader exclusions/bounds) |
| Alpha launcher lifecycle | 1 | 1 | alpha-packaging.test.cjs (unrendered launcher exits before profile creation) |

## Plan-mandated Linux evidence per category (from parity plan §3)
- Native worker 13 -> P3/P4: secure files, identity, IPC denial, long-path equivalents on Linux.
  NOTE: several are Windows-mechanism-specific (AppContainer, named pipes, SID handoff, MAX_PATH);
  plan says require the *guarantee* + native evidence, not literal Windows impls.
- Isolated executor 3 -> P4: real isolated coding, network denial, instruction-only skills, validated patch return.
- Native settings process 2 -> P7: owned Linux Strata/generic child restart, native readback, failed-start rollback.
- Settings runtime ownership 2 -> P7: Linux PID/start-time/listener evidence, model mismatch, foreign-process rejection.
- Project batch reader 1 -> P4: Linux descriptor-relative indexing with exclusions and bounds.
- Alpha launcher 1 -> P1/P9: Linux launcher stops safely before creating data if no UI rendered.

## Bonus native evidence (beyond CI)
- 3 Linux-only native-worker-parity tests (Windows-op refusal, cgroup v2 limits + memory exhaustion kills group, supervisor-kill descendant cleanup) RAN AND PASSED on this host — they are gated on nativePlatform() and the worker was built here. CI never had real hardware; this host now has.
- Full suite: 1568 tests / 1546 pass / 0 fail / 22 skip — identical to CI ubuntu-24.04 numbers, on physical hardware.

## Gaps this audit does NOT close
- The 22 skips remain skipped until P4/P7 Linux providers land (that's implementation work, not evidence gathering).
- P1 alpha-launcher skip needs the packaged Linux launcher exercised headless-safe-stop; candidate for headless grind.
