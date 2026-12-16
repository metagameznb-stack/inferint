# Linux adapter parity plan — speech, image generation, vision

Status: M1+M2+M3+M4 done (speech, Klein image-gen and vision-bundle parity on Linux, all verified end-to-end); M5 = owner-attended qualification.
This document does not authorize production promotion. Baseline: main `0154b51`,
Inferint source 0.54.4, Linux update-acceptance evidence 2026-12-16
(`docs/evidence/linux-update-acceptance-2026-12-16/`).

Owner direction (2026-12-16): bring every platform-pinned adapter up to Linux
parity, without increasing perplexity or degrading output quality; where .NET 10
already runs on Windows, use it for the remaining functions and for Linux.

## Quality guardrail (applies to every milestone)

- **Engines and models never change per platform.** Windows and Linux stage the
  same engine versions (sherpa-onnx 2.0.1, NeMo-Speech.cpp 0.3.0) and the same
  platform-neutral weights (Nemotron speech GGUF, Kokoro ONNX, Magpie TTS GGUF,
  Silero VAD GGUF). Parity work touches host plumbing only — no engine swaps,
  no re-quantization, no per-platform fallbacks that alter audio or ASR output.
- **Wire formats stay byte-identical.** The speech hosts keep the existing
  stdin/stdout JSON protocol; `WorkerJson.cs` (already golden-tested for the
  worker wire format) replaces .NET Framework's `JavaScriptSerializer`.
- Every milestone lands with suite-green evidence and a headless smoke on this
  host before any owner-attended step.

## Inventory: what is platform-pinned today

| Adapter | Windows mechanism | Linux gap | Engine/model portability |
|---|---|---|---|
| Kokoro TTS host (`InferintSpeech`) | .NET Framework csc build; `sherpa-onnx-c-api.dll`; kernel32 `SetDllDirectory` | net10.0 csproj + `.so` resolution | sherpa-onnx 2.0.1 has official linux-x64 shared builds; Kokoro ONNX models identical |
| Magpie TTS host (`InferintMagpie`) | same toolchain; `nemo_speech_tts.dll` | same | NeMo-Speech.cpp 0.3.0 (verify linux prebuild or build from source) |
| Speech supervisor | .NET Framework; Win32 Job Object kill-on-close | net10.0 + Linux containment (EOF kill; cgroup hardening) | none (process plumbing) |
| Speech staging (`stage-speech-profiles.cjs`) | win32/x64 hard gate; `nemo-speech.exe` default | linux-x64 branch; `nemo-speech` default | model files identical |
| ASR (`nemo-speech`) | Windows prebuild 0.3.0 cpu/cuda | Linux prebuild/source build of same version | Nemotron GGUF + Silero VAD identical |
| Klein image gen (in-app `klein-local`) | pinned `sd-cli.exe` + PowerShell process watch | Linux runtime archive pin + `/proc`-based watch; backend `rocm0` (Vulkan build no longer on host) | same sd-cli recipe; qualified headless 2026-12-16 (12/12 frames ~7.2s) |
| Vision bundle | `launch.cjs` target gate stages win binaries | stage linux-x64 vision binaries | models platform-neutral |
| Speech worker launch (`native.cjs`) | cwd=runtime dir | add `LD_LIBRARY_PATH` for `.so` dependencies on Linux | none |

## Milestones

### M1 — Speech hosts on .NET 10, cross-platform (DONE 2026-12-16)
- `InferintSpeech.csproj`, `InferintMagpie.csproj`, `InferintSpeechSupervisor.csproj`:
  net10.0 self-contained single-file, RID-conditional compile items, mirroring
  `InferintWorker.csproj` / `InferintSupervisor.csproj`.
- Shared host sources keep the wire protocol; platform partials own the native
  library name and directory preparation (`SetDllDirectory` on Windows,
  `NativeLibrary` resolver on Linux). Windows supervisor keeps Job Object
  semantics; Linux supervisor gains a Linux containment partial.
