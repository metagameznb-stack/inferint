# Inferint 0.27.0

Installed locally on 2026-11-18 through Start-Inferint.cmd / Start-Inferint.ps1, using dist-0.27.0/win-unpacked/Inferint.exe and the existing desktop-data profile. The new Co-work page was visually confirmed with capture disabled. No normal-profile message, image, microphone recording, browser session or inference was requested during deployment.

## Delivered first version

- Isolated single-window web co-browsing with page structure, screenshots, reviewed navigation/click/text/scroll actions and post-action observations. Personal browser profiles are not attached.
- Selected-window Windows assistance using bounded UI Automation patterns and window/process identity checks. Unsupported controls/capture surfaces report errors. Activation is best effort; actions do not use global keyboard/mouse injection.
- Local MP4/WebM sampled-frame analysis with timestamps, separate audio-excerpt transcription and explicit unobserved intervals. The decoder is a network-denied Chromium sandbox. Audio excerpts decode silently in real time and do not require a microphone grant.
- Explicit sampled live assistance with a persistent Stop indicator, unchanged-frame suppression, newest-only waiting work, bounded duration and cooperative speech priority. Model suggestions never apply actions automatically.
- Existing resident-first/Gemma/custom routing, GPU headroom and 30-second idle prompt plus 60-second unanswered grace policy. Shared transient frames preserve the original still-image session and are deleted after inference. Evidence is attributed and added only to an editable draft.

[Usage](COWORK.md) and [the executed plan](plans/2026-11-18-visual-cowork.md).

## Validation

- [660 regression tests](qualification-0.27.0/tests-final.log): zero failures, skipped or cancelled cases. The later speech-interruption refinement and all affected session/vision/speech code have [39 passing final focused tests](qualification-0.27.0/final-focused-tests.log).
- [Final packaged Co-work acceptance](qualification-0.27.0/cowork-64a55b79/cowork-release.json): real browser clicks/typing, stale-action rejection, reviewed model proposals, PC fixture actions, live capture/stop, speech interruption and automatic visual resumption, timestamped video frames, distinct scenes, native local STT from recorded file audio, denied microphone access and review-only drafts. No renderer errors. [Packaged UI capture](qualification-0.27.0/cowork-64a55b79/cowork-settings.png).
- [Packaged OCR/vision/speech/idle regression](qualification-0.27.0/packaged-9f312f10/vision-release.json): real OCR, Gemma CPU/GPU, resident routing, CPU/GPU speech, painted idle prompts, one-minute unanswered grace, keep/reclaim and owned-process cleanup. This preceding candidate test ran before the final speech-priority refinement; the latest focused and packaged Co-work tests cover that refinement.
- [Real Qwen and Gemma co-work qualification](qualification-0.27.0/models-925edec3/result.json): Qwen read the browser fixture and proposed the correct reviewed Increment action; Gemma ran alongside resident Qwen and correctly read browser/PC error codes and two video scenes. Qwen still answered a chat request with Gemma loaded. This is a small synthetic sample, not a broad UI-action or video-accuracy certificate.
- [Actual MP4/H.264/AAC and WebM/VP8/Opus decoding](qualification-0.27.0/media-formats.json): metadata, seeking and distinct timestamped scenes. FFmpeg was used only to generate qualification fixtures; it is not a production decoder dependency.
- [183 source files match the archive](qualification-0.27.0/package-integrity.json); [495 pinned model/runtime resources match](qualification-0.27.0/resource-integrity.json), approximately 6.05 GiB plus the unchanged embedding payload.
- [Deployment receipt](qualification-0.27.0/deployment.json): conversation-history and saved-runner-setting hashes match before/after. Backup: .change-backups/before-0.27.0-e85b60d5/desktop-data. The previous 0.26.0 executable/profile backup remain available.

Packaged checks caught and corrected native executable unpacking and Electron's single-call privileged protocol registration before promotion. Earlier isolated receipts remain for audit.

## Limits

This delivery is guided assistance with one reviewed action at a time. Live mode observes; it does not run an unrestricted autonomous desktop loop. Video uses sampled still frames, not qualified continuous-motion reasoning. Webcam capture, web-video downloads/streams/DRM, broad application/site accuracy and native Linux PC control remain pending. The shared JavaScript/browser/media interfaces remain separate from Windows native input/model adapters; Windows tests do not certify Linux.

Rollback: exit the app, preserve the current profile separately, restore the previous launchers and restore the matching backed-up profile if its schema changed. This is a local packaged deployment, not a public release or newly generated NSIS installer.
