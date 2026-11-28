# Local speech implementation investigation

> Implementation update: the [English source increment](speech-increment.md) uses CPU Nemotron and CPU Magpie as fresh defaults to preserve the resident chat model's GPU capacity. CUDA remains an explicit option; isolated CUDA timing does not qualify shared-GPU operation. See the [resident-model and Linux constraint](../../decisions/2026-11-18-speech-resources-and-linux.md). The recommendations below retain the original investigation, before native benchmarking.

Research date: 2026-11-18. Status: implementation recommendation; no speech engine or model installed, executed, or benchmark-qualified by this investigation.

Scope agreed with the owner: ship English first; support user-supplied compatible models for other languages through replaceable providers. French, Spanish, Portuguese and Cantonese are possible future profiles, without blocking English delivery.

## Recommended starting point

Build the first qualification spike around **Nemotron Speech Streaming EN 0.6B Q8 through NeMo-Speech.cpp for STT**, **Kokoro-82M v1.0 through a sherpa-onnx native worker on CPU for TTS**, and **Silero VAD**. Keep ASR, synthesis, capture/playback and conversation control as separate interfaces. These are preferred candidates, pending measurements and packaging verification.

Nemotron's cache-aware recognizer processes new audio while retaining encoder state. Its English model offers configurable streaming chunk sizes. NVIDIA explicitly recommends this English model for English-only use over its multilingual 3.5 model. This fits interactive dictation and later voice conversation. [English model](https://huggingface.co/nvidia/nemotron-speech-streaming-en-0.6b), [multilingual model recommendation](https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b)