- `build-speech.cjs` becomes a `dotnet publish` driver (build-native pattern,
  receipts with sha256) instead of `csc.exe`; `npm run build:native` unchanged.
- Acceptance: linux-x64 publishes on this host with receipts; win-x64
  cross-publish verified; full suite green (hosts are fixture-injected in
  tests, so this is a no-regression check); wire-format goldens untouched.
  - Evidence (2026-12-16, .NET SDK 10.0.404, node v24.14.0):
    - linux-x64 publish: InferintSpeech / InferintMagpie /
      InferintSpeechSupervisor, self-contained, receipts under
      `.cache/speech-build/linux-x64/` (gitignored).
    - win-x64 cross-publish from Linux: all three `.exe` publish clean
      (Windows partials — SetDllDirectory, Job Object — compile under net10).
    - Linux supervisor containment: child killed on stdin EOF, exit 0.
    - Wire-protocol smoke on Linux: invalid-config and missing-.so error
      paths return identical JSON to Windows; `NativeLibrary` resolver loads
      `libsherpa-onnx-c-api.so` by absolute path.
    - End-to-end Kokoro TTS on Linux: sherpa-onnx v2.0.1 linux-x64 shared +
      kokoro-int8-multi-lang-v1_0 → `ready` (24 kHz, 54 speakers), 3.75 s
      synthesis, 22 streamed PCM chunks, speech-like waveform (RMS 1751).
    - Platform gate: 1582 tests / 1560 pass / 0 fail / 22 platform skips —
      identical to the 2026-12-16 morning baseline (no regressions).

### M2 — Linux speech runtime + staging (DONE 2026-12-16)
- Stage sherpa-onnx v2.0.1 linux-x64 shared and NeMo-Speech.cpp 0.3.0 linux
  (CPU first; CUDA later, matching the Windows cpu/cuda pair) into
  `.cache/speech/`, SHA-pinned like the Windows bundle. Confirmed available
  (2026-12-16), exact-version parity with the Windows pins:
  - `https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.1/sherpa-onnx-v2.0.1-linux-x64-shared-lib.tar.bz2`
  - `https://github.com/NVIDIA/NeMo-Speech.cpp/releases/download/v0.3.0/nemo-speech-0.3.0-linux-x86_64-cpu.tar.gz`
    (cuda/cuda12/cuda13/vulkan variants also published for the same tag)
- `stage-speech-profiles.cjs` linux-x64 branch; `deployment.cjs` target/asr
  defaults for linux; `native.cjs` `LD_LIBRARY_PATH` on Linux launches (Kokoro
  spawn done in M1; NemoWorker env follows staging).
- Acceptance: headless Kokoro TTS synthesis smoke on this host (same model
  files as Windows bundle, verified by hash), ASR file-input smoke if the
  NeMo Linux build qualifies; suite green.
  - Progress: `prepare-speech.cjs` + `stage-speech-profiles.cjs` are now
    cross-platform (win32/x64 and linux/x64 gates, platform-pinned native
    runtime assets, identical model assets and pins on both platforms).
  - Silero VAD sidecar re-derived on Linux from the documented provenance
    (ggml-org/whisper-vad @ 9ffd54a1 → NeMo-Speech.cpp 20999cc9 converter,
    NumPy 2.5.5 + gguf 0.19.0): byte-identical to the Windows pin
    (1,240,224 bytes, sha256 7adbffd7…cb661). Deterministic reproduction.
  - NeMo-Speech.cpp 0.3.0 linux-x86_64-cpu verified runnable on this host
    (ldd clean via $ORIGIN/../lib rpath; `--help` OK).
  - Acceptance (2026-12-16, `resources/parity/linux-speech-m2-2026-12-16/`):
    bundle.json target linux/x64 with 3 profiles (english-stt-cpu,
    english-tts-cpu, english-tts-kokoro); production-class roundtrip —
    KokoroWorker synthesized 3.75 s @ 24 kHz (RTF 0.35), NemoWorker
    (Nemotron 0.6B q8_0, CPU, startup 1.55 s) transcribed it back with
    word recall 12/12 (exact text match). Same engine versions and
    hash-identical model files as the Windows bundle → quality parity is
    structural. Windows-side behavioral re-verification on real hardware
    remains an owner step (TheComputer SSH currently refused).

