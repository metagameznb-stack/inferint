# Item 1 — Auto-detection: mandated audit against HEAD

Date: 2026-12-23 · Master doc item 1 is marked *audit needed*; the doc requires the
audit before work starts. This is that audit — code-vs-spec completeness at HEAD
`36e904d`, Linux-first. No code changed.

Spec bar (item 1 "done"): on a fresh Linux machine, first run lists the running
inference sources, the hardware inventory, and a plain-English "what fits here"
map — with no developer intervention.

## Per-step findings

**Step 1 — probe common inference sources (llama.cpp, Ollama, LM Studio, vLLM,
generic local HTTP; port/process scan, health endpoints): BUILT.**
- `src/environment-service.cjs:discover()` scans loopback targets
  (`discoveryTargets`), probes each with `inspect`, captures candidates; bounded
  concurrency (8), read-only, audited (`environment.discovery.started/completed`).
- `src/runner-adapters/` registers real adapter definitions: `llama.cpp`, `ollama`,
  `lmstudio`, `vllm`, `sglang`, `halogen`; `schemas/runners/` carries
  `llama.cpp/lmstudio/ollama/strata` contracts. Kind is derived by probe match with
  `openai-compatible` as the generic fallback (`runner-adapters.cjs:55`).
- Ports: `DEFAULT_PORTS = [8080, 8000, 1234, 5000, 11434, 3000, 8082]`
  (`runner-adapters.cjs:3`) + adapter-registered ports; 11434=Ollama, 1234=LM Studio.
- Process scan: `platform.processAt(port)` (`/proc/net/tcp`→socket inode→`/proc/pid/fd`,
  `ps lstart`, `/proc/pid/exe|cmdline`) and `backendProcesses`.

**Step 2 — hardware inventory with provenance (CPU, RAM, GPU, VRAM vs unified vs
shared, disk headroom; command output + timestamp per fact): BUILT (minor notes).**
- `src/platform.cjs:inventory()` records platform/release/arch, CPU model + logical
  CPUs, `ramTotalBytes`, AVX2, GPUs (`gpuReadings` + `gpuArchitectures`), `at: now()`
  timestamp, privilege scope.
- Provenance: every fact is wrapped in `evidence(value, source, reason)` naming its
  source (`/proc/pid/cmdline`, `nvidia-smi`, `OS CPU inventory`, DRM sysfs, DMI).
- Unified vs dedicated: `gpuReadings` flags AMD APU unified memory when
  `mem_info_gtt_total > mem_info_vram_total` (platform-intelligence issue #1); never
  pools GTT/VRAM with RAM.
- Notes: disk headroom lives in the fit map (`setup-fit.inspectFit` statfs), not in
  `inventory()`; provenance is source attribution rather than raw command text.

**Step 3 — "what can run here" map (model sizes/quantizations that fit, expected
speed class, per-capability recommendations): PARTIAL — the primary gap.**
- `src/optimization/setup-fit.cjs` computes a topology (dedicated/shared/cpu/unknown)
  and a fit list from a FIXED catalog of three chat models (qwen3-4b, qwen25-3b,
  qwen3-06b) against RAM/disk/GPU, tagging device gpu/cpu.
- Missing vs spec: no quantization variants, no expected speed class, and no
  per-capability recommendations (chat / vision / speech / embeddings / image). The
  catalog is chat-only; vision/speech/embedding/image fits are not represented.

**Step 4 — surface results in plain English on first run; re-scan on demand and on
hardware/source changes: BUILT (one partial).**
- First run: setup UI (`src/deployment/setup.html|setup-renderer.js`) + `connect`
  firstRun path; discovery candidates render for approval.
- Re-scan on demand: `discover` handler. Source changes: `reconnect()` flags
  model/version/pid drift → `needs-review`. Telemetry: `sample()`.
- Partial: an explicit hardware-change re-scan trigger is not evident (telemetry is
  polled; no hardware-diff → rescan wiring found).

**Step 5 — Linux-first (procfs, lspci, /sys); Windows adapter follows: BUILT.**
- Linux: `/proc/net/tcp{,6}`, `/proc/pid/{exe,cmdline,fd}`, `/sys/class/drm`,
  `/sys/class/dmi`, `nvidia-smi`. Windows adapter present (`netstat.exe`,
  `Get-CimInstance`, `nvidia-smi.exe`).
- Note: spec names `lspci`; implementation reads `/sys/class/drm` + DMI + nvidia-smi
  (equivalent facts, different source).

## Conclusion

Item 1 is substantially built (steps 1, 2, 4, 5). The primary completeness gap is
**step 3**: the "what fits here" map is a thin fixed chat-model catalog without
quantization variants, expected speed classes, or per-capability recommendations.
Secondary minors: disk headroom not in `inventory()`; no explicit hardware-change
re-scan trigger; `lspci` substituted by `/sys/class/drm`.

Suggested next slice (bounded): enrich the step-3 fit map — per-capability
recommendations (chat/vision/speech/embeddings/image) + quantization/size variants +
an expected speed class, driven by the existing `platform.inventory()` facts and kept
advisory (never a hard gate). This also seeds item 3 (best-fit models), which consumes
the detected hardware profile.