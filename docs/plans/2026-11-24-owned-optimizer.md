# Owned-server Optimize workflow

Historical first increment. The [portfolio extension](2026-11-24-optimization-portfolio.md)
supersedes the thread-only scope below; this document retains the initial design
and qualification limits.

The source app now exposes a reviewed experiment through the resource panel:
choose Chat or Coding, review the plan, run it, and cancel with restoration when
needed. A demonstrated winner is staged; **Apply and verify improvement** is a
separate action which repeats measurement and restores the baseline on failure.
The installer has not been rebuilt by this increment.

## Initial scope

- Windows, one dedicated NVIDIA GPU, directly app-owned llama.cpp b11960 process.
- Dense Qwen3.5 GGUF, full GPU placement, F16 KV, flash attention, one slot,
  explicit 2K–16K context and explicit CPU/batch settings.
- Reasoning disabled, explicit finite prompt-cache budget (0–8192 MiB), context
  checkpoint budget zero. The original launch arguments must be observable and
  match the supervised child. External/adopted processes are not eligible.
- Only generation CPU-thread decreases are proposed. Prompt threads, context,
  placement, quantization, batch sizes and speculative decoding remain fixed.
  Other adapters retain their discovery, staging and manual control support.

This deliberately small search connects the app's existing ownership and settings
transactions to a complete experimental lifecycle. It does not extend automatic
optimization to every setting that can be staged.

## Measurement and recovery

The versioned workload includes a fixed system instruction, prompts, native
template/token hashes, greedy sampling, output budget, context coverage and worker
source hash. It performs one warm-up and six measured requests per phase, and
requires a winning A–B–A comparison to repeat. Native engine timing separates
prefill and decode; first visible output is measured at the client. Both controls,
latency, prefill, output agreement and additional quality checks gate staging.
No response text or token arrays are written into the diagnostic ledger.

Capacity checks use half and near-full usable context at three identifier depths,
with concurrency fixed at one. Quality checks include exact arithmetic, identifier
and JSON replies; Coding additionally checks a simple function response. These
are synthetic assistance checks, not broad correctness or coding-agent certification.

An experiment saves the starting profile, model/engine/hardware fingerprints,
conversation checkpoint and durable phase record before mutation. Restarts use
the app supervisor's existing settings transaction, followed by independent PID,
argument, endpoint and effective-value readback. The original argument order and
profile overrides are restored. The timing reservation blocks competing app
operations; a fenced durable claim prevents another coordinator taking ownership.

Cancellation and normal app shutdown wait for restoration. After a crash, process
ownership is lost: the saved profile is reconciled, autostart is disabled and the
UI requires manual inspection/re-authorization. An external profile edit is not
overwritten. A lost claim or unverified restoration leaves a recovery hold.

## Resource bounds

Calibration fingerprints the model, executable and local runtime DLL/dependency
closure. It requires native model/KV/compute/output/recurrent allocation terms and
loading, decode and context observations. Observed peaks alone are insufficient.
The estimate includes load staging, compute/recurrent overlap, analytic F16 KV,
whole-pool residual use, finite prompt cache, thread stacks and uncertainty.
It takes no WDDM process-residency credit.

The resulting envelope is explicitly estimated, expires after 24 hours, and is
limited to the exact configuration with non-growing thread counts. Changed
context, batch, precision, placement, model, engine, driver, hardware or policy
invalidates reuse. A live watchdog checks physical RAM/VRAM reserves, temperature,
telemetry age and hardware identity; missing data or pressure stops testing.

Only a separately reproduced apply writes a workload-scoped last-known-good
record. An inconclusive, cancelled, failed or merely staged experiment does not.

## Validation entry points

`scripts/qualify-owned-optimizer.cjs --run` launches an isolated supervised Qwen4B
server on port 19083 and saves private app data and logs under
`.cache/owned-optimizer/`. It refuses an occupied test port and stops only its own
children. `--small` selects the existing Qwen0.8B artifact; `--probe-quality`
compares synthetic template/quality behavior without running optimization.

Unit and integration checks cover workload/native timing validation, calibration
invalidation, watchdog pressure, repeated comparisons, cancellation/restoration,
claim fencing, restart reconciliation, apply reproduction/rollback, owned-process
authority and the renderer's review/run/cancel/apply flow. Live results are
recorded separately from deterministic fixtures; a fixture gain is not a hardware
performance claim.
