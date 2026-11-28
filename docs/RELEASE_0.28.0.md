# Inferint 0.28.0 — webcam and microphone

Co-work now accepts a selected webcam as its visual target and microphone dictation as an editable question. Start webcam preview requests video only; Ask/OCR and sampled live assistance use the existing resident-first Vision routing, Gemma 4 E2B secondary, or user profile. Preview itself loads no model. Speech uses its existing independently selected resident/local/custom STT source, CPU/GPU headroom policy and shared idle-model prompts.

Device selectors, preview, listening state and Stop/Cancel controls are explicit. A question transcript replaces the question field, never sends chat or applies an action. Webcam observations cannot propose or dispatch desktop controls. Camera and microphone use separate grants tied to the main app document; the co-browser has no device access. Stop, revocation, hiding/leaving Co-work, disconnect and the camera's ten-minute limit release tracks. Delayed device startup after cancellation is discarded and its tracks stopped.

Frames are pulled only when needed, bounded to 1280 pixels and 2 MiB, then passed through transient encrypted visual assets. Sampled live mode retains one waiting frame and yields inference to speech. No webcam recording or audiovisual synchronization is implemented. Existing chat dictation, spoken replies, local video excerpts and action review remain available.

Validation:

- 665 regression tests passed (`qualification-0.28.0/tests-final.log`); 35 final affected checks passed, including the additional delayed-authorization case (`qualification-0.28.0/final-focused-tests.log`).
- Package source and all 495 pinned model/runtime resources checked; manifests remain relocatable. Source implementation/package hashes are in `qualification-0.28.0/package-integrity.json`.
- Isolated Chromium fake camera and recorded microphone input exercise the production permission handlers and capture pipeline. Acceptance checks include video-only capture, mixed-request denial, question transcription without sending, sampled vision, stop/revoke/view-change cleanup and cancellation while device startup is pending. Physical user devices are not activated by these tests.
- Real Qwen3.5-4B resident plus GPU Gemma 4 E2B passed browser, PC, video and simulated webcam cases (`qualification-0.28.0/models-feef388a/result.json`). Both read E42 from the simulated webcam frame; observed request times were about 1.74 s for the resident and 3.71 s for Gemma in this run. These are fixture observations, not general latency or accuracy guarantees. The resident answered with the secondary loaded, and transient assets were removed.
- MP4/H.264/AAC and WebM/VP8/Opus decode/seek/distinct-scene regressions passed (`qualification-0.28.0/media-formats.json`).

Final packaged Co-work acceptance passed, including late-start cancellation, the microphone-off label and zero renderer errors (`qualification-0.28.0/cowork-0009e25a/cowork-release.json`). Packaged Vision/Speech/idle acceptance passed on the preceding candidate (`qualification-0.28.0/packaged-3a93d016/vision-release.json`), including CPU/GPU workers, resident audio, the 30-second prompt, unanswered-minute unload and kept-worker resource reclamation. The final package differs only in `speech-panel.js` microphone-off status text and the matching Co-work assertion; archive/source continuity is verified in `qualification-0.28.0/runtime-continuity.json`. Model/runtime code and native executable hashes match that accepted candidate.

Installed and opened 0.28.0 through the normal launchers. Conversation and runner-settings hashes were unchanged; 0.27.0 remains available and the profile/launcher backup is `.change-backups/before-0.28.0-97925939`. See `qualification-0.28.0/deployment.json`. The installed Co-work controls were checked through the desktop UI with capture disabled; no physical device was started.

The shared device layer uses Electron MediaDevices, canvas and AudioWorklet. Linux hardware/model-worker qualification remains pending; this Windows release does not certify physical device drivers, OS permission settings or Linux native PC control.

See [Co-work usage](COWORK.md).
