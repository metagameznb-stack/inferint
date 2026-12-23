# Item 2 — guided-install surface audit + step-1 live verification

Date: 2026-12-23 · Follows the #3 admission probe (`2026-12-23-item2-realrunner-admission.md`).

## Audit: the guided-install/upgrade surface (item 2 steps 1, 6) is built

- **Step 1 — runtime installer** (`src/deployment/setup-runtime.cjs`): pinned llama.cpp
  `b11960`, per-platform pins, HTTPS download with size + SHA-256 + tree-hash verify,
  temp→rename (atomic, preserves the existing folder on verify failure), 256 MiB disk-headroom
  guard, cancel, and a reuse path. Wired through `setup-install-runtime` (confirm dialog,
  cancel, progress) and receipted via `recordInstall` (slice `a95592e`).
- **Step 6 — Linux systemd user services** (`src/lifecycle/linux.cjs`): writes/inspects/removes
  only this profile's owned unit (marker ownership, mode/uid checks, foreign-override and
  drop-in refusal, linger required-for-boot without ever changing account-wide policy,
  temp→rename unit write). Wired into `LifecycleService.prepare/apply` (the startup-review
  surface) with the native supervisor (`src/native/InferintSupervisor`, built).
- Supporting guided flow already present: `setup-model.cjs` (model install), `setup-launch.cjs`
  (port plan + verified test-reply launch), setup UI, and the packaged `release-journey.cjs`
  acceptance. Source tests in the gate: `setup-runtime.test.cjs`, `lifecycle-linux.test.cjs`
  (injected fake `execute` — never real systemctl), `lifecycle-supervisor.test.cjs`,
  `setup-launch.test.cjs`, `setup-model.test.cjs`.

## Step-1 live verification (this machine, this revision)

Ran the opt-in live harness `test/setup-runtime-live.cjs --download` (disposable tmp root,
no systemd, no installed-app mutation):

- linux archive `llama-b11960-bin-ubuntu-x64.tar.gz` (22686210 bytes): verified, extracted,
  reused; native `llama-server --version` matched `/11960/`.
- win32 archive `llama-b11960-bin-win-cpu-x64.zip` (24407745 bytes): verified, extracted, reused.
- Interrupted-download path rejects; reuse path returns the same executable; tmp root removed.
- Exit 0.

So the guided runtime installer is **live-verified on Linux** (download→verify→extract→reuse
+ native version), on top of its source tests.

## Remaining (qualified-target only)

- **Step 6 live systemd**: the live path runs real `systemctl --user`; not run here (system
  change, owner-sensitive). Source-verified only.
- **Full crash→respawn acceptance**: rides the guided-install/calibration surface on a
  qualified target (dedicated GPU + dense Qwen3.5; portfolio path Windows-only) — see the
  #3 admission probe. Held on this unified-memory Linux box by design.

No code changed; no release/publish.