# Provisioning acceptance — 2026-12-28 (TheComputer)

Phase 5 clean-PC acceptance for model provisioning (docs/plans/2026-12-28-model-provisioning.md).

- **Machine:** TheComputer, WSL2 (kernel 6.6.87.2), node v22.22.1, RTX 5070 Ti 16GB, 47GB RAM.
- **Drive policy:** everything on E: — repo `/mnt/e/inferint`, data dir `/mnt/e/inferint-acceptance`. Nothing installed to C:.
- **Run:** `run.log` + `acceptance-receipt.json` from the definitive clean run (data dir wiped first; chat/speech/vision provisioned from scratch). Commit under test: `7501222`.

## Results (all steps passed, zero failures)

| Step | Result |
|---|---|
| inventory | RTX 5070 Ti / 47GB RAM detected |
| questionnaire-plan | bare install → all 5 capabilities `provision` |
| provision-chat | Qwen3-0.6B-Q4_K_M.gguf, 396,705,472 B, SHA-256 `ac2d977…` verified (pinned profile) |
| provision-speech | handy-computer/whisper-small-gguf → whisper-small-F16.gguf, 492,888,480 B, SHA-256 `bef65e1…` verified (family-preferred, within 0.5GB plan budget) |
| provision-vision | ggml-org/Qwen2-VL-2B-Instruct-GGUF → Qwen2-VL-2B-Instruct-Q8_0.gguf, 1,646,571,488 B, SHA-256 `b69ad8c…` verified (family-preferred, within 2GB plan budget) |
| swap-browse-assessments | all 3 real files assessed: format gguf, memoryOK true |
| questionnaire-after | chat/vision/speech `present` via receipts (no nag loop); embeddings/image still `provision` (not selected in this run) |
| swap-recommendations | live HF research, cited shortlist with adoption files |
| prompt-copy | "Model not available — download Small embedding model and set up now?" renders per capability |

## Bugs found by this acceptance and fixed (commits)

1. `feaee28` — consent not wired at the handler level (every provision failed).
2. `68d498c` — non-GGUF files adopted then rejected post-download; consent showed "undefined".
3. `ebc2954` — unknown adoption architecture blocked verified GGUF (claim check, not identity check).
4. `9c009ed` — component shards (mmproj/mtp/LoRA) adopted as models; strictly minimal budget.
5. `f41a77c` — dspark/dhook components; catalog-minimum family search (vision/speech shortlists held only 35B MoE repos).
6. `7501222` — receipts end the nag loop; family-preferred adoption (whisper-small over a larger Persian fine-tune).

## Open items (honest)

- **embeddings/image:** not provisioned in this run. Image generation needs a non-GGUF runtime path (sd.cpp/ComfyUI-class) — out of the GGUF installer's scope; embeddings family search unproven live.
- **Variant policy:** adoption is family-preferred + largest-within-budget + strictly minimal. Mike to confirm this matches intent vs "always the exact catalog file".
- **Runtime loading:** provisioning proves download→verify→receipt→present. Loading provisioned models into servers/workers keeps existing custody rules (files ≠ activation) and was not re-verified here.