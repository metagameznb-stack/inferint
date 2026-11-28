# Spoken Co-work answers

Selected by the owner after the 0.28.0 webcam/microphone release.

1. Resolve a deliberate Read aloud request by retained observation/video/transcript ID. The main process obtains the text, caption, original conversation and required capability from its own session; renderer-supplied text is unavailable. Source removal, capability revocation, leaving Co-work and Stop cancel pending and active playback.
2. Reuse the Speech renderer and its selected output/voice/speed, resident/local/custom routing, headroom and idle policy. Bind playback events to a request ID so cancelled or replaced startup cannot restore sound. Stop cancels model startup as well as queued/playing audio. Starting dictation interrupts playback first. No automatic reading of sampled frames and no capture permission is required for TTS.
3. Add Read aloud to retained Co-work answers and local-video evidence, with attributed spoken text and a visible Stop audio control. Camera/browser/PC guidance remains user-reviewed; playback does not send chat or apply actions.
4. Test result authority, cancellation during startup, stale audio events, source invalidation and the renderer audio lifecycle. Qualify actual packaged CPU speech and resident/GPU routing with isolated profiles, full regression and source/resource integrity. Back up and update the installed app with conversation/runner hash preservation.

Windows remains the qualification environment. Shared JavaScript/Electron code stays portable; no physical microphone/camera is activated by automated tests.
- Completed and installed 0.29.0. Result-ID authority, shared request-bound playback, fixed Stop banner, loading cancellation and dictation interruption implemented. 676 regression tests, final packaged Co-work/Speech/Vision/idle checks, real resident/Gemma coexistence and source/resource integrity passed. Installed panel verified with audio/capture off; conversation and runner hashes preserved. See ../RELEASE_0.29.0.md.
