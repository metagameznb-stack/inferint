# Installed local update: Inferint 0.50.0

Completed **2026-11-30**. Both normal launchers and the Inferint-owned notification
shortcut now select `dist-0.50.0/win-unpacked/Inferint.exe`. The production app was
closed before the update and remains ready for its next normal launch.

**No Windows reboot or startup-policy change occurred.** Release 0.40.0 and the
earlier rollback releases remain available.

## Preservation

All **139 files / 1,099,407,494 bytes** in `desktop-data` were copied and checked by
hash. The complete source inventory and backup inventory matched again immediately
before promotion. The state file, conversation-history projection and runner-settings
projection retained their original hashes after the launcher/shortcut switch.

Backup: `.change-backups/before-0.50.0-756ea90b`.
It contains the complete prior data directory, original launchers, original owned
notification shortcut and a per-file manifest. Original release code was not
overwritten. Production state SHA-256:

`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.

The new packaged storage code also read a disposable copy of the installed state
without changing its conversations, profiles, connections, environment or extensions.
This is storage compatibility evidence; the production profile was not opened or
used to replay a workflow during qualification.

## Exact package

Archive: `dist-0.50.0/win-unpacked/resources/app.asar`.

SHA-256: `694c9beb0703d39e2504075f385a4c1b8cf3f3fbc269873d6fadcb4598fa68f9`.

All **313 source files and 40 schema files** match the package. All **519 checked
resource files / 7,183,388,297 bytes**, including embedding pins and relocatable
speech/vision manifests, matched before and after packaged acceptance.

The local update reuses 80 unchanged immutable asset files through NTFS hard links
and copies 445 smaller/changed files independently. The two release folders retain
separate application code and share those verified immutable resources. This avoided
copying another 7 GB into the available disk space. No standalone ZIP or NSIS
distribution was produced for this local update.

## Checks

- Existing full Windows source regression: **1,109 passed**, zero failures/skips.
- Update recovery/startup/master-prompt checks: **33 passed**.
- Actual final packaged executable: 12 views, working renderer bridge, capability
  runtime available, zero renderer errors, isolated data.
- Final archive discovery journey: actual Windows socket enumeration, automatic
  custom-port detection, executable/model pickers, review/save, cancelled Start,
  real model-free child launch, rediscovery, approval and cleanup.
- Final archive adapter/settings/chat journey: offline fit, simulated web/local
  reviewer proposal, all six behavioral checks, passive model/settings discovery,
  native settings review/staging, fitted ordinary chat and persistence.
- Actual final packaged media: relocatable resources, OCR, resident routing, bundled
  Gemma vision on CUDA, local speech routes/overrides, idle prompt/unload behavior
  and worker cleanup passed in `packaged-189507ce`.
- Complete installed-data backup and post-switch launcher/shortcut readback passed.

The first packaged media attempt exposed an outdated fixture assumption: it sent
a manual scan while the new automatic first-run scan was active. The fixture now
waits for that scan. Its failed receipt remains in `packaged-9d489b86`; the package
was rebuilt, rebound and all final package checks passed. No production runtime
behavior was changed by that test correction. SafeStorage deprecation and teardown
RPC log messages did not prevent the passing runtime/cleanup assertions.

Local receipts include `package-integrity.json`, `resource-integrity.json`,
`resource-staging.json`, `profile-compatibility.json`, `release-acceptance.json`,
`promotion-preparation.json`, `shortcut-promotion.json` and `deployment.json`.
Private test profiles and raw receipts/logs are retained locally, outside Git.

## Scope

This is a verified **local installed-app update**, not a fresh full release-convergence,
cross-machine, optimization-endurance or reboot qualification. The typed acceptance
receipt records that narrower scope. The earlier reboot/sign-in acceptance belongs
to 0.40.0; it is not represented as a new test of this archive. Existing startup
permissions were not changed. Real llama.cpp/Ollama setup across all versions,
every model capability, native Linux/macOS and physical microphone/camera testing
remain subject to their existing qualification limits.

Use the usual **Start-Inferint** launcher. Its historical Harbor aliases delegate
to the same updated launchers. See [automatic setup](../AUTOMATIC_SERVER_SETUP.md)
and [source qualification](REPORT.md).
