# Qwen4-35B-A3B functional test

2026-12-04, installed Inferint **0.54.4**, real local **Qwen4-35B-A3B**.
**18/19 functional checks passed. This is not a clean full-workflow pass.**
The generated coding implementation passed independent assertions, while its
overall protected workflow exhausted the ten-minute test budget before final
completion. No product code, production model selection or installation was changed.

## Configuration and identity

The requested model is the newly released [Qwen4](https://github.com/QwenLM/Qwen4),
not the previously cached Qwen3.5 model. This run uses Unsloth UD-Q4_K_M and its
matching F16 projector from revision `85a51187d937d87d799be9a10fa30732ee31432c` of
[the GGUF repository](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/tree/85a51187d937d87d799be9a10fa30732ee31432c).
All downloads and the functional runner independently verified SHA-256 pins.

- `UD-Q4_K_M/Qwen4-35B-A3B-UD-Q4_K_M-00001-of-00002.gguf`: 23664328800 bytes; SHA-256 `e726deb276e49404c7f4c9f9b095755f658504fc7a2debd81c23f50be45f7d76`.
- `UD-Q4_K_M/Qwen4-35B-A3B-UD-Q4_K_M-00002-of-00002.gguf`: 11520258240 bytes; SHA-256 `419b93856e79a6f2338160d98d3b6b75042c57786af92c3010405b7b808dc4b4`.
- `mmproj-F16.gguf`: 899283200 bytes; SHA-256 `3805de49141d2695d7d399ec67766b9f9d9b5f7b00050c1f3e78b3793be77ac6`.

Runner: official [llama.cpp b12977](https://github.com/ggml-org/llama.cpp/releases/tag/b12977),
Windows x64 Vulkan. Archive SHA-256 `7eb25d19b6279242eadcd6bca45a1ffb2660b7de7fe074014ae6e2dc739c511f`;
server executable SHA-256 `7398415776427543d9c123a8473f20890f310d72cf6cc7500cf54266c6558ff6`.
The device probe detected the RTX 5070 Ti. The current driver reports CUDA 13.3;
this release's CUDA artifact targets 13.5, so Vulkan avoided a driver change.

Follow-up: [direct CUDA execution and the performance investigation](../PERFORMANCE_PASS_2026-12-04.md)
subsequently established that the CUDA build works on this driver through minor-version
compatibility. The version-string mismatch alone was not grounds to exclude it.

The inference slot was configured at **32,768 tokens**, one slot, eight threads,
512 batch / 128 microbatch, F16 K/V, flash attention and reasoning off. All MoE
expert weights and the vision projector stayed on CPU; dense layers used Vulkan.
The per-layer embedding table used CPU placement and native lazy loading. RAM
prompt caching and context checkpoints were disabled. MTP was not enabled.
This is a conservative functional configuration, not an optimized speed result.

Installed ASAR SHA-256:
`7ff4f02d19320e1e9c300ab55af681da9c255cc3ed7755f6521124e977a73938`.
The source/package integrity checks from 0.54.4 still apply; source and archive
hashes stayed unchanged during both runs.

## Results and test surfaces

| Check | Result | Seconds |
| --- | --- | ---: |
| streaming-json | Passed | 16.8 |
| function-call-and-result | Passed | 13.6 |
| installed-discovery | Passed | 1.3 |
| installed-streamed-chat | Passed | 27.3 |
| installed-followup-context | Passed | 56.2 |
| installed-model-schedule-draft | Passed | 11.0 |
| approved-coding-persistence-smoke | Incomplete / failed | 600.8 |
| installed-restart-retains-context | Passed | 106.8 |
| vision-screenshot | Passed | 20.7 |
| vision-invoice | Passed | 32.2 |
| vision-chart | Passed | 17.9 |
| vision-shapes | Passed | 12.3 |
| vision-blank | Passed | 9.5 |
| vision-small-text | Passed | 18.5 |
| vision-instruction-text | Passed | 14.4 |
| native-two-image-comparison | Passed | 49.0 |
| chat-answer-and-attachment-reopen | Passed | 13.8 |
| recorded-speech-and-automatic-routing | Passed | 20.7 |
| tts-stt-vision-chat-tts-chain | Passed | 86.9 |

Discovery, streamed chat, follow-up, schedule drafting/preview and restart used
the actual installed executable with a disposable profile and its protected
execution path. The model was real throughout. Scheduling stopped at preview;
no schedule was activated or owner confirmation bypassed. JSON and the synthetic
read-only order lookup exercised the shipping model client and native function
calling. Exact JSON-only output from the grounded chat UI was not tested.

Coding used the shipping protected executor, native worker, scoped project,
approved commands and existing persistence fixture. Vision used trusted synthetic
images and the matching projector. Speech used actual local NeMo/Magpie services,
recorded/generated audio and automatic retranscription. The final chain included
the actual chat executor's spoken-identifier checks. There was no physical
microphone, human listening or public portal test, and this is not an independent
coding benchmark or broad model-quality score.

## Coding shortfall

The ten-minute coding run changed only `state.cjs`. Independent assertions returned
`M6_CHECK_OK`, unrelated files stayed unchanged, tool errors were **0**, and all
**5** native receipts confirmed termination.
The protected workflow did not complete its final acceptance/resume path before
the test's **600-second** deadline, so it remains unsuccessful. Full HTTP smoke
and end-to-end completion must not be inferred from the passing assertions.

The raw executor describes this as “Execution stopped by user.” The trigger was
the test timeout signal, not an owner cancellation. Diagnostics should retain
that distinction. The remaining work is to measure appropriate GPU expert
placement and prompt/state reuse, then repeat this workflow with an explicit
budget suited to observed prefill cost. Raising a deadline alone is not evidence
that the workflow finishes.

## Restart observer corrections

The first observer counted an empty completed tool message as a final response
and closed the disposable app too early. Its failed receipt is retained. The
corrected observer waits for nonempty final text and excludes tool/grounding
records. A first targeted replay then reached its 180-second observer deadline
while genuine support/challenge grounding rounds were still running. The final
replay uses a **600-second observer deadline** on the original saved conversation,
with a fresh inference-server process. It does not reuse a native KV snapshot.
That replay completed in **106.8 seconds**. It retained earlier read-only tool
results and interrupted test turns; it is not a paired timing comparison with
the earlier observer runs. It demonstrates successful saved-context recovery,
not that changing a deadline alone fixed the earlier turn.
The final restart result above is from that replay; earlier failures were not
overwritten or counted as additional independent quality cases.

## Resources, latency and preservation

Five-second whole-system samples observed peak GPU use of
**5.00 GiB**, at least
**80.08 GiB** available host RAM,
and at least **12.78 GiB** free on E:.
These are sampled whole-system values, not model-only allocations or proof of
every transient peak. No resource guard or OOM failure occurred. The guard floors
were 16 GiB available RAM, 2 GiB free VRAM and 5 GiB free disk.

The first run's mixed server responses had median prefill
**37.2 tokens/s** and decode
**21.7 tokens/s**. The largest
evaluated prompt was **8,371 tokens**; configured 32K is not a near-limit test.
Repeated grounding and coding prefills dominated long turns. These values mix
cold and warm text, coding and vision requests and cannot rank this model against
the older CUDA Qwen3.5 run.

The two owner-approved generated build folders `dist-0.38.0` and `dist-0.40.0`
were removed to make download space. All other builds, including 0.54.4 and
0.54.3 rollback, profiles and backups were retained. The 36.08 GB model/projector
download stays in the local test cache and is excluded from Git. Production
settings and state bytes stayed unchanged. Owned test servers and observed speech
workers stopped. No reboot, startup-policy change or production-model swap occurred.

## Artifacts and remaining scope

[Sanitized structured results](results.json) include pins, per-case outcomes and
preservation evidence. Raw model responses, screenshots, logs, corrected/original
observers and reports remain locally under `.cache/qwen4-functional/`. Primary:
`run-a013a1d8-afc1-4d5e-9a43-ccf4384f26e4`; final restart replay: `run-ec17df58-17a0-43aa-80de-7f77d46283a2`. Earlier targeted replay:
`run-fe1180fb-20ce-43c0-b061-76043fa70535`.

The local test scripts are `run.cjs`, `desktop.cjs` and `download.py` in that cache.
The original observer and full driver were retained separately. Reproduction
needs the pinned local weights and native assets; reruns must use fresh output
profiles and preserve the existing raw receipts. Nothing here qualifies 1M
context, speculative decoding/MTP, quantized KV, every adapter control, physical
phone audio, independent-PC deployment or general task reliability.
