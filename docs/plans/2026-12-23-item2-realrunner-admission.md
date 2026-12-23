# Item 2 — #3 real-runner full-loop acceptance (investigation receipt)

Date: 2026-12-23 · Owner ruling: "run 3" (full crash→respawn loop with a real runner)

## What was run

Decisive admission probe (`scripts/probe-realloop-admission.cjs`, removed after the run;
copy kept in the agent scratch dir) against the REAL owned runner on a scratch port:

- Engine: `~/.cache/vision-linux/llama-b11960/llama-server`, build_info `b11960-8642541b2`
  (matches the `/^b11960(?:-|$)/` pin).
- Model: `~/.cache/local-models/Qwen3-0.6B-Q4_K_M.gguf` (real small GGUF).
- Launch shape: the canonical qualified arg set — `--ctx-size 4096 --parallel 1
  --reasoning off --cache-ram 0 --ctx-checkpoints 0 --slots --perf` (all inside the
  cold-start `mappedArgs` envelope).
- Harness: real `core.Store` + `PlatformAdapter` + `ControlService` + `ResourceService`
  (mirrors `scripts/qualify-resource-planner.cjs`), `control.enable(base, model)`,
  then `evaluateProfile` and `startup-admission.admit`.

## Verified (real facts, not fixtures)

1. The real runner boots and serves: `/health` ok, model loads, GGUF geometry read.
2. The real runner is observed correctly: `control.enable` captures the launch recipe
   (command, args, cwd), version `b11960-8642541b2`, `loaded=true`. The observed recipe
   matches the profile exactly (command/cwd/args), so admission path 2's recipe-match
   gate is satisfied.
3. Registry gates crash recovery in both directions (intact → allowed, tampered →
   refused with audited reason, record survives restart) — already proven by the
   synthetic acceptance `QUALIFY_RUNNER_RECOVERY_OK` (`test/runner-recovery-app.cjs`).

## Held — by design, on this box

Automatic respawn requires startup admission (`preflightAutomaticRunner` →
`src/lifecycle/startup-admission.cjs:admit`). Both admission paths are hard-pinned to a
qualified shape that this box is not:

- **Path 1 — `shared-resource-solver`** needs `feasibility === 'feasible'` (zero unknowns).
  The probe returned `unknown` with `kv_allocation_unknown`, `uma_residency_unknown`,
  `peak_allocation_unknown`. These resolve only through a completed calibration
  (`allocationBoundsComplete`/`unifiedAccountingComplete === true`, set solely by
  `src/optimization/calibration.cjs`). Calibration `eligible()` hard-pins
  `topology==='dedicated'` + `pools.length===2` + `arch==='qwen35'`. This box is a
  unified-memory Strix Halo APU (`uma_residency_unknown` only fires when
  `topology==='unified'`) running Qwen3 (arch `qwen3`, not `qwen35`) → calibration is
  never eligible → feasibility stays `unknown`.
- **Path 2 — `bounded-native-portfolio-startup/1`** (`portfolio-policy.cjs:eligible`)
  hard-pins `platform==='win32'` + `topology==='dedicated'` + `arch==='qwen35'`. This
  box is linux + unified + Qwen3 → the probe returned
  `cold-start-held / optimization_portfolio_provider_or_shape_unmapped`.

Admission verdict observed on this box: `{allowed:false, method:'cold-start-held'}`.

## Conclusion

The full crash→respawn acceptance is a **qualified-target-environment** acceptance
(dedicated GPU + dense Qwen3.5; the portfolio path additionally Windows-only), riding
the guided-install/calibration surface — exactly as the master doc records ("a full
crash→respawn cycle rides with the guided-install surface … recorded as-is"). On this
Linux dev box the real runner's lifecycle wiring is proven up to the admission boundary;
the boundary itself is the admission system working as designed, not a wiring defect.

Recorded as-is. No code changed; no release/publish. Remaining item-2 work is the
guided-install/calibration surface (steps 1, 6), which is where the full loop becomes
runnable on a qualified target.