# ROCm 10.3 image-gen regressions — case for/against using it in inferint

Date: 2026-12-14 · QA host: Evo X2 (Ryzen AI MAX+ 395, gfx1151, 96 GB unified)
Source under analysis: X post by @jauneclaude + article
`https://uncompiled.tools/posts/image-gen-regressions-fixed-in-rocm-103/` (2026-11-25)

## Claims in the source

1. ROCm 10.1/10.2 introduced up to ~50% image-gen regressions in ComfyUI on
   Strix Halo (Anima, Qwen Image 2.1, Krea 2, MOSS, MiniMax H3); fixed in
   ROCm 10.3 nightlies (attention backend fix).
2. `--use-ck-attention` (Comfy Kitchen attention) adds a further 3–9% on many
   models with no apparent quality loss, on ROCm 10.0 and 10.3 nightlies.
3. Setup recipe: pinned nightly wheels
   `torch[device-gfx1151]==2.15.0+rocm10.3.0a20261121` (+torchvision/torchaudio)
   from `https://nightly.repo.amd.com/rocm/pytorch/whl-next/`, launch with
   `--bf16-vae --disable-mmap --highvram --use-ck-attention`.
4. Methodology: distinguish cold (model fit-in-VRAM) vs warm (resident) gen
   time; warm back-to-back averages are the useful metric.

## What was verified on this host (2026-12-14)

Clean parallel venv `~/venvs/rocm103` (Python 3.12), nothing existing touched:

- Installed exactly the pinned recipe: torch 2.15.0+rocm10.3.0a20261121,
  torchvision 0.29.2, torchaudio 2.11.1, `device-gfx1151` extras,
  comfy-kitchen 0.2.44, diffusers 0.43.0. Wheel index confirmed to still list
  the pinned build (plus newer 10.4 nightlies).
- Smoke: `torch.cuda.is_available() → True` (Radeon 8060S, cap 11.5); fp16
  4096³ matmul correct vs fp32 ref; SDPA finite; `comfy_kitchen.sol_attn`
  executes on the HIP backend. Script: scratch `rocm103-smoke.py`.
- Real generation A/B, SANA 1600M 1024px, 8 steps, cfg 5.0, same prompt/seed
  (`torch.manual_seed(42)` — never the `seed=` pipeline arg on ROCm, segfault):

  | Stack | Cold (run 1) | Warm (run 2) | Peak VRAM |
  |---|---|---|---|
  | NEW torch 2.15+rocm10.3 nightly, diffusers 0.43 | 36.8 s | **3.7 s** | 14.9 GB |
  | OLD torch 2.12+rocm7.13 nightly, diffusers 0.40 | 270.4 s | 5.6 s | 15.0 GB |

  Warm speedup ≈ 34%; repeat runs bit-identical on the new stack
  (`identical: True`). Output image inspected: coherent, artifact-free, no
  block-grid/banding/corruption. Pixel hashes differ between stacks (expected
  across torch versions; both images valid).

## Case FOR (what is usable, without ComfyUI)

- **The ROCm 10.3 nightly PyTorch stack itself** — this is the portable part.
  It is framework-agnostic: any diffusers/PyTorch pipeline benefits (verified
  above: 34% faster warm, 7× faster cold-load vs the 7.13 stack on this host).
  This is a clean foundation for a **native image + IP-adapter pipeline in
  inferint with no ComfyUI dependency** (a diffusers worker honoring the same
  job/manifest contract as `src/sprite/generators/klein.cjs`).
- **comfy-kitchen as a standalone package** — Apache-2.0, on PyPI, with a HIP
  backend (`sol_attn`, `int8_attention`, `na2d/na3d`, rope, adaln, fp8/mxfp8
  kernels). The 3–9% attention win is reachable outside ComfyUI only via
  integration work (diffusers attention-processor override); kernel parity vs
  SDPA is NOT yet verified by us (naive-compare diff was expected-due-to-conventions,
  not a verdict). Treat as future optimization, not day-one.
- **Benchmark methodology** — cold/warm split, warm back-to-back averaging,
  fixed seed via `torch.manual_seed`. Adopt into inferint's generation
  performance/qualification docs; it matches how the sprite drivers are already
  qualified.

## Case AGAINST / limits

- **The regression itself is irrelevant here.** This host was never on
  10.1/10.2 (old venv is 7.13). For inferint the article is an *upgrade
  opportunity*, not a fix. The "don't touch a working 10.0 setup" advice maps
  to: the working `~/venvs/rocm` (7.13) stays untouched; 10.3 lives in a
  parallel venv.
- **The article's models are not inferint's models.** Anima/Qwen-2.1/Krea-2/
  MiniMax numbers say nothing directly about FLUX.2 Klein (sd-cli Vulkan/CPU,
  unaffected by ROCm PyTorch versions) or BK-SDM-Tiny.
- **`--use-ck-attention` is ComfyUI wiring.** The flag, `--highvram`,
  `--disable-mmap`, `--bf16-vae` are ComfyUI launch args; none apply to a
  native pipeline. Only the underlying kernels are portable.
- **Nightlies are alpha** (`10.3.0a...`). Pin the exact wheel version and
  record hashes (inferint `assets.json` pattern) before any route depends on
  it; nightlies can regress the same way 10.1 did.
- **Shared-GPU budget.** The :8084 lifeline service coexists fine with the
  14.9 GB SANA peak, but any inferint generator route must respect the
  unified-memory budget and the handoff lease machinery
  (`src/sprite/handoff.cjs`) — same rules as the Klein route.

## Recommendation for inferint (no-ComfyUI direction)

1. **Adopt the pinned ROCm 10.3 nightly stack as the Linux/headless GPU
   foundation** for a native image-generation worker (diffusers-based),
   replacing the Tiny/ComfyUI route rather than porting it. Keep sd-cli Vulkan
   Klein as the Windows-qualified route.
2. **IP-adapter/reference conditioning** natively: diffusers IPAdapter or
   reference-image pipelines on the same pinned venv — one worker, same
   `sprite-generate` IPC and sheet contract, no loopback server, no custom
   nodes.
3. **Pin + hash the wheels** in the assets manifest; qualify with the
   cold/warm methodology above; record evidence under `docs/evidence/`.
4. Defer comfy-kitchen kernel integration until parity is proven on our models.

## Evidence

- Venv: `~/venvs/rocm103` (host, not repo). Smoke: scratch `rocm103-smoke.py`;
  A/B: scratch `sana-ab-test.py`; output: scratch `sana-103-warm.png`
  (vision-inspected clean). Scratch is 24h-prone; this doc is the durable record.
- Wheel index verified 2026-12-14: pinned
  `2.15.0+rocm10.3.0a20261121` present for cp311–cp315 linux/win.