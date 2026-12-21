# Windows specialist-handoff acceptance — REAL Klein pipeline (T04 4c-3)

**Status:** PASS (functional qualification). Isolation mode `none` (opt-in qualification
override); AppContainer security qualification remains environmentally blocked on this
box and is reported separately — it is NOT marked passed here.

**Date:** 2026-12-21
**Host (W3):** TheComputer — Windows Home build 26300 (UBR 10251), NVIDIA GeForce RTX 5070 Ti
(16 GB), AMD Ryzen 7 5800X, 128 GB RAM. Standard-user qualification context.
**Repo revision:** `fa86239` (harness) on top of `7edd409` (asset-staging driver).
**Live server untouched:** the resident Qwen3-8B server on `127.0.0.1:18089` was never
released or restarted by the harness; it served only as baseline VRAM load.

## What this run qualifies

The earlier 2026-12-21 acceptance qualified the handoff *mechanics* with a text-model
stand-in. This run replaces the placeholder with the **actual production specialist** and
a **non-fabricated capacity assessment**, per Mike's direction:

- **Real specialist:** the pinned FLUX.2 Klein 4B Q4_0 image pipeline — diffusion model +
  Qwen3-4B text encoder + FLUX.2 VAE — driven by the repo's own headless recipe
  (`scripts/avatar-sheet.cjs`, 12 frames) against pinned `sd-cli.exe` (stable-diffusion.cpp
  `master-1163-0915ceb`, Vulkan0 backend). Not a stub.
- **Real budget:** the requirement is the pinned Klein budget imported from
  `src/sprite/generators/klein.cjs` (RAM 8 GB / VRAM 5 GB) — single source of truth, no
  made-up number.
- **Real assessment:** `src/sprite/capacity.cjs` `assess()` over measured hardware, evaluated
  against two snapshots (main model loaded vs. after the handoff releases it), plus the
  production `Handoff.preview()` advisory.

## Assessment result (measured, not assumed)

| Measurement | Value |
| --- | --- |
| Baseline free VRAM (main model unloaded) | 7.6 GB |
| Main-model (throwaway Qwen3-4B) VRAM footprint | 3.0 GB |
| Free VRAM with main model loaded | 4.6 GB |
| Specialist requirement | RAM 8 GB / VRAM 5 GB |
| Fits with main model loaded | **false** (4.6 GB < 5 GB) |
| Fits after handoff release | **true** (7.6 GB ≥ 5 GB) |
| Verdict — main loaded | `cpu` |
| Verdict — after release | `gpu` |

**Advisory presented to the user** (options + recommendation):
- `gpu-handoff` *(recommended)* — "Run the specialist on GPU (RTX 5070 Ti). It fits in 7.6 GB
  of free VRAM and will operate responsively." Main model is restored afterward.
- `cpu` — run now without a GPU release; uses 8 GB RAM, slower.
- `cancel`.

## Production-scale assessment (the "much larger production LLM" question)

The final production LLM will be much larger than the test model, so the harness also runs a
modeled production-scale assessment. The key finding, stated by the assessment rather than
assumed:

> **Post-release VRAM headroom is a property of the machine (total VRAM minus the
> non-releasable baseline), not of the main LLM's size.** Releasing the main model returns
> the machine to its baseline free VRAM regardless of how large the main model was.

Modeled scenarios (requirement RAM 8 GB / VRAM 5 GB, baseline free 7.6 GB):

| Scenario | Main LLM VRAM | Free w/ main loaded | Post-release free | Verdict |
| --- | --- | --- | --- | --- |
| larger-production-llm | 4 GB | 3.6 GB | 7.6 GB | `gpu` |
| larger-production-llm | 14 GB | 0 GB | 7.6 GB | `gpu` |
| larger-production-llm | 30 GB | 0 GB | 7.6 GB | `gpu` |
| smaller-machine | — | — | 4 GB | `cpu` (CPU viable, 105 GB RAM) |
| smaller-machine | — | — | 2 GB | `cpu` (CPU viable, 105 GB RAM) |

So even a 30 GB production LLM still leaves the specialist fitting on GPU after the handoff;
on a machine whose post-release headroom drops below the 5 GB budget, the CPU option is
offered instead. The assessment presents the option set rather than silently substituting.

## Handoff evidence (real unload → real generation → real reload)

- **Release:** throwaway main-model server stopped (`SIGTERM`, exited), free VRAM
  4.6 GB → 7.6 GB, **3.0 GB reclaimed** (measured before/after via nvidia-smi).
- **Specialist generation:** 12/12 frames produced by the real Klein pipeline on Vulkan0 in
  **61.1 s** (~5 s/frame). Free VRAM was sampled 30× during generation and **dipped to 4.5 GB
  free** — below the 7.6 GB post-release baseline — proving the specialist genuinely occupied
  the released VRAM rather than the handoff being a no-op.
- **Reload:** main model restarted and confirmed ready; model identity re-read from `/props`
  as `Qwen3-4B-Instruct-2507-Q4_K_M.gguf`.
- **Teardown:** clean — no orphaned `sd-cli.exe`; the only `llama-server.exe` remaining is the
  resident Qwen3-8B (PID 20124); GPU returned to baseline (8204 MiB used / 7792 MiB free).

## Reproduce

```
# one-time staging of the pinned specialist assets (E: drive)
node scripts/qualify-stage-klein.cjs E:\hermes\qual-win\specialist

# qualification run
set INFERINT_QUALIFICATION_DIR=E:\hermes\qual-win\handoff-real-klein-1
set INFERINT_QUALIFICATION_ISOLATION=none
set INFERINT_HANDOFF_BACKEND=Vulkan0
node test\qualify-specialist-handoff.cjs
```

## Artifacts (QA host, not committed)

- Report: `E:\hermes\qual-win\handoff-real-klein-1\report.json`
- Generated frames: `E:\hermes\qual-win\handoff-real-klein-1\specialist-generation\0.png` … `11.png` + `manifest.json` + `native.log`
- Staged assets: `E:\hermes\qual-win\specialist\sprite-generator\klein-q4-0915ceb\`

## Scope notes

- Functional qualification only. AppContainer security qualification is environmentally
  blocked on this box (0xC0000142 DLL-init on Win Home build 26300) and is tracked separately;
  it is not claimed here.
- The production isolation policy (`src/execution/policy.cjs`) is untouched; the
  `isolation=none` override is qualification-harness-only and opt-in.
- Qwen3-4B is used solely as the disposable "main model" the handoff releases/restores; the
  specialist is the real FLUX.2 Klein image pipeline. Nothing depends on a specific model family.