Kokoro is a compact 82M-parameter model with English voices. CPU execution is our proposed resource policy, intended to preserve GPU capacity for the resident LLM. Its performance and voice quality on this host remain unmeasured. The selected ONNX conversion, voice bank and phonemizer must be qualified together. [Model](https://huggingface.co/hexgrad/Kokoro-82M), [sherpa-onnx Kokoro integration](https://k2-fsa.github.io/sherpa/onnx/tts/pretrained_models/kokoro.html)

Benchmark **MagpieTTS + NanoCodec in NeMo-Speech.cpp** against Kokoro before freezing the default TTS choice. Magpie offers native streaming output and could consolidate the runtime stack. Its Windows text-normalization limitation makes numbers, dates and abbreviations a material acceptance gate. [TTS configuration](https://github.com/NVIDIA/NeMo-Speech.cpp/blob/v0.3.0/docs/tts/configuration.md), [Windows limitations](https://github.com/NVIDIA/NeMo-Speech.cpp/blob/v0.3.0/docs/development/windows-build.md)

## Host and existing application findings

Read-only inspection identified an AMD Ryzen 7 5800X (8 cores / 16 threads), NVIDIA GeForce RTX 5070 Ti (16,303 MiB reported VRAM), and driver 595.79. A point-in-time GPU reading showed 1,502 MiB used and no active GPU computation; that does not establish availability during normal LLM generation. System RAM capacity was not established.

Inferint's package version remains 0.23.0. The speech feature IDs exist in `src/runtime/catalog.cjs`, but there are no implemented speech providers. `src/main.cjs` currently denies all renderer permission requests. `src/renderer/index.html` has `connect-src 'none'` and no media-specific playback policy. `src/preload.cjs` exposes no speech methods. Speech requires a deliberate device grant and bounded audio bridge.

Reuse the owned-process and artifact-verification patterns in `src/memory/qwen-server.cjs`, including cancellation epochs, explicit compute selection and runtime/model pins. Speech sessions and final transcript commits should be owned by the shared runtime, with capture and playback in the desktop client. The current runtime uses bounded JSON frames; continuous PCM needs a separately bounded stream transport, rather than large audio messages embedded in conversation history.

## STT comparison

| Candidate | Suitability | Decision |
| --- | --- | --- |
| Nemotron Speech Streaming EN 0.6B / NeMo-Speech.cpp | Cache-aware streaming; native C++ runtime with Windows CPU/CUDA/Vulkan builds | Preferred English candidate; benchmark Q8 CPU and CUDA explicitly |
| Whisper large-v3-turbo / whisper.cpp | Native Windows packaging, CPU and GPU paths; multilingual model | First alternative and future model-import adapter; buffered recognition requires overlap reconciliation |
| Moonshine Medium Streaming | Smaller streaming English model with native/on-device integrations | CPU challenger if Nemotron misses resource or response targets |
| Parakeet TDT v3 | Multilingual transcription with timestamps | Optional dictation/file profile; its batch capability alone does not establish interactive streaming behavior |
| faster-whisper / CTranslate2 | Efficient Whisper implementation with CPU INT8 and CUDA modes | Optional separately managed provider; adds Python and CUDA/cuDNN packaging |
| Qwen3-ASR | Multilingual model family with offline and streaming modes | Later provider; official streaming currently uses vLLM, increasing Windows deployment complexity |

The whisper.cpp microphone example repeatedly decodes sampled windows and describes itself as a basic example. Treat partial text as revisable and finalize using utterance IDs. The turbo model trades some accuracy for speed; compare it with large-v3 when accuracy requires it. [Stream example](https://github.com/ggml-org/whisper.cpp/blob/master/examples/stream/README.md), [Whisper turbo model](https://huggingface.co/openai/whisper-large-v3-turbo)

Moonshine publishes a 245M English streaming model. Its floating-point leaderboard figures and quantized scores differ, so evaluate the actual installed artifacts. [Available models](https://github.com/moonshine-ai/moonshine/blob/main/docs/models/available-models.md)

Parakeet v3 covers 25 European languages. It is a useful optional profile, but does not cover every future language request. [Parakeet model](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3)

faster-whisper currently documents CUDA 12/cuDNN 9 requirements. Qwen3-ASR's official streaming mode uses its vLLM backend and does not return streaming timestamps. These are runtime constraints to verify before offering those adapters. [faster-whisper requirements](https://github.com/SYSTRAN/faster-whisper#requirements), [Qwen3-ASR](https://github.com/QwenLM/Qwen3-ASR)

## TTS comparison

| Candidate | Suitability | Decision |
| --- | --- | --- |
| Kokoro-82M / sherpa-onnx | Compact ONNX model, selectable English voices | Preferred CPU candidate; qualify pronunciation and first audible output |
| MagpieTTS 357M + NanoCodec / NeMo-Speech.cpp | Native streaming synthesis; shares runtime family with preferred ASR | Strong challenger; qualify Windows normalization and exact assets |
| Piper | Local synthesis with language-specific voices | Optional adapter; inspect engine and each voice's distribution terms |
| Qwen3-TTS 0.6B/1.7B | More expressive generation, configurable voices | Later optional quality profile; measure concurrent GPU demand and actual streaming API |
| Chatterbox Turbo / Nano | English generation with expressive controls | Secondary challenger; reference-voice workflow and Python packaging add scope |
| Windows installed voices | Available locally when installed | Explicit basic option; expose installed voices and their capabilities |

Kokoro should synthesize bounded clauses/sentences while the LLM continues generating, then play them in order. That is application-level incremental delivery; the exact selected worker's callback granularity must be verified before advertising within-sentence audio streaming. Its voice notes warn of weaknesses on very short and very long utterances. [Voice guidance](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md)

Magpie's complete stack includes the generator, NanoCodec decoder and tokenizer assets. Native Windows supports ASR and TTS, but the OpenFST/Sparrowhawk ITN/TN component is unsupported there. Passing a TN directory to a build without normalization can leave text unchanged. Do not infer complete number/date handling from model-level support. [Required assets](https://github.com/NVIDIA/NeMo-Speech.cpp/blob/v0.3.0/docs/tts/models.md), [Windows support](https://github.com/NVIDIA/NeMo-Speech.cpp/blob/v0.3.0/docs/development/windows-build.md)

Qwen3-TTS publishes streaming-capable model variants and a low-latency claim; reproduce the actual local generation path before accepting it. Chatterbox's current repository includes English Turbo and Nano models; its documented test environment is Debian/Python. [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS), [Chatterbox](https://github.com/resemble-ai/chatterbox)

## Evidence and limits

The NeMo-Speech.cpp publisher reports, for Q8 English Nemotron at 160 ms chunks, approximately 27 ms average computation per chunk on an i7-11700K using eight threads. For Q8 Magpie it reports approximately 203 ms average first audio and 2.72 times real-time throughput on that CPU. These are useful reasons to run a native spike. They are publisher measurements on another machine, and exclude Inferint's full capture/endpointing/LLM/playback path. The published English ASR benchmark also cannot establish the accuracy of a different model revision. [Versioned benchmark and methodology](https://github.com/NVIDIA/NeMo-Speech.cpp/blob/v0.3.0/BENCHMARK.md)

NeMo-Speech.cpp 0.3.0 is a suitable tagged version to inspect for the spike. Pin its exact commit, release archive and libraries; use an explicitly selected newer build only if needed and repeat qualification. [Releases](https://github.com/NVIDIA/NeMo-Speech.cpp/releases)

## Bring-your-own-model contract

Model import must select an installed engine adapter and a compatible model bundle. A filename extension does not establish architecture compatibility: arbitrary GGUF or ONNX files cannot be loaded interchangeably.

Each profile should persist:

- Modality (`stt` or `tts`), adapter ID/version and supported model architecture.
- Model, tokenizer, voice, codec, pronunciation assets and runtime hashes.
- Declared language/locale list, selected locale and source of that declaration.
- CPU/GPU mode, sample rate/channels and streaming capabilities.
- Partial/final transcript semantics, timestamp support and input/output limits.
- TTS voice IDs, rate controls and optional pronunciation dictionary.
- Local endpoint/process binding, health probe and qualification receipt.
- Source/license metadata and visible installed/configured/available status.

Offer two import paths: choose a compatible local model bundle for an existing adapter, or connect an already-running local speech service through a supported protocol. A local-service profile must declare each supported endpoint, audio format and streaming protocol; an OpenAI-compatible label is insufficient to infer realtime support.

Setup flow: **Add STT/TTS profile → choose engine → select model assets or local endpoint → select language/voice → run setup test → activate**. Validate and hash files, probe behavior in a bounded worker, and surface missing assets or unsupported architectures. Display declared support separately from tested support. Runtime provisioning is a separate operation from importing model data. Do not execute model-supplied Python, installation hooks or arbitrary launch commands.

STT and TTS choices remain independent. A future Cantonese STT profile may use a different engine from Cantonese TTS; Mandarin capability does not establish Cantonese capability. Changing profiles cancels the affected stream, clears queued audio and revalidates grants. Preserve explicit CPU/GPU selection and local-only behavior.

## Responsive implementation

Use one device capture path with bounded PCM frames, monotonically increasing sequence IDs and an utterance ID. Normalize to the selected recognizer's format. Silero is an appropriate VAD candidate with local ONNX support. Tune endpointing separately from recognition computation; begin experiments at 300–500 ms trailing silence plus a short pre-roll, then measure clipped words and unwanted pauses. [Silero VAD](https://github.com/snakers4/silero-vad)

Keep recognizer and synthesizer warm during an explicit voice session. Initially test four CPU worker threads per engine, then tune under contention. Pause background embedding builds during voice activity. GPU mode must have a measured residency budget alongside the real chat model. Avoid swapping speech models between every turn.

Show partial recognition immediately, then allow correction and submission. Commit each final utterance once through the existing input path. For speech output, segment stable assistant text, retain the exact spoken text, bound the synthesis queue and tag every audio chunk with a playback generation. Stop must flush queued playback and discard late synthesis callbacks. Speaker interruption and task cancellation remain separate controls.

Start with push-to-talk and read-aloud. Qualify echo cancellation and overlap before enabling automatic conversational interruption. Chromium's echo-control settings need device tests; a VAD alone cannot distinguish the assistant's speaker audio from user speech.

Run native inference in owned workers. Route loopback service access through the host bridge with process ownership checks, authentication and explicit addresses. Renderer device permission should be scoped to the application's own frame and active capture grant. Add a narrow playback path and stop capture on revoke, device loss, session end or application shutdown.

## Qualification and delivery

First make a bounded native benchmark harness, then compare preferred and challenger profiles with the same audio and texts. Record runtime/model hashes, CPU threads, compute mode, driver, dataset manifest and exact test commands. Use replay paced like live audio as well as batch input. Test cold start and warm behavior separately.

| Measure | Initial target from speech spec |
| --- | --- |
| Final STT after end of speech | p95 ≤700 ms on qualified GPU profile; ≤2 s CPU, including endpointing |
| First TTS output after stable text | p95 ≤350 ms GPU; ≤800 ms CPU; also record actual audible latency |
| Sustained synthesis | Real-time factor ≤0.5, with no playback underruns |
| Confirmed interruption to playback stop | p95 ≤250 ms |
| English transcription | WER ≤8% clean / ≤18% defined noisy set; ≥95% critical-entity accuracy |

Measure LLM idle, prefill and decode contention, plus embedding contention, using the owner's actual chat model and context settings. Track p50/p95/p99, failures, RAM, VRAM, CPU and LLM speed impact. A full voice-response target depends on LLM first-token latency as well as speech performance.

For the engineering spike, use a small fixed clean/noisy/accent/name/number corpus and silence/music negatives; label it preliminary. Full release qualification retains the existing spec's 20-speaker/five-hour English corpus and 200 TTS normalization phrases, including names, dates, money, decimals, URLs, abbreviations, negations and code. Use human listening and reference transcripts; a second recognizer alone cannot certify naturalness or correct names.

Verify duplicate-final handling, cancellation, late callbacks, device removal, worker death, offline operation and playback echo. Package and run on a clean Windows profile before promoting the feature. No default engine is accepted solely from vendor performance figures.

Delivery order: native model comparison; provider/profile and audio contracts; push-to-talk plus read-aloud; user model import; then voice conversation and interruption. Alternative-language imports receive setup probes while English remains the release-qualified locale.

Packaging inventory must include every runtime, model, voice and phonemizer. NeMo-Speech.cpp is Apache-2.0; NVIDIA models carry their own model licenses. Kokoro weights are Apache-2.0, while common pronunciation paths include eSpeak components. Piper's current engine identifies GPL-3.0. Record the actual chosen dependency inventory before distribution. [Native runtime license](https://github.com/NVIDIA/NeMo-Speech.cpp/blob/main/LICENSE), [Kokoro pipeline dependencies](https://github.com/hexgrad/kokoro), [Piper](https://github.com/OHF-Voice/piper1-gpl)

This investigation changes documentation only. Speech remains unimplemented and unqualified; no installed app, capture permission, provider selection or package version is changed.
