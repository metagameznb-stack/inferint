# Inferint 0.21.0 — product rename

The application, package name, installer, window/title/sidebar, onboarding, notifications, user-facing messages, renderer API and component globals, launchers, native worker executable, assembly identity, documentation and developer/test entry points now use **Inferint**. The Windows app identifier is `local.inferint.harness`; new environment variables use `INFERINT_`. The main project folder is `E:\agent\inferint`.

Start the packaged app with **Start-Inferint.cmd** or **Start-Inferint.ps1**. The development launcher is **Start-Inferint-Source.ps1**. The installer is `dist-0.21.0/Inferint Setup 0.21.0.exe`. Restart an already running previous version to use the rename.

## Compatibility

Branding changes do not rewrite conversations, credentials, signed/hash-checked records or verification approvals. Existing persisted protocol/schema identifiers retain their exact bytes so their hashes and existing readers remain valid. These technical identifiers are compatibility contracts, not active product labels.

`brand-compat.cjs` contains the previous launcher/environment/profile aliases. New environment variables take precedence. Default profile discovery uses an existing previous profile when no new profile exists. New bundles use `.inferint-session`; the import picker also accepts the previous bundle extension. New Git task folders/branches use the new name, while existing task worktrees retain their recorded identity and pass the same binding checks.

The native worker is rebuilt as **InferintWorker.exe**. New account names and AppContainer profiles use the new name. Existing machine-wide identity storage and credential targets remain stable; old worker runtime filenames and owned AppContainer profiles are recognized for recovery. Account provisioning is not performed as part of this rename. Identity/isolation certification limits from earlier releases still apply.

New notification registration uses the Inferint name and app ID. After registration, the app removes an older notification shortcut only when its identity, description and installation root prove ownership. Unrelated shortcuts are preserved. Existing notification profile arguments remain readable.

The previous project directory is retained as a filesystem compatibility alias. Old launcher filenames forward to the new launchers so existing shortcuts keep working. Historical build artifacts, release evidence and user-authored content remain unchanged; they are not current branding.

## Verification

See `qualification-0.21.0` for the final regression log, package/source integrity, packaged coding setup/composer checks, capability setup checks, task attention/restart verification, deployment receipt and installed-app results. Dedicated rename tests cover metadata/renderer/native filenames, environment precedence, existing profile selection, old notification arguments, shortcut ownership and a previously named Git task branch/worktree.

This is a branding/compatibility release. It adds no new plugin permissions and makes no new real-model endurance or scoped-account provisioning claim.
