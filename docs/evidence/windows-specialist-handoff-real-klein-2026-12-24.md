# Windows specialist-handoff RE-verification — REAL Klein pipeline (`fa6a3d1`)

**Status:** PASS (functional qualification). Isolation mode `none` (opt-in qualification
override); AppContainer security qualification remains environmentally blocked on this
box and is reported separately — it is NOT marked passed here.

**Date:** 2026-12-24
**Host (W3):** TheComputer — Windows Home build 26300 (`10.0.26300`), NVIDIA GeForce RTX 5070 Ti (16 GB), Node v24.14.0.
**Repo revision:** `fa6a3d1` (origin/main). This is a re-verification of the 2026-12-21
real-Klein acceptance (run at `fa86239`) after 59 commits of handoff/sprite/lifecycle work
landed on `main`; the qualification driver and the pinned specialist assets are unchanged.
**Live server untouched:** the resident Qwen3-8B server on `127.0.0.1:18089` was never
released or restarted; it served only as baseline VRAM load. The handoff's throwaway main
model ran on its own port (18091).

## What this run qualifies

The forced model swap / specialist handoff: the harness stands up its OWN throwaway main
model (Qwen3-4B), releases it to free VRAM, runs the REAL FLUX.2 Klein 4B Q4_0 specialist
(pinned `sd-cli.exe`, Vulkan0) inside the freed VRAM, then reloads and verifies the main
model. Driven by `test/qualify-specialist-handoff.cjs`; the specialist budget is the pinned
Klein budget imported from `src/sprite/generators/klein.cjs` (RAM 8 GB / VRAM 5 GB).

## Measured results (`fa6a3d1`)

| Step | Result |
| --- | --- |
| Baseline free VRAM (resident model loaded) | 7.2 GB |
| Throwaway main model (Qwen3-4B) footprint | 3.0 GB |
| Free VRAM with main model loaded | 4.2 GB |
| Specialist requirement (pinned Klein budget) | RAM 8 GB / VRAM 5 GB |
| Fits with main model loaded | false (4.2 < 5) |
| Fits after release | true |
| Verdict — main loaded / after release | `cpu` / `gpu` |
| **Release** | SIGTERM, exited; VRAM 4.2 → 7.2 GB (**3.0 GB reclaimed**, measured) |
| **Specialist generation** | 12/12 frames, Vulkan0, 70.3 s; free VRAM sampled 35× and dipped to **4.1 GB** (`vramDippedBelowPostRelease: true`) — the specialist genuinely occupied the released VRAM |
| **Reload** | main model restarted + ready; identity `Qwen3-4B-Instruct-2507-Q4_K_M.gguf` |

**PASSED=true.**

Production-scale modelling (main LLM 4 / 14 / 30 GB) all resolve to `gpu` after release —
post-release VRAM headroom is a property of the machine (total minus the non-releasable
baseline), not of the main model's size.

## Reproduce

```
:: one-time staging of the pinned specialist assets (already present on this box)
node scripts/qualify-stage-klein.cjs E:\hermes\qual-win\specialist

:: qualification run
set INFERINT_QUALIFICATION_DIR=E:\hermes\qual-win\handoff-real-klein-2
set INFERINT_QUALIFICATION_ISOLATION=none
set INFERINT_HANDOFF_BACKEND=Vulkan0
node test\qualify-specialist-handoff.cjs
```

## Artifacts (QA host, not committed)

- Report: `E:\hermes\qual-win\handoff-real-klein-2\report.json` (PASSED=true)
- Generated frames: `E:\hermes\qual-win\handoff-real-klein-2\specialist-generation\0.png` … `11.png` + `manifest.json` + `native.log`

## Scope notes

- Functional qualification only. AppContainer security qualification is environmentally
  blocked on this box (0xC0000142 DLL-init on Win Home build 26300) and is tracked
  separately; it is not claimed here.
- The production isolation policy (`src/execution/policy.cjs`) is untouched; the
  `isolation=none` override is qualification-harness-only and opt-in.
- Qwen3-4B is used solely as the disposable "main model" the handoff releases/restores;
  the specialist is the real FLUX.2 Klein image pipeline. Nothing depends on a specific
  model family.