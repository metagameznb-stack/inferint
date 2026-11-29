# Inferint 0.40.0 deployment

Promoted on 2026-11-29 after actual Windows reboot/sign-in acceptance. Both
workspace launchers and the owned notification activation shortcut now select
0.40.0 with the existing `desktop-data` profile. The production app was left
closed; the next normal launch uses the new build.

Windows booted at `2026-11-28T21:07:07.500Z`. After subsequent sign-in, the actual
packaged app started the selected real llama.cpp/Qwen3.5-4B runner at
`2026-11-29T12:16:22.319Z`. Its parent was the verified harness process. The
interrupted reply and recovery report remained intact, context was marked for
rebuilding, and no conversation was automatically replayed. Temporary app/runner
qualification processes and both sign-in tasks were removed.

Full regression: **964 passed, 0 failed, 0 skipped**. Earlier actual packaged
crashes, native Optimize/Apply, Chat/PDF/image OCR, verified Coding, portable Restore
and packaged speech/vision acceptance remain bound to the same archive.

All **139 production data files, 1,099,407,494 bytes**, matched their verified
backup. Production state remained unchanged. Backup:
`.change-backups/before-0.40.0-5e16e69a`. Releases 0.38.0 and 0.36.0 remain intact.
Production startup settings were not enabled or reconfigured by qualification.

Distribution: `dist-0.40.0/Inferint-0.40.0-win-x64.zip`, ZIP64, 611 entries,
6,294,916,054 bytes; every entry hash verified. It contains no configured user data.

- App archive SHA-256: `0b5d94e5db99237d27cf4eb6bf964c6f8cd5f67244c791c0f34d12d5a48413d1`.
- ZIP SHA-256: `148a34c460741ae2db11f77ddaf7d9af93e583d7d2ad2b6805795c31b5708bff`.

The first verifier held promotion because Windows PowerShell serializes CIM
process times as `/Date(epochMilliseconds)/`. Strict parsing and three regression
checks fixed that verification issue. An inherited module path then held the
promoter before any launcher change; an explicit import of native PowerShell's
installed utility module resolved it. Original failed receipts, script revisions
and the passing reboot/deployment receipts are retained locally.

Setup used an explicitly labelled backend-installed test policy. Native startup
confirmation automation remains unverified. This acceptance does not qualify a
power cut, pre-sign-in service, native Linux, physical cross-PC deployment or every
model/server. The release remains an unsigned preview; see [scope](REPORT.md).
