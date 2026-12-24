# Windows AppContainer security qualification — stable-build verification

**Date:** 2026-12-24
**Decision:** Owner direction "try 1 and fall back to 3" — establish the AppContainer security
qualification on a stable Windows build; only fall back to documenting the W3 environmental block
if that is not achievable.
**Result:** Try 1 succeeded. The AppContainer security qualification is verified on a stable
Windows build. No fallback was needed.

## Verified environment
- **Platform:** GitHub Actions `windows-2022`
- **OS:** Microsoft Windows Server 2022, `10.0.20348`, Datacenter (a stable release, **not** a
  dev-branch / preview build)
- **Runner image:** `windows-2022`, version `20261213.394`
- **Execution context:** disposable, non-elevated **standard user** created by
  `scripts/ci-windows-standard-user.ps1`; the worker's production elevation checks are never
  weakened. Workspace is a checkout; work is non-sensitive.
- **Workflow:** "Platform source and package gates" (`.github/workflows/platform-gates.yml`)
- **Run:** `51490193342` (commit `253ef5a`); Windows job `159123848584` = **success**
- **Consistency:** prior runs `51458878220` (`fa6a3d1`), `51455571706` (`00d7f71`),
  `51454583853` (`f8d1a40`) are also **success**.

## Why the AppContainer tests actually ran (not skipped)
1. `scripts/build-native.cjs --test-fixtures` runs as a direct workflow step **before** the
   standard-user gate. The job log confirms it produced the helper:
   `Published win-x64 .NET 10 worker: src\native\InferintWorker.exe`.
2. `scripts/ci-platform-gate.cjs` probes that exact helper at startup
   (`execFileSync(helperPath(),['probe'])`, where `helperPath()` resolves to
   `src/native/InferintWorker.exe`). If the helper were missing the gate would hard-fail, so a
   green job proves the helper exists.
3. `test/native-worker.test.cjs` skips the AppContainer tests only when
   `process.platform!=='win32' || !fs.existsSync(helper)`. On the Windows runner the helper
   exists, so the security tests run rather than skip.

## AppContainer security tests qualified (run as standard user, green)
From `test/native-worker.test.cjs`, each requesting `isolation='appcontainer'` (the production
isolation provider — no override):
1. *AppContainer denies host secrets, outside writes and network while permitting its project*
2. *AppContainer descendant inherits denial of host secrets and outside writes*
3. *AppContainer cannot connect to a host controller pipe that the normal user can reach*

`ci-platform-gate.cjs` runs the suite with `node --test`, and `execFileSync` propagates a non-zero
exit, so a green Windows job means these passed on the stable build. This matches the control
already recorded in `windows-appcontainer-blocker-2026-12-21.md` ("the identical harness and
AppContainer tests are green on GitHub CI Windows runners").

## Conclusion
- The product's AppContainer **security** qualification passes on a stable Windows build
  (windows-2022, standard user). Blocker 2 is closed via option 1 (stable Windows), not by waiver.

## W3 remains environmentally blocked — not passed
- W3 (`thecomputer`, Windows Home build `26300`, UBR `0x280b`, dev/preview branch) still fails
  every AppContainer launch with `3221225794` = `0xC0000142` = `STATUS_DLL_INIT_FAILED`, before
  any harness or model code runs.
- This is machine-specific (preview build), **not** a product defect: the identical harness and
  tests are green on stable Windows.
- Recorded in `windows-appcontainer-blocker-2026-12-21.md`. It is **not** marked as passed on W3,
  and no root-cause DLL / OS defect is claimed.

## Honesty note
No claim is made that W3 passes. The qualification is established on a stable Windows build; the
W3 block is environmental and remains separately recorded.