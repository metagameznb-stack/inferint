# Local speech qualification

This is an English **source preview**, with real native inference and a real Electron desktop/runtime path. It does not qualify a packaged speech release or change the installed 0.23.0 app.

| Evidence | Result and scope |
| --- | --- |
| [Summary](result.json) | Current source receipt and explicit limits |
| [Full native regression](regression-native-final.log) | 605 passed / 0 failed on native Windows, before the CPU-default/platform-bundle changes |
| [Current targeted checks](shared-resources-targeted.log) | 47 passed / 0 failed; CPU default startup, explicit CUDA persistence, foreign OS rejection, Linux executable naming, and capture cancellation |
| [Earlier targeted checks](targeted-final.log) | 44 passed / 0 failed |
| [Earlier native regression](regression-native.log) | 604 passed / 0 failed |
| [Earlier sandbox regression](regression-sandbox.log) | 592 passed / 12 failed; retained separately rather than relabeled |
| [Initial native comparison](baseline-result.json) | CPU/GPU Nemotron on one historical recording and four generated phrases; Kokoro CPU synthesis |
| [Magpie comparison](baseline-magpie.json) | Actual CPU/CUDA synthesis; cold first request separated from warmed phrases |

The summary links the latest successful desktop run. That run uses a CPU-only Windows bundle, the actual main process, preload, renderer, runtime utility process, pinned models, native workers, Chromium audio capture and Web Audio playback. It asserts CPU recognition and synthesis defaults. Its microphone input is the public JFK sample through Chromium's fake audio device; playback is muted. It verifies that the transcript reaches an editable draft without sending a user request, completed assistant read-aloud and stop work, voice selection works, permissions deny microphone use after the session, compatible local model import is probed and selectable, revocation blocks synthesis, and abrupt runtime failure stops its native workers. Its screenshot is saved beside its JSON receipt. Optional CUDA profiles were restaged afterward for explicit selection; that does not change fresh CPU defaults or this receipt's CPU-only scope.

The [resident-model and Linux decision](../decisions/2026-11-18-speech-resources-and-linux.md) defines the resource policy and remaining portability work. Neither this CPU-only desktop run nor the isolated CUDA benchmark qualifies speech alongside an actively running resident chat model. Linux path/target unit checks on Windows are not native Linux acceptance.

The 272 ms finish-button-to-draft figure reported during development was one observed desktop run. It is not a p95 or a physical microphone latency claim. Likewise, Magpie's roughly 20 ms warmed first-PCM results came from a small isolated native sample. Native timings exclude a complete user voice turn through an LLM and physical audio hardware.

Run unit and desktop checks from the E: workspace:

```powershell
node --test test/speech.test.cjs
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/run-speech-app.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/run-speech-regression.ps1
```

The desktop launcher creates a fresh test profile per run and checks actual native PIDs after exit. It requires desktop execution permission. The full regression suite includes Windows process ownership, AppContainer and link checks that need native OS access. Models and output remain under this workspace; system executables can reside on C:.

Open release gates: physical microphone/output devices, broad clean/noisy/accented and domain speech, silence/music/echo corpora, human naturalness and critical-entity scoring, real chat-model prefill/decode contention, packaged installation/rollback and Linux. Full-duplex voice conversation, wake words, cloud providers and file transcription are outside this source increment. Compatibility probes do not establish alternative-language accuracy.
