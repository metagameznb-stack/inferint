# Inferint 0.29.0 — spoken Co-work answers

Read aloud is available on retained browser, PC, webcam and sampled-video answers. Local-video transcripts have a separate Read transcript aloud button. The shared Speech player uses its selected resident/local/custom TTS route, voice, output device, speed, GPU headroom and idle-unload policy. No automatic reading or microphone permission is introduced.

Requests carry evidence IDs; the main process obtains the text, caption, source capabilities and original conversation from its own retained session. Action proposals read their explanation. Source removal or capability revocation stops the corresponding readout. Speech output does not apply actions, insert drafts or send chat.

The fixed Stop audio banner remains available while preparing and playing. Stop silences queued audio immediately and cancels pending model setup. Playback events are tied to a request ID; late events and replies cannot restore cancelled playback. Dictation waits for speech setup to stop before beginning capture. Leaving Co-work or hiding the app stops Co-work playback.

Qualification records are under `qualification-0.29.0`. Focused tests cover evidence authority, disabled capture, stop during background pause/model warmup/configuration loading, stale audio, playback acknowledgement and renderer hiding. Actual isolated Electron checks use the production UI/player, CPU speech, a simulated webcam and recorded microphone input with speaker output muted; they cover all source kinds, natural completion, manual Stop, leaving Co-work, source removal and dictation interruption. The pinned model/runtime inventory is reused.

Recorded results:

- 676 regression tests passed (`qualification-0.29.0/tests-final.log`). The focused speech/Co-work checks also passed before packaging.
- Final packaged Co-work acceptance passed with zero renderer errors (`qualification-0.29.0/cowork-71bb1b32/cowork-release.json`). It verifies the fixed banner is on screen and exercises real CPU audio through the renderer while output is muted.
- Real Qwen3.5-4B resident and GPU Gemma 4 E2B passed browser/PC/video/simulated-webcam cases, including resident responsiveness with the secondary loaded (`qualification-0.29.0/models-19442498/result.json`).
- Both generated MP4 and WebM files passed decode/seek/distinct-scene checks (`qualification-0.29.0/media-formats.json`). All 186 packaged source files and 495 pinned model/runtime resources match (`package-integrity.json` and `resource-integrity.json` under the same qualification directory).
- Packaged resident/local/GPU Speech and Vision checks passed on this final archive, including idle prompts, unanswered-minute unload, kept-worker reclamation and owned-worker shutdown (`qualification-0.29.0/packaged-fb13967e/vision-release.json`).

Installed through the normal launchers and opened 0.29.0. The installed Spoken answers panel, disabled Stop audio control and audio-off state were verified through the desktop UI without starting a model, microphone, camera or speaker output in the normal profile. Conversation and runner-setting hashes were preserved. The previous 0.28.0 executable remains, and `.change-backups/before-0.29.0-f5d898ea` contains the profile/launcher backup. See `qualification-0.29.0/deployment.json`.

The shared device/audio code remains JavaScript/Electron. Physical-device, human listening-quality and native Linux qualification remain pending. Controlled examples do not establish broad model accuracy or latency guarantees.

See [usage](COWORK.md) and [implementation plan](plans/2026-11-18-cowork-speech.md).
