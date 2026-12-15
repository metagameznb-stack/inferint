# MOSS-Image on the ROCm 10.3 stack — host verification (2026-12-14/15)

Follow-up to `2026-12-14-rocm-10-3-image-gen-case.md`. Tests MOSS-Image-SFT
(OpenMOSS, 5B DiT, Apache-2.0) plus the community akhaliq 4-step turbo LoRA on
the QA host (gfx1151, 96 GB unified) using `~/venvs/rocm103`
(torch 2.15.0+rocm10.3.0a20261121, diffusers 0.43.0, comfy-kitchen 0.2.44).

## What was tested

- Models: `OpenMOSS-Team/MOSS-Image-SFT` full bf16 (26 GB: 5.2B transformer +
  Qwen3.5-9B text encoder + FLUX.2 VAE) and `akhaliq/MOSS-Image-SFT-4-steps`
  `lora.safetensors` (1.2 GB, rank-128 fp32, Euler-native, applied via the
  repo's unmerged-LoRA-wrapper pattern — the custom MOSS pipeline has no
  `load_lora_weights`).
- Prompt with renderable text ("NOODLES 88" sign) to exercise MOSS's
  text-fidelity strength; negative prompt per OpenMOSS guidance.
- Cold/warm methodology per the ROCm 10.3 article. Seed via
  `torch.manual_seed(42)` (never the `seed=`/generator-on-ROCm path).
- Ran alongside the live :8084 lifeline (53 GB model resident).

## Results (gfx1151, warm = model resident)

| Run | Steps | CFG | Res | Cold | Warm |
|---|---|---|---|---|---|
| Turbo LoRA | 4 | 1.0 | 512 | 11.4 s | **3.3 s** |
| Official SFT | 50 | 3.0 | 512 | 77.7 s | 79.7 s |
| Turbo LoRA | 4 | 1.0 | 1024 | 52.4 s | **14.8 s** |

- Peak torch allocation 21.1 GB; steady-state ~11.6 GB with the lifeline up.
- Quality (vision-inspected): 512 turbo, 512 official, and 1024 turbo outputs
  are all coherent, artifact-free, and render "NOODLES 88" correctly. The 4-step
  turbo matches the 50-step official on text fidelity for this prompt —
  consistent with the LoRA card's claims.
- Repeat runs at identical settings are deterministic (same seed).

## Memory discipline (required on this box)

The unified pool is shared with the :8084 lifeline. Working pattern
(`moss-test-v4.py`, scratch):

1. Load pipeline on CPU; move **text encoder alone** to GPU, encode prompt +
   negative, then drop the encoder entirely (frees ~17 GB).
2. Move transformer + VAE to GPU (~10.5 GB).
3. Generate from precomputed `prompt_embeds` (the pipeline supports this
   natively). `PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True`.

Without step 1 the fp32 VAE-decode spike OOMs (observed: memcg kill at 4 GB in
capped scopes; global OOM kill in uncapped scopes with the encoder resident).

## Known quirk

First 1024² turbo generation after the LoRA wrap produced a **blank
uniform-color image** (52.4 s, valid PNG, no content); the immediate warm
re-run at the same settings was clean (14.8 s). Not reproduced at 512².
Production workers must validate output variance and retry once on blank/flat
results. Candidate causes: first-call MIOpen kernel selection at the new
latent shape, or a noise-generation edge case — unresolved, guard required.

## Verdict for inferint

- The turbo LoRA **cannot** apply to the current default route (Native Klein =
  FLUX.2 Klein 4B on stable-diffusion.cpp; different architecture, and Klein
  is already a 4-step distilled recipe — no step-count win exists there).
- The turbo LoRA **does** make MOSS-Image-SFT interactive on this hardware
  (3.3 s @ 512², 14.8 s @ 1024², clean text rendering, Apache-2.0 base).
  If inferint adopts MOSS as a native diffusers generator (the no-ComfyUI
  direction), this LoRA is the speed enabler: 4 steps, CFG 1, stock Euler
  sampler, no custom pipeline patches beyond the fp32 unmerged wrapper.
- Integration caveats: pin + hash the LoRA (community artifact, not
  OpenMOSS-official); keep the wrapper unmerged in fp32 (merging into bf16
  degrades fine text first); run only at its trained step counts; add the
  TE-offload memory pattern and the blank-output retry guard above.
- Cross-platform note: AMD nightly wheels exist for win_amd64 (cp311–cp315)
  in the same index, but Windows qualification (TheComputer, RTX 5070 Ti)
  would use CUDA torch instead — untested here.

## Evidence

- Scripts/logs (scratch, 24h-prone; this doc is the durable record):
  `moss-test-v4.py`, `moss-v4.log`, outputs `moss-{turbo,official}-{512,1024}-*.png`.
- Kernel OOM traces confirming the memory constraint: `journalctl -k`
  2026-12-15 00:12–00:19 (memcg 4 GB cap on hermes-worker scopes; global OOM
  with text encoder resident).