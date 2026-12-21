# Windows specialist handoff acceptance — UA-T04 stage 4c-3

**Date:** 2026-12-21
**Host:** W3 — Windows Home, build 26300 (UBR 10251), RTX 5070 Ti 16 GB, Node v24.14.0
**Source revision:** `e988ba1` (origin/main)
**Result:** PASS

## What was qualified

The specialist handoff protocol (master spec T04, ledger 4c-3). On a specialist
request the harness must: detect the request, check hardware, assess available
resources against what the specialist needs, advise whether the specialist
operates responsively on GPU or CPU, execute a safe handoff that releases only
the owned main model, run the specialist, then reload and verify the main model.

This is the live-model qualification the ledger flagged as "needs live model
loading to qualify honestly." It is real: the harness stands up its own
throwaway llama-server instance (Qwen3-4B) as the main model and genuinely
unloads and reloads it. The live Qwen3-8B server on :18089 is never touched.

## Configuration

- Isolation: `none` via the opt-in `INFERINT_QUALIFICATION_ISOLATION` override.
  AppContainer security qualification remains environmentally blocked on this
  machine (STATUS_DLL_INIT_FAILED, 0xC0000142) and is reported separately; it is
  **not** claimed here. Production isolation policy is untouched.
- Main model (throwaway): Qwen3-4B-Instruct-2507 Q4_K_M (`E:\hermes\models`).
- Baseline GPU load: the live Qwen3-8B server is resident (~8 GB VRAM used).
- Engine: llama.cpp b13368 win-vulkan, `-ngl 99`.

## Flow and evidence

| # | Step | Result |
|---|------|--------|
| 1 | Detect specialist request | detected |
| 2 | Check hardware | 105.1 GB RAM free; RTX 5070 Ti 4.63 GB VRAM free beside the main model |
| 3 | Assess resources vs need | specialist needs 5.63 GB VRAM → does not fit without a release |
| 4 | CPU/GPU responsiveness | verdict `cpu` — GPU not viable with the main model resident; CPU viable |
| 5 | Advise best option | advised CPU fallback, responsiveness drops |
| 6 | Safe handoff | main model released: VRAM 4.63 GB → 7.65 GB free (**3.02 GB freed**, the exact Qwen3-4B footprint); specialist ran |
| 7 | Reload main model | reloaded, healthy, identity `Qwen3-4B-Instruct-2507-Q4_K_M.gguf` |

Handoff protocol stages walked: `waiting → releasing → generating → restoring →
completed`. The release is confirmed by measured VRAM reclamation, not assumed.

## Honest scope note

The specialist *workload* between release and restore is a placeholder — no
separate specialist model is staged on this box. What 4c-3 qualifies, the
handoff mechanism (genuine unload of the owned model, verified memory release,
run, reload, verify readiness), is real and measured. Qwen3-4B is a test
fixture, not an architectural dependency.

## Reproduce

```
set INFERINT_QUALIFICATION_DIR=E:\hermes\qual-win\handoff-4c3-run3
set INFERINT_QUALIFICATION_ISOLATION=none
node test\qualify-specialist-handoff.cjs
```

Receipt: `E:\hermes\qual-win\handoff-4c3-run3\report.json` (`passed=true`).