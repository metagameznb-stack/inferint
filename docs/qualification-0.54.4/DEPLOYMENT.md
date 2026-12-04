# Inferint 0.54.4: installed workflows and automations

Installed locally **2026-12-04**. Both Start-Inferint launchers and Inferint's
owned notification shortcut select **0.54.4**. Independent readback confirmed
the targets. The application is closed and ready for its next normal launch.

## What this update installs

- **Automations:** draft a reminder, read-only report or existing approved project
  check, review its dates, permissions and limits, then approve it. Read results
  in the shared desktop/browser inbox. Pause, cancel and run once are available.
  Interrupted or uncertain work stays visible for review and is not replayed.
  Interactive chat takes priority. [Instructions](../AUTOMATIONS.md).
- **Reviewed workflows:** import or build instruction skills, inspect their
  source and review the resulting version before use. Imported scripts do not
  execute. Static scans identify patterns; they are not a security certificate.
  Verified project work can produce inactive workflow drafts for later review.
  [Instructions and limits](../WORKFLOWS_AND_RECALL.md).
- **Queued input and recall:** submit a correction or follow-up during work, and
  explicitly select earlier conversations for retrieval. Background reports use
  their approved scopes rather than inheriting a browser's device authority.
- **Usability and durability:** clearer interface labels, shared on/off tooltips,
  desktop model changes that retain the conversation and draft, checkpoint
  durability improvements and repaired remote web-assistance handoff.
  [Help](../INTERFACE_HELP.md), [model switching](../MODEL_SWITCHING.md),
  [chat and recovery changes](../CHAT_PERFORMANCE_AND_REMOTE_ASSISTANCE.md).

This delivers H0–H4. H5 and later work remain proposed. Optional tool discovery
remains experimental and off by default. Reminders and checks do not require a
language model; report drafting and execution use the configured primary model.
Scheduling runs while app services are available and does not wake a sleeping PC.

## Exact package and checks

ASAR SHA-256:
`7ff4f02d19320e1e9c300ab55af681da9c255cc3ed7755f6521124e977a73938`.

- **1,498 regression tests passed**; zero failures, cancellations or skips.
- All **425 source entries / 41 schema entries** match the archive. All **529
  pinned resource files / 7,184,606,967 bytes** pass their integrity checks.
- Packaged startup checked 12 views, a working application bridge and zero
  renderer errors.
- The actual packaged desktop and authenticated loopback portal passed their
  full chat/restart journey, including reviewed natural-language scheduling,
  mobile-width shared controls, scheduled native checks with real HTTP smoke,
  a report through protected execution, and persistent results without replay.
- Packaged native CPU STT/TTS passed voice selection and a sample, preserved the
  typed draft, completed two hands-free turns, interrupted active playback with
  the headphones option, retained the selected voice and stopped its workers.
  The microphone input was recorded, playback muted and primary model a fixture.
- A disposable complete copy of the production profile retained every saved
  top-level state value and its state-file bytes. Its packaged runtime migrated
  successfully to schema **9**, created a checked migration backup and created
  no automations. Original production data was not opened or migrated by tests.

The first extra voice launcher named a missing recording. Its isolated test tree
was stopped, then the existing qualified interruption recording passed. This was
a test-launcher mistake; the archive was not changed. Raw profiles and logs remain
under `.cache`; small hash-bound receipts accompany this document.

## Preservation and rollback

The complete production profile is backed up at
`.change-backups/before-0.54.4-6470a9b5`: **139 files / 1,099,407,494 bytes**,
independently hash-verified before and after promotion. Original state SHA-256:
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.

Previous production **0.54.3** remains intact. Its ASAR SHA-256:
`0d7f4974e88faafaf9c2f9c40fd9a09bff4790a2f67f3dc8ba5f6b426bd81bbd`.

Before rollback, close the application and preserve any newer profile changes.
An older app cannot read runtime schema 9. Restore the matching complete profile
backup together with the previous launchers and notification shortcut; do not
point 0.54.3 at a migrated runtime database. The untouched previous build and
pre-update profile backup make rollback possible without deleting either release.

## Distribution and acceptance boundaries

This is a local unpacked Windows installation, not a published installer or a new
offline distribution. The first normal production-profile launch is pending.
No reboot, startup-policy change, public tunnel, model download or frozen alpha
tag movement was performed. Model/tunnel/confirmation fixtures exercise transport
and authority, not broad model quality or human approval ergonomics. Physical
phone browsers, acoustics, public-network use, independent-PC installation and
native Linux remain separate alpha acceptance work.

The private GitHub repository stores source, tests, documentation and selected
qualification receipts. Profiles, credentials, weights, raw test artifacts,
generated executables and backups remain local. Synchronization uses the connected
GitHub account because command-line Git is not authenticated. The connector
assigns new commit identities: each uploaded historical source tree was verified
against its original tree hash, with commit messages and order preserved. The
original local development history remains on `codex/alpha-0.54.0`; local `main`
and `origin/main` are synchronized to the verified GitHub history.
