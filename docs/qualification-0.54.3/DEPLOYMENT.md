# Inferint 0.54.3: hands-free local update

Installed locally **2026-12-03**. Both Start-Inferint launchers and the owned
notification shortcut select **0.54.3**, confirmed by independent readback.
Production is closed and ready for its next normal launch.

This update adds optional hands-free conversation to the existing chat and
visual conversation controls. Open **Voice controls and settings**, select
**Interaction → Hands-free**, then click **Start hands-free**. Speak and pause
for about 1.4 seconds to send. The answer is spoken in the saved voice, and the
next question needs no Talk button. Push-to-talk remains the default after restart.
See [instructions and limits](../HANDS_FREE_VOICE.md).

Speaker mode pauses detection during replies and waits for quiet afterward.
Headphones with **Voice interruptions (headphones)** allow spoken interruption.
Stop voice or Escape closes the microphone. Sessions also stop on focus/page
loss, changed conversation/model, permission loss, connection failure or the
ten-minute limit. Recognition uses the existing local speech service; there is
no new model download and silence stays in the browser.

## Exact candidate and checks

ASAR SHA-256:
`0d7f4974e88faafaf9c2f9c40fd9a09bff4790a2f67f3dc8ba5f6b426bd81bbd`.

- All **1,404 source tests passed**; no failures, cancellations or skipped tests.
- All **393 source entries / 41 schema entries** match the archive. All **529
  resource files / 7,184,606,967 bytes** match their pins.
- The actual packaged executable passed two automatic speaker-mode turns and
  two headphones-mode turns. The latter interrupted active playback after audio
  frames had been emitted. Neither run used Talk. Initial silence sent nothing.
- Native CPU NeMo recognition and Magpie synthesis, voice selection/sample,
  saved voice after reload, typed-draft preservation and worker shutdown passed.
  Ordinary push-to-talk also passed. The primary chat model was a controlled
  HTTP fixture. Recorded microphone audio and muted playback were used.
- Packaged startup passed: 12 views, working bridge and no renderer errors.
- Authenticated full-portal startup and restart passed with isolated model/tunnel
  fixtures; no public tunnel was created.
- A complete disposable production-profile copy was read by the packaged Store
  without changing its state bytes or any saved top-level value.

The earlier unqualified headphones run exposed a liveness timeout. The final
implementation uses cached current permission authority for heartbeats, samples
liveness logging and allows an eight-second client deadline. The host still
expires a missing lease after 15 seconds. Earlier failures remain recorded in
`earlier-failures.json`; the superseded archive was not promoted.

## Preservation and installation scope

The complete production profile is backed up at
`.change-backups/before-0.54.3-ec7eb7e6`: **139 files / 1,099,407,494 bytes**,
independently hash-verified. Production state SHA-256 is
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.
Previous production **0.54.2** remains intact; its archive SHA-256 is
`65448a40ab21a339e90ed0c16071bbf6d112768edbd89e21b08d50ae1a93e648`.

The deployment receipt records launcher/owned-shortcut promotion and independent
readback. This is the local unpacked installation, not a published installer.
The first normal production-profile launch remains pending. No reboot, startup
policy change, public tunnel, frozen alpha tag movement or GitHub push is part
of this update. Preserve newer profile data before any later rollback.

## Practical limits

The activity gate is lightweight level/timing detection, not a neural speech or
intent classifier. Music, other speakers and noisy rooms may trigger it. This
qualification does not prove physical microphone quality, acoustic echo handling,
public-portal microphone behavior, human listening quality or independent-PC
compatibility. The authenticated portal serves the shared controls, but remote
microphone use needs HTTPS, browser permission and foreground focus. Prior real
35B model-quality evidence remains separate from these fixture-backed UI runs.

Raw test profiles, logs, packages, model assets and private backups stay outside
Git. Small JSON receipts alongside this document identify the exact checks and
scope. See `deployment.json` for the completed local promotion status.
