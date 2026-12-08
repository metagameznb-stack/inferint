# Alpha support matrix

## Current platform status

Parity implementation includes the [P3 process/startup checkpoint](PARITY_P3.md),
with native install/update/remove and [P0 GNOME/keyring evidence](PARITY_P0.md)
still pending. The production installation has not been updated.
The current source/build counts are shown below; physical desktop, model and
boot acceptance remain separate from CI and WSL evidence.

The latest [P3 clean CI run](https://github.com/metagameznb-stack/inferint/actions/runs/47584617298)
passed 1,569 Windows checks (6 platform skips) and 1,553 Ubuntu checks (22 platform
skips), with zero failures and successful core-preview package builds. These
source/build gates do not qualify native GNOME desktop or model-bundle behavior.

The source command worker targets **.NET 10** and supports Windows x64 and Linux
x64. `scripts/build-native.cjs` routes both targets through `dotnet publish`;
the worker no longer uses the Framework compiler or a custom Windows manifest.
Windows-specific worker sources are excluded from the Linux build.

| Component | Windows x64 | Linux x64 |
| --- | --- | --- |
| Command worker | Native Job Object execution; existing AppContainer/account providers | Current-user execution through a systemd user manager and cgroup v2; no unrestricted fallback |
| Runtime crash recovery | Named-pipe restart checks pass | Abstract Unix socket is released on crash; restart, exclusive writer and authentication checks pass |
| Source regression suite | 1,569 passed, 6 platform skips, zero failures; clean standard-user CI | 1,553 passed, 22 platform skips, zero failures; clean Ubuntu 24.04 CI |
| Full desktop, media and hardware qualification | Windows/NVIDIA pilot evidence below; source desktop/portal/restart checks pass | Not qualified by the worker/source tests |
| Packaging and launchers | Existing Windows NSIS and PowerShell/CMD paths; portable release driver | Engineering core-preview `.deb` and `.tar.gz`, desktop entry and launcher; WSLg packaged smoke only; native desktop startup acceptance pending |

The release driver now selects per-platform targets with checksum-pinned build
tools and no developer-drive Electron path. Linux core previews exclude the model
bundles awaiting P5; they do not establish full desktop/media parity. The independent startup supervisor now also uses .NET 10 on both platforms.
Linux user-service controls and the shared [background core](PARITY_P3_HEADLESS.md)
are engineering work. The core waits for OS-protected storage. The reviewed
[Windows boot provider](PARITY_P3_BOOT.md) is implemented; native account/storage,
GNOME desktop and physical pre-login qualification remain pending.
Linux worker support does **not** establish Linux desktop/installer support,
macOS support, or AMD/Intel acceleration qualification.
See [worker build and requirements](DOTNET_WORKER.md) and the
[current qualification results](WORKER_NET8_QUALIFICATION.md).

## Earlier pilot evidence

**Later unshipped 0.54.0 source:** the expanded coding workflow now includes
[M4 project memory](PROJECT_MEMORY.md), with scoped local retrieval and a separate
incremental vector cache. See [M4 acceptance](qualification-0.54.0/PROJECT_MEMORY_M4.md).
[M5 checks and blockers](PROJECT_CHECKS.md) are now implemented and
[source-qualified](qualification-0.54.0/PROJECT_CHECKS_M5.md).
[M6 measurement/source acceptance](qualification-0.54.0/PROJECT_CODING_M6.md) is complete
for review. Fresh expanded-alpha packaging and independent-PC qualification remain
pending. Coding quality remains experimental.

The M6 source comparison on llama.cpp build 11960 / Windows / RTX 5070 Ti used
Qwen3.5 4B Q4_K_M and Phi-4 Mini Q4_K_M. Qwen solved 14/20 in each first-pass arm;
the updated workflow was slower. Phi did not execute reliable structured tools on
this stack and is **not qualified for autonomous coding** by this evidence.
Three Qwen public completions failed independent checks. This does not qualify
other quantizations, templates, servers or hardware, nor establish general model
quality. Source UI/native/restart checks passed; read the report's limits before
choosing a coding model or treating a test pass as complete behavioral coverage.
The older build evidence below is not qualification of the expanded source.

Build 0.51.0. Windows 11 x64 pilot. Support is conditional on the installed server/model version and explicit ownership.

| Server | Pilot tier | Discovery | Stage | Request apply | Owned restart | Native controls | Deployment provider |
| --- | --- | --- | --- | --- | --- | --- | --- |
| halogen | experimental | native passive fingerprint | yes | mapped keys | conditional | request controls; no inferred native lifecycle authority | no |
| koboldcpp | experimental | native passive fingerprint | yes | mapped keys | conditional | request controls; no inferred native lifecycle authority | no |
| llama.cpp | primary pilot | native passive fingerprint | yes | mapped keys | conditional | mapped subset; version/model checks apply | provider-specific |
| lmdeploy | declared launch | explicit adapter selection | yes | mapped keys | conditional | request controls; no inferred native lifecycle authority | no |
| lmstudio | primary pilot | native passive fingerprint | yes | mapped keys | conditional | mapped subset; version/model checks apply | provider-specific |
| mlx-lm | declared launch | explicit adapter selection | yes | mapped keys | conditional | request controls; no inferred native lifecycle authority | no |
| ollama | primary pilot | native passive fingerprint | yes | mapped keys | conditional | mapped subset; version/model checks apply | provider-specific |
| sglang | experimental | native passive fingerprint | yes | mapped keys | conditional | request controls; no inferred native lifecycle authority | no |
| strata | experimental | native passive fingerprint | yes | mapped keys | conditional | mapped subset; version/model checks apply | provider-specific |
| tabbyapi | experimental | native passive fingerprint | yes | mapped keys | conditional | request controls; no inferred native lifecycle authority | no |
| tgi | experimental | native passive fingerprint | yes | mapped keys | conditional | request controls; no inferred native lifecycle authority | no |
| vllm | experimental | native passive fingerprint | yes | mapped keys | conditional | request controls; no inferred native lifecycle authority | no |
| OpenAI / Anthropic compatible | generic | protocol/model evidence | yes | mapped keys | conditional | no inferred native ownership; explicit owned launch required | no |

## App features

| Feature | Included scope | Qualification and limits |
| --- | --- | --- |
| Automatic local discovery / executable setup | Known/saved/listening local endpoints; reviewed owned launch; user-selected executable and compatible model | Packaged alpha onboarding recipe; native picker/confirmation selections simulated |
| Chat / universal composer | Streaming, cancellation, Auto/Chat/Coding; supported file, image, audio and document inputs | Existing source/packaged fixtures; native model modality and content fidelity vary |
| Large PDF / Office import | Bounded extraction, page/text/time/resource budgets and partial coverage; PDF admission ceiling 2 GiB | A ceiling is not qualification of every document at that size; Office macros do not run |
| Speech / vision / motion | Bundled local defaults, explicit sources and resident/custom routes; bounded CPU/GPU admission | 0.50 packaged native checks on this NVIDIA host; alpha device/driver tests on other PCs pending |
| Memory / master prompt | Scoped notes, keyword/vector retrieval, editable versioned standing instructions | Local embedding resources included; retrieval quality is workload-dependent |
| Coding / tool actions | Approved workspace, fixed command recipes, verification and review | Account privileges and isolation policy matter; not unrestricted automatic execution |
| Web assistance | No required paid search API; blocked-page handoff and scoped helper/manual resume | User may need login/CAPTCHA; sessions and site access can expire |
| Optimization | Resource assessment, staged settings and admitted measured trials | A trial is specific to server/model/hardware/workload; no universal best-settings claim |
| Recovery / snapshots | Portable saved conversation/task state; rebuilt context; uncertain actions require reconciliation | Native KV reuse only under qualified llama.cpp conditions; no arbitrary mid-stream restoration |
| Backup / configured deployment | Reviewed private GitHub setup snapshots and provider-specific full offline export | External assets, ownership, credentials and destination hardware require explicit handling |
| Startup / notifications | Existing optional Windows user-session supervision; isolated alpha does not register production notification shortcut | No reboot or boot-service qualification of this alpha; no automatic startup enablement |

## What these labels mean

- **staging**: review/save a proposal; no application implied
- **requestApply**: compiler exists; host guards and supported native keys still apply
- **ownedRestart**: only a verified Inferint-owned process, mapped launch and reviewed restart
- **deploymentProvider**: provider code exists; destination acceptance and closure still apply

## Experimental

- MTP/speculative decoding: model weights, native implementation and runtime effect require separate proof
- YaRN/context extension: declared ceiling is not quality or memory qualification
- Native KV restore: qualified llama.cpp conditions only
- Full Linux/macOS desktop deployments and AMD/Intel acceleration: not qualified by this Windows/NVIDIA pilot; Linux command-worker/source qualification is recorded separately above
- Native server installation/deployment is provider-specific
- Windows toast activation is not registered by the isolated alpha launcher

## Outside this alpha

- Messaging channel catalog entries do not ship Telegram/Slack/Discord integration
- No automatic driver, server or chat-model download
- No blanket verification of all 53 setting categories

## Model/settings inventory

- Native model context limit (`context.native_max`): passive evidence; unknown when not reported
- Advertised model context ceiling (`context.model_max`): passive evidence; unknown when not reported
- Advertised input-token ceiling (`context.input_max`): passive evidence; unknown when not reported
- Active context per request/slot (`context.active`): passive evidence; unknown when not reported
- Configured context size (`context.size`): passive evidence; unknown when not reported
- Advertised output-token ceiling (`generation.output_max`): passive evidence; unknown when not reported
- Reply-token budget (`generation.max_tokens`): passive evidence; unknown when not reported
- Minimum output tokens (`generation.min_tokens`): passive evidence; unknown when not reported
- Thinking/reasoning effort (`reasoning.effort`): passive evidence; unknown when not reported
- Thinking mode (`reasoning.enabled`): passive evidence; unknown when not reported
- Thinking-token budget (`reasoning.budget`): passive evidence; unknown when not reported
- Reasoning output format (`reasoning.format`): passive evidence; unknown when not reported
- Include reasoning output (`reasoning.include`): passive evidence; unknown when not reported
- Temperature (`sampling.temperature`): passive evidence; unknown when not reported
- Top-p (`sampling.top_p`): passive evidence; unknown when not reported
- Top-k (`sampling.top_k`): passive evidence; unknown when not reported
- Min-p (`sampling.min_p`): passive evidence; unknown when not reported
- Typical-p (`sampling.typical_p`): passive evidence; unknown when not reported
- Top-a (`sampling.top_a`): passive evidence; unknown when not reported
- Tail-free sampling (`sampling.tfs_z`): passive evidence; unknown when not reported
- Repetition penalty (`sampling.repeat_penalty`): passive evidence; unknown when not reported
- Repetition window (`sampling.repeat_window`): passive evidence; unknown when not reported
- Presence penalty (`sampling.presence_penalty`): passive evidence; unknown when not reported
- Frequency penalty (`sampling.frequency_penalty`): passive evidence; unknown when not reported
- Random seed (`sampling.seed`): passive evidence; unknown when not reported
- Stop sequences (`sampling.stop`): passive evidence; unknown when not reported
- Token biases (`sampling.logit_bias`): passive evidence; unknown when not reported
- Mirostat sampling (`sampling.mirostat`): passive evidence; unknown when not reported
- DRY repetition sampling (`sampling.dry`): passive evidence; unknown when not reported
- XTC sampling (`sampling.xtc`): passive evidence; unknown when not reported
- Multi-token prediction (MTP) (`speculation.mtp`): passive evidence; unknown when not reported
- Speculative decoding (`speculation.enabled`): passive evidence; unknown when not reported
- Speculation method (`speculation.method`): passive evidence; unknown when not reported
- Draft model (`speculation.draft_model`): passive evidence; unknown when not reported
- Draft-token count (`speculation.draft_tokens`): passive evidence; unknown when not reported
- Draft acceptance thresholds (`speculation.acceptance`): passive evidence; unknown when not reported
- KV-cache precision (`cache.quantization`): passive evidence; unknown when not reported
- KV key precision (`cache.key_precision`): passive evidence; unknown when not reported
- KV value precision (`cache.value_precision`): passive evidence; unknown when not reported
- Prefix/prompt caching (`cache.prefix`): passive evidence; unknown when not reported
- KV offload (`cache.offload`): passive evidence; unknown when not reported
- Flash attention (`compute.flash_attention`): passive evidence; unknown when not reported
- GPU/CPU layer placement (`compute.gpu_layers`): passive evidence; unknown when not reported
- Device selection (`compute.devices`): passive evidence; unknown when not reported
- GPU memory fraction (`compute.memory_fraction`): passive evidence; unknown when not reported
- Concurrent requests/slots (`compute.parallel`): passive evidence; unknown when not reported
- CPU generation threads (`compute.threads`): passive evidence; unknown when not reported
- CPU prefill threads (`compute.prefill_threads`): passive evidence; unknown when not reported
- Batch size (`compute.batch`): passive evidence; unknown when not reported
- Micro-batch size (`compute.microbatch`): passive evidence; unknown when not reported
- RoPE/context-extension method (`context.rope_scaling`): passive evidence; unknown when not reported
- Context-extension factor (`context.rope_factor`): passive evidence; unknown when not reported
- YaRN original context (`context.yarn_original`): passive evidence; unknown when not reported