### M3 — Klein image-generation Linux adapter — DONE 2026-12-16
- Platform branch in `klein.cjs`: pinned Linux runtime archive (ROCm sd-cli,
  currently qualified on host), `/proc`-based process watch instead of
  PowerShell CIM, backend detection (`rocm0`).
- Acceptance: in-app service harness generates a 12-frame sheet on Linux with
  output matching the headless tool path; suite green.
- **Delivered**: `assets.linux.json` (same release `master-1163-0915ceb` + identical
  model hashes as Windows; ROCm archive pin `5d8aa86a…f22c`, 334,657,768 B; Linux
  extract policy: `build/bin/` prefix strip, 2 GB budget vs Windows 256 MB).
  `local-assets.cjs`: parameterized extract policy, `roles()`=`["gpu"]` on Linux,
  `sd-cli` executable name, PowerShell probe Windows-only. `klein.cjs`: `ROCm\d+`
  backend pattern, ROCm device labels, `/proc` recovery watch (`linuxNativeMatches`).
- **Acceptance evidence** (`resources/parity/linux-klein-m3-2026-12-16/`): 12/12 frames
  via `avatar-sheet.cjs` on the pinned archive, backend `ROCm0` (gfx1151), totalMs
  102,649 (~8.6 s/frame; frame 0 19.0 s incl. load); frame 0 visually verified clean.
  Platform gate: 1585/1563/0/22 (exit 0), +3 new Linux sprite tests.
- Remaining: in-app GUI generation on a real desktop session = M5 owner step.

### M4 — Vision bundle Linux staging — DONE 2026-12-16
- `launch.cjs` gate satisfied by staged linux-x64 vision binaries; models
  verified identical to Windows pins.
- **Delivered**: official llama.cpp `b11960-bin-ubuntu-x64` tarball pinned in
  `resources/vision/runtime-linux-cpu.json` (61 files; `llama-server --version`
  reports build 11960 / commit 8642541b2 — same engine version as the qualified
  Windows CPU runtime pin). `build-vision.cjs` publishes the linux-x64
  `InferintVisionSupervisor` (.NET 10, `SpeechSupervisor.Linux.cs`, identical
  wire protocol; Windows csc.exe path unchanged). `stage-vision.cjs` gained a
  Linux branch (materializes soname symlinks as real copies; verifies every
  file against the inventory). Models/OCR staged by the platform-neutral
  `prepare-vision.cjs` — all hashes byte-identical to the Windows pins.
- **Acceptance evidence** (`resources/parity/linux-vision-m4-2026-12-16/`): real
  VisionWorker path (supervisor → llama-server → describe) under
  `systemd-run --user --scope`. gemma4-e2b-q4 (default profile) matched all
  three fixture expectations exactly (E42/do-not-delete, INV-2048/$25.00,
  NO TEXT); smolvlm-500m-q8 correct on content. Platform gate 1585/1563/0/22.
- Remaining: in-app GUI vision analysis on a real desktop session = M5 owner step.

### M5 — Owner-attended qualification (not agent-completable)
- Real-desktop microphone capture, keyring unlock dialogs, hands-free turns.
- Physical boot/login requires an owner-directed reboot (standing directive:
  none). Production promotion is a separate owner decision.

## Non-goals

- No production install, no reboot, no engine/model changes, no new speech
  profiles beyond the pinned Windows equivalents, no CUDA-on-Linux speech
  until M2 CPU path qualifies.