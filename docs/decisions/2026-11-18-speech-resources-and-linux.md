# Speech alongside a resident model, Windows and Linux

Status: accepted implementation constraint, 2026-11-18. The owner requires speech to coexist with another GPU-resident model and the core system to remain feasible on Linux. This extends [the platform strategy](0001-platform-strategy.md).

## Resource policy

Updated in 0.25.0: fresh speech settings route STT and TTS independently to a confirmed capable resident. Confirmed unsupported capabilities load local Nemotron/Magpie on request. Unknown/offline capabilities require an explicit source. Existing profile selections migrate to explicit custom choices with their compute mode preserved. Automatic local compute checks measured headroom with working allowance and a 2 GiB reserve, chooses CPU when necessary, and guards the reserve during residency. CPU and GPU remain explicit options; Kokoro is CPU only. Updated in 0.26.0: workers prompt after 30 seconds idle, then retain the model for another minute if unanswered or until another function needs resources. Keep until needed opts out of the idle timeout while permitting resource handoff. See [speech usage and current execution evidence](../SPEECH_MODELS.md).

CUDA speech is an optional shared-resource lane. It does not imply that the GPU is free: the resident chat model's weights, KV cache at the configured context/concurrency, workspace/activations, embedding model, display and driver allocations all count. A weight-file size or idle free-VRAM snapshot cannot establish safe headroom. Pausing background embedding work does not establish that another model has released its resident memory. The application does not evict or reconfigure the chat model to make speech fit.

The initial isolated CUDA Magpie timing was not a shared-GPU qualification. The 0.25.0 routing sample now covers real Nemotron/Magpie alongside Qwen and idle unloading; representative peak-context contention remains unqualified. Before recommending that lane, measure peak VRAM and RAM, CPU load, ASR finalization, first TTS audio, sustained synthesis and underruns alongside the actual resident model at representative maximum context. Include simultaneous chat prefill/decode, background work, long replies, repeated turns, cancellation and memory pressure. Report the resident model/quantization/context, both speech profiles and all runtime versions. Keep failure explicit; do not silently switch compute modes or unload the user's model.

CPU defaults trade GPU capacity for CPU time and RAM bandwidth. The small Magpie CPU sample had roughly 0.5–0.6 seconds to warmed first PCM and real-time factor around 0.9–1.0. That does not meet the proposed sustained RTF ≤0.5 release target. CPU-only speech still needs shared-workload qualification and may need a faster/quantized synthesis profile. No responsiveness guarantee follows from selecting CPU.

## Shared core and native boundary

The shared runtime owns profile selection, capability checks, transcript reconciliation, bounded PCM queues, spoken-text rendering and playback acknowledgements. The Electron renderer owns capture/playback through browser audio APIs. Native inference is a separate worker protocol. Keep these interfaces shared across Windows and Linux; keep process lifetime, native libraries, package paths and desktop permissions in OS adapters.

Bundles now declare target OS/architecture. The service rejects a bundle for another target before launching workers. ASR executable names come from runtime metadata rather than an embedded `.exe` path. CPU defaults and the worker-facing control flow do not depend on CUDA or PowerShell.

The current native hosts are **Windows implementations**: .NET Framework, `SetDllDirectory`, Windows DLL names and a Job Object supervisor. Staging also selects Windows x64 assets. These are not Linux binaries, and the current speech source preview does not run on Linux yet. A manifest with a Linux target label is not evidence of a working Linux adapter.

Linux feasibility rests on upstream native implementations, not on Wine: [NeMo-Speech.cpp 0.3.0 build instructions](https://github.com/NVIDIA/NeMo-Speech.cpp/blob/v0.3.0/docs/build.md) and [releases](https://github.com/NVIDIA/NeMo-Speech.cpp/releases/tag/v0.3.0) cover Linux; [sherpa-onnx Linux instructions](https://k2-fsa.github.io/sherpa/onnx/install/linux.html) cover CPU builds. The planned Linux implementation uses their C APIs/native server while retaining Inferint's bounded worker messages and shared service.

Linux delivery requires:

- Native TTS hosts using the same protocol, linked against pinned Linux libraries; no Windows .NET Framework dependency in that package.
- A Linux supervisor that handles runtime death/EOF and kills its owned process tree, with tested parent-death races. Retain authenticated loopback and Linux `/proc` port-owner verification; do not bypass ownership checks.
- Separate pinned Linux runtime/host manifests, executable permissions, `.so` dependency validation, provenance and notices. Model data can be reused where compatible; executable manifests are platform-specific.
- Native Electron audio/permission tests on PipeWire/PulseAudio, input/output switching and loss, hidden-window cancellation, revocation, crash cleanup and CPU-only operation. CUDA is a separate optional test, and AMD/Strix Halo acceleration needs its own qualification.
- A Linux package/clean-machine check and the same accuracy, listening and resident-model contention gates used on Windows. Simulated target/path unit tests on Windows do not count as native Linux acceptance.

No Linux tools, VM, permission changes or installed-app migration are performed as part of recording this constraint. Linux execution belongs in a suitable native/CI environment as described by the platform strategy.
