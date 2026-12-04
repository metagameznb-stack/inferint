# Installed local update: Inferint 0.54.1

Completed **2026-12-02**. Both Start-Inferint launchers and the Inferint-owned
notification shortcut select `dist-0.54.1/win-unpacked/Inferint.exe`. Harbor
aliases delegate to those launchers. The production app remains closed for its
**next normal launch**. Previous production **0.54.0** remains available.

No reboot, startup-policy change, public tunnel, GitHub push or standalone
installer/ZIP publication occurred. This is local Windows update qualification.

## Preservation

All **139 files / 1,099,407,494 bytes** in `desktop-data` were copied
independently and verified by SHA-256. Source and backup inventories matched again
before and after promotion. State, conversations and settings remain unchanged.

Backup: `before-0.54.1-efdceb53` under
`.change-backups`. It contains the complete prior data directory, per-file manifest,
original launchers and original owned notification shortcut.

Production state SHA-256:

`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.

The new archive read a disposable complete profile copy without rewriting its
state file or changing any saved top-level value. Production was not opened for
qualification. The previous release's twelve unpacked code entries also matched
their ASAR integrity hashes.

Before rolling back after later use, close Inferint, preserve newer data separately
and review profile compatibility. Do not discard new conversations to switch an
executable. Restore the backed-up launchers/owned shortcut only after that review.

## Exact candidate and checks

ASAR SHA-256:

`7e093d5d41b79032faaf970f2c254ee94680ee881422573ad63b09d575b76b0f`.

All **389 source entries / 41 schema entries** match.
All **529 resource files / 7,184,606,967 bytes** match,
including embedding pins, relocatable media manifests and starter avatars.

- **1,348 source checks passed**, zero failures, cancellations, skips or TODO.
- Exact-archive premature-EOF rejection in both transports, real-upload ID/source
  capture, deployment/session round trips and native PNG decoding passed.
- Actual packaged planning, milestone, CPU embedding/cache and full-browser
  workflows passed through restart, all bound to this archive hash.
- Actual bundled vision/speech routes and worker cleanup passed in `packaged-e16af4d0`.
- Actual executable smoke: 12 views, working bridge, zero renderer errors.
- Complete backup, copied-profile compatibility, launcher and owned-shortcut
  readback passed. Production data and the old release were preserved.

The archive probe uses fixture server/executable boundaries; it is not a new-PC
application launch. Packaged journeys use scripted proposals/approvals/tunnel
responses, with real native processes, files, HTTP observations and persistence.
Embeddings and bundled media use real local models. Physical devices, a public
Funnel, independent-PC installation, Linux/macOS and new boot acceptance remain
separate gates. The M6 coding-quality limitations still apply.

See [the fix report](REPORT.md), [portable-state behavior](../PORTABLE_PROJECTS_AND_AVATARS.md)
and [remaining findings](../FUNCTIONALITY_AUDIT.md). Imported projects require
fresh specification/plan/workspace review and current checks; old permissions and
successful receipts do not become new execution authority.

## Local evidence and reproduction

Local JSON receipts: `package-integrity`, `resource-integrity`, `portable-archive`,
`packaged-smoke`, `profile-compatibility`, `promotion-preparation`,
`release-acceptance`, `shortcut-promotion` and `deployment`. Raw test profiles,
media, logs, packages and backups remain outside Git.

```powershell
npm test
node scripts/check-package.cjs
node scripts/check-release-resources.cjs
node_modules/electron/dist/electron.exe test/portable-archive-app.cjs
node scripts/check-project-planning.cjs --packaged
node scripts/check-project-planning.cjs --packaged --milestones
node scripts/check-project-planning.cjs --packaged --memory
node scripts/check-remote-full.cjs --packaged
powershell -NoProfile -File scripts/test-app-release.ps1
```

Run packaged discovery journeys separately from broad HTTP-fixture unit tests.
The build script refuses to overwrite this candidate once acceptance exists.
Earlier unqualified archives were retained while upload-reference, snapshot,
space-reservation and cancellation cases were completed; their older receipts
are not acceptance evidence for this hash. The frozen 0.54.0 alpha source tag
was not moved. No broader release-convergence claim is made.
