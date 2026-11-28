# Longer-video implementation

Selected after conversational voice as the next feature.

- Keep the existing short combined path; add explicit segmented mode for ranges
  up to two hours, <=60-second audio chunks with bounded shared boundary context,
  and up to 120 visual samples. Reuse existing local decoder and model routes.
- Process sequentially; publish each result with its original source/time/provider.
  Retain successes across failures. Report union coverage and true gaps.
- Pause at operation boundaries and resume in-session using host-owned cursors.
  Stop, revocation/source changes and quit cancel owned work; no stale restoration.
- Add Unicode literal search, pagination, source-bound timestamp frame preview,
  retained-chunk read aloud and bounded review-only draft insertion.
- Verify native decode on generated >60-second media, real model routing alongside
  Qwen, cancellation, package integrity and profile-preserving installation.
  Physical device/Linux and broad two-hour semantic accuracy remain separate.

Completed and installed 0.33.0. Packaged long-video pause/resume, search, timestamp preview and cancellation passed, alongside real Gemma/Qwen/CPU speech, legacy voice/Co-work and source/resource integrity checks. 719 regression tests and 27 focused checks passed. History and runner hashes were preserved. See ../qualification-0.33.0/long-video-validation.json.
