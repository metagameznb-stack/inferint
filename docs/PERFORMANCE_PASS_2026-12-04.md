# Coding diagnosis and harness performance pass

This is a source follow-up to the [installed Qwen4 functional test](qualification-qwen4-35b-2026-12-04/REPORT.md). Installed version 0.54.4 and its production model settings remain unchanged. Measurements are local qualification evidence, not defaults for other users' hardware.

## Why the coding workflow was slow

The earlier ten-minute run implemented `state.cjs`, preserved unrelated files and passed its independent save/load assertions. It did not finish the complete workflow, including the host-managed HTTP check. Its saved checkpoints show actual tool work, not a planning stall or repeated tool failures.

Four completed requests processed 4,279, 5,094, 6,825 and 8,371 prompt tokens. Prefill took approximately 75, 87, 118 and 144 seconds; ordinary decoding was about 22 tokens/second. Reprocessing the growing prompt consumed most of the budget. A request still in flight at the deadline was incorrectly described as a user stop because the runtime bridge discarded the abort cause.

The prompt included changing project observations in its system message. Qwen4's hybrid/recurrent state cannot always rewind to an arbitrary common prefix. Merely moving these observations later within the same system message did not solve this: the pinned server creates checkpoints at user-message boundaries and near the prompt end, skipping ordinary mid-prompt locations. See the [actual b12977 checkpoint logic](https://github.com/ggml-org/llama.cpp/blob/b12977/tools/server/server-context.cpp#L4084).

## Controlled inference measurements

Same SHA-verified Qwen4-35B-A3B UD-Q4_K_M, llama.cpp b12977, 32,768 context, one slot, eight CPU threads, batch 512 / microbatch 128, F16 K/V, flash attention, reasoning off. These are text-only tests with a fresh owned server for each variant. The 16 short answers all matched their expected markers.

| Variant | Cold first token | Append-only first token | Changed observation near end of context | Changed observation at front |
| --- | ---: | ---: | ---: | ---: |
| Vulkan, 40 expert layers on CPU, checkpoints off | 21.82 s | 0.22 s | 19.66 s | 20.68 s |
| CUDA, same CPU placement, checkpoints off | 14.36 s | 0.22 s | 11.32 s | 12.29 s |
| CUDA, same placement, 8 checkpoints | 14.29 s | 0.43 s | 2.22 s | 13.77 s |
| CUDA, 32 expert layers on CPU, 8 checkpoints | 11.51 s | 0.31 s | 1.69 s | 10.35 s |

Checkpoint variants also use `--checkpoint-min-step 512 --cache-ram 1024`. The final placement keeps eight more expert layers on GPU. Unchanged append-only reuse worked even with RAM cache/checkpoints disabled. Checkpoints added overhead to that small append-only case, while recovering 1,560 tokens of the changed-tail request. A changed leading prefix still lost reuse.

Peak sampled whole-GPU use was 9.56 GiB; minimum available host RAM was 85.53 GiB. Every owned server stopped and no resource guard fired. Sampling is not an allocation guarantee. These sequential, single-sequence tests do not establish concurrent isolation, model quality, longer-context stability or universal rankings. The four-token decode samples are too short for a robust sustained decode claim.

