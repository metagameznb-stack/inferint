# Installed local update: Inferint 0.54.0

Completed **2026-12-02**. `Start-Inferint.ps1`, `Start-Inferint.cmd` and the
Inferint-owned task-notification shortcut now select
`dist-0.54.0/win-unpacked/Inferint.exe`. The Harbor aliases delegate to the same
launchers. Previous production **0.50.0** remains available.

The production application was closed for the switch and its **first normal
launch is pending**. Use the usual Start-Inferint launcher. Qualification used
marked disposable profiles, not the personal production workspace.

**No reboot, startup-policy change, public tunnel, GitHub push or standalone
installer/ZIP publication occurred.** This is local installed-app qualification;
it does not replace full distribution, independent-PC or boot acceptance.

## Preservation and rollback

All **139 files / 1,099,407,494 bytes** in `desktop-data` were copied independently
and verified by per-file SHA-256. Both source and backup inventories were checked
again before and after promotion. No production data changed.

Backup: `.change-backups/before-0.54.0-ec84ec52`. It contains the complete data
directory, file manifest, original launchers and original owned notification
shortcut. Application release code remains in separate versioned directories.

Production state SHA-256 before and after:

`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.

The new archive's `Store` read a disposable **complete profile copy** with writing
recovery disabled. Every saved top-level key matched, and the copied state file
was not rewritten. This establishes storage readability, not production workflow
replay or compatibility with every possible future migration.

Before rolling back after any subsequent use, close Inferint and its owned work,
preserve the newer data separately, then review which profile goes with the older
release. Restore the original launchers and owned shortcut from the backup only
after that review. Do not overwrite newer conversations with the backup merely
to switch executable versions.

## Exact installed candidate

Archive: `dist-0.54.0/win-unpacked/resources/app.asar`.

SHA-256:

`b6a0ccadfc3f2e2d2bdeeecd68dbcbe2d7ede2bb4985c111a1f1b2750076e164`.

All **384 source entries / 41 schema entries** match the archive. All **529 checked
resource files / 7,184,606,967 bytes** match, including embedding pins, relocatable
speech/vision manifests and ten starter-avatar files. Optional Klein-generation
downloads remain optional; their model cache is not bundled in this local build.

The previous unqualified 0.54.0 archive was retained before rebuilding the
candidate to include guarded packaged-fixture admission. The qualified archive
was not rebuilt after acceptance. The immutable earlier source tag
`v0.54.0-alpha.1-source` remains
`a1cc7175af577602a45a16a206b4087947d96c8a`.

## Verification

- Full Windows source regression: **1,320 passed**, zero failed, cancelled,
  skipped or TODO; 232.6 seconds.
- Actual final packaged executable: **12 views**, working renderer bridge and
  zero renderer errors.
- Exact packaged planning: specification import/proposal/review and restart.
- Exact packaged milestones: approved three-task workflow, native execution,
  verification and restart.
- Exact packaged project memory: actual CPU Qwen embeddings, code map, persisted
  vector cache and restart reuse.
- Exact packaged full browser: primary-model chat, file transfer, coding/check
  evidence and restart through the remote client.
- Packaged vision/speech: bundled local routes, real media workers, OCR/vision,
  speech overrides and worker shutdown passed in `packaged-fc589b1b`.
- Complete production backup, copied-profile compatibility, launcher readback and
  owned notification shortcut readback passed. Old release retained.

The project/browser tests use scripted model proposals, approval interactions and
tunnel responses. Native commands, processes, files, HTTP observations, rendering,
storage and restart are real; project embeddings and the bundled media checks use
actual local models. These receipts do not establish live public Funnel access,
physical microphone/camera behavior or general real-model coding reliability.
The [M6 measured failures and overhead](PROJECT_CODING_M6.md) remain applicable.

The existing project/browser fixtures previously rejected packaged execution.
They now accept an explicit packaged-test flag only with the exact actual archive
hash, exact disposable data root and the workflow's existing marker. A new unit
check rejects missing flags, a mismatched profile, modified bytes and a non-archive
application path. Normal startup retains its ordinary behavior.

Reproduction from this source tree, using the already built candidate:

```powershell
npm test
node scripts/check-package.cjs
node scripts/check-release-resources.cjs
node scripts/check-project-planning.cjs --packaged
node scripts/check-project-planning.cjs --packaged --milestones
node scripts/check-project-planning.cjs --packaged --memory
node scripts/check-remote-full.cjs --packaged
powershell -NoProfile -File scripts/test-app-release.ps1
```

Run packaged app discovery journeys separately from HTTP-fixture unit tests, so
the fixture listeners are not mistaken for ambient inference services. Rebuilding
this qualified version in place is intentionally refused by the build script.
Use a new candidate identity for further runtime changes.

## Receipts and remaining gaps

Local receipts include `package-integrity.json`, `resource-integrity.json`,
`packaged-smoke.json`, `profile-compatibility.json`, `release-acceptance.json`,
`promotion-preparation.json`, `shortcut-promotion.json` and `deployment.json`.
Project/browser receipts and regression logs remain under `.cache`; raw profiles,
logs, generated media and private backups are excluded from Git. This document
retains the reviewable summary and exact candidate identity.

The [functionality audit](../FUNCTIONALITY_AUDIT.md) covers all source subsystems
and distinguishes implemented behavior, incomplete integrations and qualification
limits. Its leading unresolved findings are ordinary OpenAI SSE completion
detection, project/avatar portability and real-model planning/check orchestration.
Channels remain declarations without shipped messaging providers. Server-native
control and KV restoration retain their per-adapter/version limitations.

The local update does not imply all these gaps were fixed. Independent-PC alpha
installation, Linux/macOS native operation, broader hardware/server coverage,
signed distribution, live portal/media and new reboot acceptance remain pending.
