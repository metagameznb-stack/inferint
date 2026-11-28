# LM Studio structured-output and vision investigation

2026-11-07, Inferint 0.10.0 test lab, native Windows, RTX 5070 Ti (Blackwell), Qwen3.5-4B Q4_K_M + F16 projector.

## Findings

Structured output: confirmed request-format incompatibility, not a general model/structured-output failure. The initial test sent response_format.type=json_object; the installed public API returned HTTP 400 with: "'response_format.type' must be 'json_schema' or 'text'". The same model passed a strict JSON Schema request with status constrained to ok. Inferint should track accepted formats independently rather than advertising a single undifferentiated JSON capability. No model upgrade or larger timeout is needed for this particular rejection.

Vision: isolated to GPU projector execution in the installed legacy CUDA backend. The same CUDA executable and shared model/projector files succeed with projector offload disabled and time out with projector offload enabled. The likely underlying cause is a runtime/hardware mismatch: the selected installed variant is llama.cpp-win-x86_64-nvidia-cuda-avx2@2.41.0, linked to the vendor package containing cudart64_110.dll, cublas64_11.dll and cublasLt64_11.dll. Its release metadata identifies upstream b11026 / b49650adb. No CUDA12 variant is installed. LM Studio documents CUDA 12.8 support for RTX 50-series. This is a strong diagnosis, but a controlled CUDA12-runtime comparison is still required before claiming that runtime replacement fixes it or naming an exact failing kernel.

## Controlled evidence

| Test | Result |
|---|---|
| Original public LM API, 64x64 RGB PNG | Timed out after 180 seconds; stalled at 47.2% prompt processing |
| Public API, Ollama unloaded first, 448x448 PNG | Timed out after 30 seconds |
| Public API, same freed-memory setup, 64x64 PNG | Timed out after 30 seconds |
| Direct LM Studio internal backend, bypass public API and Inferint | Timed out after 20 seconds |
| Standalone llama.cpp b11960, same shared model/projector, 64x64 PNG | Red, 0.37 seconds |
| Public LM API, context_checkpoints=0, flash setting otherwise preserved | Timed out after 20 seconds |
| Public LM API, flash_attention=false, checkpoint setting otherwise preserved | Timed out after 20 seconds |
| Isolated LM Studio CPU backend b49650a, 64x64 / 448x448 | Red, 0.97 / 6.17 seconds |
| Isolated LM Studio CUDA backend, language model on CPU, projector offload ON, 64x64 | Timed out after 25 seconds |
| Identical CUDA backend, language model on CPU, projector offload OFF, 64x64 / 448x448 | Red, 1.03 / 2.81 seconds |

The isolated CUDA pair changes projector offload only. Both use 4096 context, one slot, six threads, same model and same projector. CPU/GPU projector trials support a GPU image-encoding execution issue; they do not establish which CUDA/cuBLAS/kernel operation stalls. CPU-projector execution with a fully GPU-offloaded language model was not tested. Checkpoints and flash attention were disabled independently, not together. Current traces do not support a context-window error, malformed image, absent projector, general lack of model vision, or Inferint request serializer as the immediate cause.

The queued structured-output request made while vision was stalled was later interrupted by model unload. That secondary error should not be confused with the deterministic json_object validation rejection. After recovery, strict JSON Schema and reasoning tests passed.

The startup warning pointing to llama.cpp issue 16842 concerns Qwen-VL image-resolution/accuracy behavior. It alone does not diagnose this hang: both image sizes pass on CPU and standalone llama.cpp. Other published CUDA regressions are precedents only; their affected releases, operating systems and symptoms differ.

## Suggested next action

Install an appropriate official CUDA12-or-newer LM Studio runtime alongside the current one, explicitly select it for a controlled test, repeat both image sizes plus text/tools/schema/reload checks, and retain the old runtime for rollback. Do not overwrite DLLs manually or raise timeouts as the primary remedy. For Inferint, represent runtime variant and GPU architecture as compatibility evidence; separate advertised model vision support from successful runtime validation. CPU image encoding is a demonstrated diagnostic fallback, not a permanent configuration change applied here.

## Sources

- LM Studio structured output: https://lmstudio.ai/docs/developer/openai-compat/structured-output
- LM Studio's RTX 50-series / CUDA12.8 announcement: https://lmstudio.ai/blog/lmstudio-v0.3.15
- NVIDIA's LM Studio CUDA12.8 guidance and explicit runtime selection: https://blogs.nvidia.com/blog/rtx-ai-garage-lmstudio-llamacpp-blackwell/
- Earlier LM Studio CUDA image regression (different version; not proof of this cause): https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1734
- Qwen image-size discussion linked by runtime warning: https://github.com/ggml-org/llama.cpp/issues/16842
- Older multimodal/batch correctness report (different build): https://github.com/ggml-org/llama.cpp/issues/19929

## Artifacts and cleanup

Raw reports/logs: E:/agent/runner-lab/evidence/lmstudio-investigation/ . Scripts: investigate-lmstudio.py, compare-vision-backends.py, lmstudio-setting-matrix.py, lmstudio-cpu-diagnostic.py, lmstudio-cuda-projector-diagnostic.py, lmstudio-cuda-cpu-projector.py, verify-lmstudio-investigation.py in E:/agent/runner-lab/ . API credentials for the internal comparison stayed in process memory and were not written into reports or printed.

All isolated diagnostic processes were terminated via their exact child handles. The original LM Studio model configuration was restored and text chat checked afterward (final-verification.json). The selected runtime and Inferint application code were not changed. Ollama's idle model was unloaded to free GPU memory; its API and downloaded models remain available. User chat files and the active standalone llama.cpp configuration were not modified.
