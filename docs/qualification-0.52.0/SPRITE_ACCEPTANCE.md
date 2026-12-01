# Sprite source acceptance — 0.52.0

The optional [sprite display](../SPRITE_DISPLAY.md) is implemented in source. It
has not replaced installed 0.50.0 or been inserted into the frozen 0.51.0 alpha ZIP.
The four retained build directories remain 0.51.0, 0.50.0, 0.40.0 and 0.38.0.

## Targeted checks

Ten focused tests passed, covering bounded/data-only manifests, preserved assets
after failure, persisted settings, corrupt optional configuration, cancelled/late
generation, interrupted generation without resubmission, frame timing, priority,
stale callbacks, hidden/off/reduced-motion behavior, local-only adapter validation,
resource admission and cancellation of only the owned queued job.

Actual Electron source-app acceptance passed in a marked disposable profile:

- Native PNG decoding, actual canvas pixels and all six named animations.
- Default disabled state, explicit import/enable and release of the decoded sheet
  and frame timer on disable. Hiding/re-showing the chat stops/resumes scheduling.
- Pointer input passes through the ambient layer; chat remains visible when
  avatar settings close. The final screenshot was rendered and visually inspected.
- A completed streamed assistant fixture containing `[[sprite:blink]]` selects blink.
- Existing audio-playback hints select talk and return to idle afterward.
- Native workflow selection/review and reference-image selection exercise the
  real desktop IPC and ComfyUI HTTP adapter against a local protocol fixture.
- The saved active sheet/settings survive restarting the app. Playback restores
  after the generator fixture server has stopped, without a new generation call.

Native file-picker/confirmation responses were simulated. The avatar PNG was a
synthetic test atlas, not a generated character. No real image-generation model,
user reference image, character fidelity or actual ComfyUI model workflow was
qualified. A compatible local reference-conditioned workflow still needs setup
and visual qualification on the user's machine.

## Full-suite execution

The initial default-parallel full run stalled in an existing runtime-execution
worker. All twelve runtime-execution tests passed separately. Only the verified
stalled test-runner process tree was stopped; its original log was retained.
The final full suite was rerun with eight concurrent test files. Its local
`unit-tests-bounded.log` passed **1122/1122**, with zero failures or skips, in
195.4 seconds. It is the acceptance result; the stopped run is not counted as a pass.
The final compact header control placement was then checked again in the actual
source app and on restart without changing generation or server-control behavior.

## Evidence and production boundary

Local ignored records are under `docs/qualification-0.52.0` and
`.cache/sprite-source-052-accepted`. They include unit logs, source/restart receipts
and `sprite-chat.png`. Source-only qualification does not certify a new installer,
clean physical PC, GPU generation quality or native device permissions.

Production `desktop-data/state.json` remained at SHA-256
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.
The production launcher still selects 0.50.0. No reboot, startup enablement,
production promotion, server replacement or message to testers was performed.
