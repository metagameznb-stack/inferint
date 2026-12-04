# Installed local update: Inferint 0.54.2

Completed **2026-12-03**. `Start-Inferint.cmd`, `Start-Inferint.ps1` and the
Inferint-owned task-notification shortcut now select
`dist-0.54.2/win-unpacked/Inferint.exe`. Harbor aliases delegate to these launchers.
Readback confirmed the new targets. The production app is closed and ready for
its **next normal launch**. Previous production **0.54.1** is intact for rollback.

Open Inferint normally. In chat, expand **Voice controls and settings**, then
choose **Voice & sample** to select and preview a voice. Speech settings has the
same chooser. Start **Voice conversation**, hold Talk until Listening, speak,
then release to send and hear the reply. Speech must be enabled and a primary
inference model must be available. [Voice instructions and limits](../CONVERSATIONAL_VOICE.md).

## Preservation

All **139 files / 1,099,407,494 bytes** in `desktop-data` were copied independently
and verified by SHA-256. Source and backup inventories matched again immediately
before and after promotion. Conversations, settings and saved state are unchanged.

Backup: `.change-backups/before-0.54.2-cbd6d510`. It includes the complete prior
profile, file manifest, original launchers and original owned notification
shortcut. The new archive also read a disposable complete profile copy without
rewriting its state file or changing saved top-level values.

Production state SHA-256:
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.

The old qualified 0.54.1 archive still has SHA-256
`7e093d5d41b79032faaf970f2c254ee94680ee881422573ad63b09d575b76b0f`.
Before rolling back after later use, preserve newer data and review compatibility;
do not discard new conversations merely to switch executables.

## Exact installed candidate

ASAR SHA-256:
`65448a40ab21a339e90ed0c16071bbf6d112768edbd89e21b08d50ae1a93e648`.

All **391 source entries / 41 schema entries** match the current implementation.
All **529 resource files / 7,184,606,967 bytes** match their pins, including native
speech/vision, embeddings and starter avatars. Existing qualified native hosts
and model assets were reused; no new model download was needed. Package and lock
versions are 0.54.2. This update also includes the previously tested coding
reliability source follow-ups; coding retains its experimental quality limits.

## Qualification

- **1,385 source regressions passed**, zero failed/cancelled/skipped/todo. The
  packaged implementation matches that qualified source.
- Actual **0.54.2 executable**: five native Magpie voices, TTS-only picker,
  selection, complete sample playback, typed-draft preservation and saved voice
  after model unload/reload passed.
- Actual recorded microphone input passed through native CPU NeMo STT, the
  shared conversational chat runtime, a controlled HTTP primary-model fixture,
  and native CPU Magpie TTS. The selected voice was used, and the spoken text
  retained **E four two** and **Do not delete it**. Playback was muted. Native
  workers were confirmed stopped afterward.
- Actual packaged startup smoke passed: 12 views, working bridge and no renderer
  errors. Planning, milestone, CPU embedding/cache and full portal journeys passed
  through restart, all pinned to this archive.
- Complete backup, copied-profile compatibility, launcher/shortcut readback,
  production-data preservation and previous-release preservation passed.

The voice driver uses a fresh profile and the existing alpha-isolation switch
to suppress global notification registration during testing; voice logic is
unchanged. Production notifications were promoted separately with ownership and
target checks. The driver is [check-packaged-voice.cjs](../../scripts/check-packaged-voice.cjs).

Primary-model quality was assessed separately with real Qwen3.5-35B-A3B at 32K:
the complete post-pronunciation replay passed 11/11, and the final guard recheck
passed its one voice case. See [source qualification](../qualification-spoken-answers/REPORT.md).
The packaged voice fixture is not a new real-35B UI benchmark or human listening
assessment. Physical microphones/speakers, public remote access, an independent
PC, Linux/macOS and new boot acceptance remain separate gates.

No Windows reboot, startup-policy change, production-profile launch, public
tunnel, frozen-tag movement or GitHub push occurred. No standalone installer or
ZIP was published; this is the local unpacked production installation used by
the existing launchers.

Local receipts: `package-integrity.json`, `resource-integrity.json`,
`packaged-smoke.json`, `packaged-voice.json`, `profile-compatibility.json`,
`promotion-preparation.json`, `release-acceptance.json`, `shortcut-promotion.json`,
`launcher-readback.json` and `deployment.json`. Raw isolated test profiles, logs,
packages, model assets and private backups remain outside Git.