The earlier selection of Vulkan based only on a reported CUDA 13.3 driver versus a 13.5 runtime was overly restrictive. [NVIDIA documents CUDA 13.x minor-version compatibility](https://docs.nvidia.com/deploy/cuda-compatibility/latest/minor-version-compatibility.html), with PTX and newer-feature limitations. The downloaded CUDA build completed the actual model tests on this machine; that result is stronger evidence than comparing version strings alone.

Archive SHA-256 pins:

- CUDA runner: `9498ee96fc0f1864422d0d9cc82edb0d5e604e3dc1b4dc80560d356a5d623a6e`.
- CUDA runtime: `c2bf4cc202bfbaaa7a0b75f5082457c3811326947bb216059b72839d844e9cba`.
- Model pins and original Vulkan archive: [original qualification](qualification-qwen4-35b-2026-12-04/REPORT.md).

## Real coding replay

The same `09-save-state` project fixture exercises source inspection, a scoped edit, related-change review, approved verification, host-managed HTTP smoke, and a protected-worker stop/restart/resume boundary. Each run keeps a ten-minute budget, 32K context, temperature 0, seed 42 and 1,024 output-token limit. Both new runs use the measured CUDA / 32 CPU-expert-layer candidate above.

| Run | End-to-end result | Model responses | Resulting change |
| --- | --- | ---: | --- |
| Original installed Vulkan qualification | Interrupted at 600.73 s; independent code assertions passed | 5 observed responses, last request interrupted | Only `state.cjs` |
| CUDA candidate, project notes still in system message | **Complete, 557.31 s** | 8 | Only `state.cjs` |
| Same CUDA candidate, project observations after history | **Complete, 301.00 s** | 6 | Only `state.cjs` |

Both completed runs passed independent assertions and both approved verification attempts, left unrelated files unchanged, restarted the protected worker without automatic replay, and recorded **13 native process receipts with zero unconfirmed exits and zero tool errors**. Production state hashes matched before/after and owned model servers stopped. The final run sampled 9.56 GiB peak whole-GPU use and 81.00 GiB minimum available RAM; no resource stop occurred.

The final run was about **46% faster** than the first CUDA replay. This is one run per layout, not a statistical distribution or a pure cache-only comparison: changing the prompt also changed model decisions (six responses instead of eight). Actual prompt work confirms reuse separately: the first CUDA replay evaluated 55,569 prompt tokens in about 494 seconds; the final run evaluated 26,667 fresh tokens out of 43,628 input tokens in about 241 seconds. Its full new task scope still required a cold 9,223-token prefill. Actual coding decode was roughly 35 tokens/second, compared with roughly 22 in the original Vulkan qualification.

These runs use no vision projector, whereas the original functional configuration loaded a CPU projector. Backend, expert placement and cache changes are therefore a combined tuning result relative to the original run. Neither MTP nor KV quantization was enabled. The separate desktop/portal journey uses fixture model/tunnel responses; a protected-worker restart is not a Windows reboot or a claim of complete crash recovery for every external server.

## Host-side pass

The synthetic fixture covers one 100-message conversation, 100 such conversations, and one 10,000-message conversation. Every message initially contains 1,024 text characters. Warm timings include real fsync and atomic replacement, but the rendering fixture uses LinkeDOM and measures work rather than a real screen frame rate.

| Area | Finding / action |
| --- | --- |
| Coding requests | Keep trusted scope, approved commands and tool rules in the stable prefix. Move changing project reference data after history, where a server can checkpoint the preceding prefix. Re-measure the exact request after compression. |
| Durable conversation/draft saves | Reuse the exact serialized record already checked against its byte budget. Keep checksums, fsync, atomic rename, runtime receipts and revision checks. |
| Desktop state broadcasts | Coalesce repeated snapshot notifications within one 16 ms window. Run authority/reconciliation hooks immediately. Flush pending state before other events so message creation precedes streamed output. Cancel pending notification work at shutdown. |
| Full remote portal | Project/redact metadata and hash it once per state event, then compute each authorized stream's patch against its own cursor. Check authorization separately for every stream. |
| Timeout diagnostics | Preserve a bounded deadline/cancel cause across the runtime boundary. Classify timeouts and output-loop aborts before generic cancellation. |
| Conversation rendering | Existing 80-message window and incremental node updates already bound visible work. Preserve pagination and stable nodes. |
| Memory / project maps | Existing watcher hints, invalidation, scoped retrieval and 300 ms refresh batching remain. Do not cache permissions or trust stale file evidence. |
| Speech / vision / PDF / sprite workflows | Preserve independent workers, resource handoff and on-demand generation. Functional journeys cover integration; this pass does not measure model-generation speed in every modality. |
| Web assistance / scheduling / optimization | Preserve blocked-page handoff, busy checks, cancellation and transaction rollback. Performance work must not silently replay uncertain actions or run extra optimization experiments in the background. |

The remaining desktop cost is full-state IPC: a 10,000-message profile serializes roughly 11 MB, even though only 80 messages are rendered. Bounded desktop projections would require a coordinated transport change across bootstrap, renderer and action consumers; that is a separate next step. Full-profile writes and startup hydration also grow with saved history. The smaller per-conversation/draft paths help frequent operations but do not remove those scaling limits.

Action acknowledgements also flush pending display state. During the real portal journey, delayed publication exposed an equal-sequence ordering race: an old queued patch could replace a newer bootstrap's conversation list. The browser now ignores patches already covered by its bootstrap sequence. A transport regression test and the repeated actual recall-selection journey cover this case. The failed initial journey is retained locally; it is not counted as a pass.

An interleaved same-path comparison (12 durable writes per implementation, alternating order) measured the long conversation at **66.45 ms previous / 47.34 ms current** p50, about **29% faster**. An earlier interleaved sample measured a 22% reduction; this variation is why the raw measurements and scope are retained. Small conversations changed little. Unpaired full-profile timings also varied despite that code path being unchanged, so those differences are not attributed to this patch. A synthetic burst of 20 display notifications builds one snapshot; ordered events and action acknowledgements deliberately flush earlier.

## Reproduction and evidence

Run the host benchmark without a model:

```powershell
node scripts/benchmark-harness-performance.cjs > .cache/harness-performance-after.json
```

The inference benchmark is opt-in and requires an explicit local config with verified model/server file pins and variants:

```powershell
node scripts/benchmark-inference-reuse.cjs --run --config .cache/qwen4-performance/config.json --output .cache/qwen4-performance/new-run
```

It verifies SHA-256 pins before launch, samples available RAM/VRAM/disk, uses only owned loopback servers and stops them in cleanup. It does not change the installed app or select a production model. Do not reuse an existing evidence directory. Consult [the pinned server options](https://github.com/ggml-org/llama.cpp/blob/b12977/tools/server/README.md) before applying a candidate to another version/model.

This probe is specifically configured for the Qwen4 40-layer MoE fixture and an NVIDIA GPU with at least 10 GiB initially free; it is not the product's general hardware optimizer. The config contains `model`, a `files` array (`file`, `bytes`, `sha256`), and `variants` with `id`, `backend`, `server`, `cpuExpertLayers`, `checkpoints`, and `cacheRamMiB`. Include all model shards and runner artifacts in the pin list; independently verify the backend archives/DLLs as well, because a thin loader executable alone does not identify a CUDA/Vulkan build.

Local raw evidence remains under `.cache/qwen4-performance/` and `.cache/harness-performance-*.json`. It is deliberately excluded from GitHub because profiles and complete transcripts do not belong in source control. A [compact content-free result summary](PERFORMANCE_PASS_2026-12-04.results.json) accompanies this report.

## Final verification

- **1,505/1,505 regression tests passed**, zero failed, skipped or cancelled (275.52 seconds). Command: `node --test --test-concurrency=4 test/*.test.cjs`.
- The first broad run had one obsolete integration assertion expecting project references in the system message. Its replacement checks that both current map and memory arrive after history and stay out of the trusted prefix. The corrected protected-runtime fixture and then the entire suite passed.
- Actual source desktop / authenticated full portal / reopen journey passed via `node scripts/check-remote-full.cjs`. This includes scoped recall selection after the ordering fix, live input/stop, workflow import/review, coding checks, files, maintenance, mobile layout and restart. The tunnel/model are fixtures; no public Funnel was created.
- Native CPU STT/TTS, voice selection/sample, preserved draft, two automatic hands-free turns and headphone interruption passed via `node scripts/check-packaged-voice.cjs --source --hands-free --interruptions --audio-fixture .cache/handsfree-interrupt.wav`. Chromium used recorded microphone input and muted playback; physical microphones, speakers and mobile hardware were not qualified by this test. Owned native workers stopped.
- Source fingerprint for the final real coding replay and native voice check: `bdb28020c348d818ecfe32a98ac60198c41c742948ffdc101a3cb83b16c87ed2`.
- Production state SHA-256 remains `9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`; installed 0.54.4 archive remains `7ff4f02d19320e1e9c300ab55af681da9c255cc3ed7755f6521124e977a73938`. No new installer was built or promoted, startup settings were not changed, and Windows was not rebooted.
