# Runner setting contract — Inferint 0.2.0

## Use

Open **Managed runners**, save a launch profile with the appropriate adapter, and start it through Inferint. Then select **Settings & safe restart**.

1. Inspect runtime observations, configured values, inferred defaults, and explicit user overrides separately.
2. Check only the fields to change. Unknown settings remain visible and read-only.
3. Review changes and hardware caveats.
4. Confirm **Apply and restart**. Inferint verifies process ownership and rejects stale previews or active requests before stopping anything.
5. Follow the transaction record through archive, stop, install, launch, verification, and commit. Failure initiates verified rollback.

Merely connecting to the already-running Strata server does not grant restart rights. A Strata managed profile requires a Python executable plus the server's launch arguments, including an absolute `--config` path. Saving it copies that configuration into Inferint's `runner-configs` folder. Keep the source runner's absolute model/tokenizer/library paths intact. Choose an unused local endpoint/port before starting another runner; loading two large models at once requires sufficient memory.

## Schema

`src/runner-settings.cjs` contains `inferint-runner-schema/1`:

- stable, runner-independent IDs;
- type and editor validation policy/range;
- observed `current`, observed `configured`, `inferredDefault`, and `userOverride` values;
- source paths and `provenance`;
- actual runner version when reported, otherwise null;
- restart scope, resource estimate/confidence, and validation rule.

Strata fields: context tokens, parallel slots, and INT8/K8V4/Q4 KV format. llama.cpp fields: total context, parallel slots, CPU generation threads, key/value KV types, and flash attention. Other CLI flags are retained untouched and represented as unknown, read-only fields. This is a curated adapter schema, not a complete import of every possible runner flag.

Ranges are conservative Inferint editor policy, not a claim about every runner build's maximum. Reference defaults are explicitly inferred rather than presented as observed. Memory descriptions are qualitative where no architecture/buffer geometry is available; `bytes: null` means unknown, never zero. Runtime changes are not reported as observed when the API does not expose that value.

## Transaction

Preview produces an expiring, main-process-held plan and a revision covering the profile's command, argument list, overrides, and exact configuration bytes. Apply rechecks that revision, ownership, model baseline, and activity. A per-runner lock suspends ordinary crash recovery while apply/rollback is active.

A journal under `settings-transactions` archives the old profile and exact config bytes before any stop. Only a private Strata config is writable. Arguments for llama.cpp are changed in the candidate profile, preserving unrelated flags and removing duplicate aliases for edited settings.

Readiness requires all of:
- the endpoint's listening PID belongs to the currently owned process tree;
- `/health` reports ready/ok and not unloaded;
- `/v1/models` includes the baseline model IDs;
- requested settings match runtime observations when the runner exposes them.

Unobservable values are labeled `configuration-and-startup-only` in verification results. Model identity means runner-reported IDs, not a cryptographic hash of loaded weights. Verification is bounded (default 180 seconds).

On failure: stop candidate, restore archived config/profile, relaunch previous configuration, verify health and model, then mark `rolled-back`. If rollback cannot be verified, disable automatic recovery and mark `rollback-failed` for intervention. An outside edit is never overwritten by rollback.

On application restart: interrupted journals are reconciled before automatic runner startup. The old config is restored only if the current bytes still match the old or candidate version. Lost process ownership is not inferred from a remembered PID. Such profiles are marked `recovery-required`, with automatic startup disabled until manual inspection.

## Validation

23 tests passed, including real lightweight child-process tests for commit, startup crash, incorrect model, endpoint belonging to another process, private-config isolation, interrupted apply, external config edits, stale/expired preview, per-runner serialization, and failed rollback. Desktop settings UI rendered seven settings rows with no console errors.

The heavyweight Strata model was not restarted by these tests. Its local configuration was only read; Strata mutation/restore is covered using private fixture configs. Windows endpoint ownership is implemented using netstat and, when necessary, parent-process metadata; inability to establish ownership fails closed. Other operating systems need equivalent ownership probes before transactional apply can be enabled.

## Reference sources

- llama.cpp generated server arguments: https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md
- Installed Strata 0.1.45 source and setup contracts: `E:/Strata-app/setup.py`, `E:/Strata-app/serve/server.py`, `E:/Strata-app/docs/DETAILS.md`.
