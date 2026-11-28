# Conversational voice implementation

Approved after the owner selected conversational voice as the next feature.

- Host session/turn coordinator binds captured transcripts, conversation/model,
  chat execution and retained assistant answer IDs.
- Prompt controls provide push to talk, release-to-send, automatic speech, Talk
  interruption and a persistent Stop control. Keyboard hold/release is supported.
- Reuse existing device grants, native/resident/custom routes, CPU/GPU reserve,
  playback acknowledgements and shared idle model management.
- Cancel on early release, Stop, Escape, source change, view/focus loss, revocation,
  expiry and quit. Stale capture/chat/audio cannot restart a cancelled turn.
- Preserve drafts, normal chat records, privacy-filtered logging and prior releases.
- Verify deterministic authority/cancellation cases, recorded fake-device UI flow,
  real Qwen/recognizer/synthesizer coexistence, packaged acceptance, source/resource
  integrity and profile-preserving installation. Physical devices/Linux remain
  separately qualified.

Completed and installed 0.32.0. Packaged voice turns, interruption, draft retention, cancellation, recorded-input Qwen/CPU speech flow, 709 regression tests and 26 focused checks passed. Normal-profile controls were inspected with microphone off; history and runner settings were preserved. See ../qualification-0.32.0/voice-validation.json.
