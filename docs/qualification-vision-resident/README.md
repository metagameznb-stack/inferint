# Vision beside the resident LLM

This is an actual concurrent workload on the development Windows machine: Ryzen 7 5800X, RTX 5070 Ti and the saved **Qwen3.5-4B Q4_K_M** configuration. [Raw receipt and telemetry](result.json), [resident log](resident.log), [source feature](../specs/2026-11-15-capabilities/vision-increment.md).

The resident model ran on GPU with its saved 16384 total context / two slots, existing projector, flash attention and reasoning-off settings. The test used port 18082 and an ephemeral key, without editing saved configuration. It established three text-only baseline requests, then kept issuing bounded 1169-token-class prefills and up-to-96-token decodes while each CPU vision model processed seven synthetic images. It checked the resident PID afterward, then stopped only the temporary processes it owned.

| CPU vision profile | First visible text across image samples | Median resident decode | Completed concurrent text requests | Reported vision peak working set sampled during the run |
| --- | --- | --- | --- | --- |
| SmolVLM-500M Q8 | 3.0–5.4 s on nonempty responses | 173.5 tokens/s | 35 | 0.77 GiB |
| Qwen3-VL-2B Q4 + Q8 projector | 5.7–23.1 s | 171.9 tokens/s | 105 | 3.22 GiB |
| LFM2.5-VL-1.6B Q4 + Q8 projector | 4.6–35.9 s | 173.4 tokens/s | 144 | 1.94 GiB |

The three resident-only baseline decodes were 168.7–171.9 tokens/s, with first text around 197–230 ms. Concurrent median resident first-text times were approximately 206 ms, 227 ms and 216 ms respectively. These small samples show no material decode-throughput loss for the resident model under this bounded workload; they do not establish a universal slowdown bound.

176 GPU/process samples were recorded, including the baseline sample. Total GPU memory use peaked at **6,185,549,824 bytes (about 5.76 GiB)** in these samples. Each vision profile used a verified CPU-only runtime with text/projector/KV/operation GPU offload disabled. This is total-device telemetry under Windows, not a per-process VRAM allocation proof or a maximum-memory guarantee. Process figures are Windows `PeakWorkingSet64` observations collected while each worker was alive; disk assets are not substituted for memory readings.

Observed quality remained model-dependent. SmolVLM still failed the two-shape image and omitted small text. Qwen handled shapes/chart/blank more faithfully but still read `1` as `I` in the identifier. LFM recovered that identifier in this sample and handled the simple shapes/chart, at substantial document-image latency. Raw responses are retained, including overlong or incorrect answers; no aggregate accuracy percentage is claimed.

Model token settings are not interchangeable. Qwen/SmolVLM used `image-max-tokens=1024`, while LFM used 256. LFM's tiled screenshot nevertheless produced 1810 total prompt tokens, versus 256 on its chart sample. The raw timing receipts include actual prompt counts; the setting is not presented as a universal total-token cap.

The resident PID stayed unchanged; all three native vision workers exited, and the temporary resident process stopped after the run. The earlier sandboxed ownership-verification failure is retained as [attempt-sandbox-owner.json](attempt-sandbox-owner.json); it is not part of the successful native receipt.

Reproduce with the saved model files/runtime still available:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/run-vision-resident.ps1
```

The runner deliberately checks the saved Qwen3.5-4B model and refuses an occupied dedicated test port. It does not provide a generic arbitrary-model launcher. Output remains under this workspace. These tests do not cover a larger resident model, maximum context, concurrent slots at capacity, real user prompts, simultaneous speech, long endurance, CPU-only resident generation, UMA/AMD hardware or Linux. Startup, image request timings and resident timings are reported separately.
