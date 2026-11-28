# Resident-first Gemma adoption

Source preview, 2026-11-18. Installed 0.23.0 and saved resident-runner settings are unchanged. Launch `Start-Inferint-Source.ps1`, open Vision and choose **Ask about the image**. [Usage](../VISION_MODELS.md).

| Choice | Behavior |
| --- | --- |
| Automatic | Confirmed resident vision first. A confirmed text-only resident uses Gemma 4 E2B on demand. Unknown/unavailable capability does not load Gemma automatically. |
| Use resident | Existing local resident; no restart or owned secondary worker. An explicit choice can try a listed endpoint with unknown capability. |
| Use Gemma separately | On-demand Gemma even when the resident supports images. |
| Own / another model | Explicit compatible profile, including imported model/projector pairs. Import probes CPU compatibility and does not select it automatically. |

Automatic compute checks GPU headroom, a model/projector plus 2 GiB working allowance and a separate 2 GiB reserve. It records CPU fallback reasons. Explicit GPU does not silently switch to CPU. Secondary workers close on source changes/cancel/clear/revoke/quit, or after 30 seconds idle. The resident belongs to its existing runner and is never terminated by vision cleanup. Opening Vision only reads capability metadata.

Capability is bound to the configured conversation/model, checked again before an image request and revalidated before returning a result. llama.cpp uses the live, model-matched `/props.modalities.vision`; Ollama/LM Studio have model-specific capability and loaded-state paths. No model-name heuristic or projector substitution is used. Requests stay on configured loopback endpoints, bound output/deadlines and carry cancellation. An inference failure never silently retries the image on Gemma or another model.

Evidence:

- [Desktop acceptance](app-b560c9c8/result.json): actual renderer/preload/runtime, resident first without secondary allocation, forced Gemma CUDA, automatic Gemma CUDA fallback, an imported GGUF/projector override, return-to-resident unloading, CPU descriptions, cancellation/revocation, sandboxed OCR and abrupt-runtime-death cleanup; no renderer errors. Existing source-image hashes and review-only draft behavior remain verified.
- [Real endpoints](routing-8a4e7e90/result.json): saved Qwen3.5-4B uses native resident vision with no secondary worker; explicit Gemma CUDA runs alongside Qwen; staged Phi-4-mini reports no vision and automatically invokes Gemma CUDA. Each image answer contains E42. All qualification-owned resident/secondary processes exited. These are routing/lifecycle checks, not another broad accuracy benchmark; generated answers can add unsupported detail.
- [Regression](regression-routing.log): 634/634 passed before the final narrow explicit-resident opt-in for unknown capability. [Final targeted checks](targeted-routing-final.log): 24/24 passed, including that opt-in, stale capabilities, model binding, conditional secondary construction, headroom and independent OCR authorization.
- [Model comparison](../qualification-vision-ranking/README.md): original 312 responses, exact assets/runtime pins, RAM/GPU figures and resident text contention.

The first expanded desktop attempt exposed a status/render feedback loop. Refresh is now bounded by conversation/model changes and explicit view entry; the corrected desktop run passes. A first real-endpoint qualification attempt retained the saved runner port; the corrected script substitutes dedicated test ports and the succeeding receipt above is authoritative. Failed attempt records remain for traceability.

All assets, staged CUDA binaries, test profiles and logs stay on E:. GPU/runtime provisioning remains development staging rather than a new packaged release. Linux resident transport and policy use shared Node code; native Gemma fallback staging, process supervision and Linux desktop acceptance remain unqualified.
