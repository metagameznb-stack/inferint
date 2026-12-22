# Alpha Contract — Slice 2 Resume Handoff (2026-12-22)

Fresh-context resume seed. Read the contract first, then this.

## Contract
- **Inferint — Alpha Completion and Integration Contract, v1.0 (2026-12-22).**
- File: `~/.hermes/cache/documents/doc_8e7ba26cea6c_Inferint_Alpha_Completion_Contract.txt`
  (clean copy: `~/.hermes/cache/scratch/Inferint_Alpha_Completion_Contract_v1.0_2026-12-22.txt`)
- Audit baseline `1e445bee942190012645c670914b8935842720a4` is NOT a rollback target. Reconcile HEAD before editing.

## Slice 1 (§4 durable unattended execution) — CLOSED
- S5 promoted **live-verified**. Soak: **665 tasks / ~4.5 h, all `complete`, 0 falseCompletions / blocked / recoveries / toolErrors** (Qwen3-14B Q4_K_M). Owner stopped it satisfied; literal 6 h waived.
- Committed **`5acf955`** — "test(acceptance): slice 1 §4 live-acceptance tooling + unattended-soak closure". HEAD, tree clean.
- Gate **2013/1995/0/18 exit 0**. Records: `docs/plans/2026-12-22-alpha-contract-slice1-execution.md` + ledger UA-A01/T04/T06.

## Slice 2 (§5 resource-aware specialist execution & server control) — NEXT
- First mandate (§5): **one real chat-to-image vertical slice** before extending other specialist paths.
- Backend: **Klein / FLUX.2-klein-4B** via stable-diffusion.cpp (ROCm on Linux, CPU fallback).
- Subsystem already present: `src/sprite/` — `handoff.cjs` (durable resource lease; the ONLY path that may evict the chat model), `generators/klein.cjs` + `generators/comfyui.cjs`, `capacity.cjs`, `host.cjs`, `service.cjs`, `workflow.cjs`; runtime eviction in `src/runtime/memory-budget.cjs` + `model-idle.cjs`.
- Chat image actions: `sprite-generate`, `sprite-cancel`, etc. (actions contract, "desktop portal").
- **Image assets NOT yet installed** (~5.4 GB per `src/sprite/assets.linux.json`: flux-2-klein GGUF 2.46G + Qwen3-4B text encoder 2.5G + ROCm sd.cpp runtime 335M + VAE 168M). Install root: `<root>/sprite-generator/klein-q4-0915ceb`. `assets.verify()` gates `prepare()` — no options until installed.
- §5 also covers: specialist selection + bounded prepare/execute/release, memory-pressure eviction w/ chat handoff, supervisor-managed provider service start/stop/update, explicit user approval for host service changes / destructive provider ops / irreversible maintenance.

## KEEP-LIST — DO NOT DELETE
- **masterclass**: `~/models/ciru-masterclass` (40G) — live chat model, `:8084` (tessera-ornith, loom-serve). **Critical.**
- **Klein 2**: `~/.cache/local-models/flux2-klein` (6.9G) — for §5 testing.
- **Qwen 14B**: `~/.cache/local-models/Qwen3-14B-Q4_K_M.gguf` (9G).

## Environment
- Repo: `~/.hermes/cache/scratch/inferint-linux/repo`, HEAD `5acf955`, branch main in sync with origin.
- Disk: **346G free (61%)** after reclaim (was 97%). Plenty for §5's ~5.4G backend.
- Qual server `inferint-qual-llama.service`: stopped (14B model retained on disk).
- Toolchain: node v24.14.0 (`~/.hermes/tools/node-v24.14.0-linux-x64/bin`); .NET SDK 10.0.404.
- tessera-ornith `:8084` must stay up (agent lifeline). Never reboot this box (Mike).