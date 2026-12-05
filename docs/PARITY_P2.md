# P2: profiles, credentials and daily desktop use

P2's implementation is ready for engineering review. This does **not** qualify a
native GNOME/Wayland desktop, KWallet unlock dialogs, or a production installer
update. Production and its profile have not been updated. P1's .NET support,
dependency and distribution gates remain open.

The [clean Windows/Ubuntu CI run](https://github.com/metagameznb-stack/inferint/actions/runs/47526991071)
passed both full source suites and preview package builds on code commit
`6f2b5739c355d63fb1d67ecf0e794b0004a79cb8`:

| Platform | Passed | Platform skips | Failures | Preview build |
| --- | ---: | ---: | ---: | --- |
| Windows standard user | 1,541 | 6 | 0 | Passed |
| Ubuntu 24.04 | 1,525 | 22 | 0 | Debian and portable passed |

## Where your data lives

Fresh installed Windows builds use a per-user profile under `%APPDATA%/inferint`
(`inferint-core-preview` for the separate preview). An existing profile beside the
executable, including the old `harbor-data` name, is adopted in place. Source and
explicit portable profiles retain their selection behavior.

Linux uses `$XDG_DATA_HOME/inferint`, or `~/.local/share/inferint`. The selected
profile is remembered in `$XDG_CONFIG_HOME/inferint/profile-location.json` (default
`~/.config/inferint`). Cache and log directories use XDG cache/state locations and
a profile-specific identifier. Two profiles do not share browser caches. New
profiles keep browser state under `browser`; existing browser state remains in
its original directory. Durable conversations are never moved into a cache.

The location record lets a new executable find the same profile after an app
directory changes. This is adoption, not a background copy of an open database.
The selected directory is canonicalized, linked profile roots are rejected, and
Linux profiles/cache/state directories are private to their owner. An unreadable
explicit profile or missing initialized saved profile stops startup with an
explanation. It never silently substitutes a new empty profile.

Legacy profiles **inside an installation directory** still require care before
replacing/removing that directory. Close Inferint, preserve a full copy outside
the installation, and select that copy with `INFERINT_DATA_DIR` or the existing
profile-bound launcher argument. Verify chats and protected data before removing
the original. Automatic cross-volume profile relocation and native legacy
installer-update acceptance are not claimed by the adoption mechanism.
Keep using that profile-bound launcher, or configure the environment variable
persistently; a one-off override does not replace the saved default location.
For source development, explicitly choose a durable `INFERINT_DATA_DIR` outside
dependencies before reinstalling them.

A Linux filesystem must actually enforce owner-only directory permissions. WSL
NTFS mounts without Linux permission metadata are refused for profile storage;
use a private Linux filesystem for the profile and keep source/build files on
the Windows drive if desired. The QA controller uses private Linux temporary
directories and isolates every XDG location from the user's normal profile.

## Protected storage

`src/storage/secrets.cjs` is the common OS-storage policy for saved connection
keys, connector credentials, the runtime asset key, Qwen settings, project-memory
cache encryption and deployment credential provisioning. Backup setup snapshots
continue to exclude credentials; protected runtime payloads use the same asset
vault. Deployment transfer passphrases remain a separate portable encryption
layer; imported credentials must be protected again at the destination.

The provider accepts Windows DPAPI and the named GNOME/KWallet providers supported
by the pinned Electron build. Linux `basic_text`, unknown and missing providers
are refused, even when Electron reports encryption as available. A backend change
during an operation is also refused. There is no plaintext substitute or silent
session-only fallback for a requested saved API key.

Existing Electron ciphertext formats remain readable. P2 does not re-encrypt the
whole profile or introduce a new master key format. It uses Electron 45's existing
synchronous compatibility API; that API is deprecated upstream. Moving to Electron
46 requires an independently reviewed asynchronous provider migration, including
Linux fallback-provider verification. The application remains pinned to 45.
See the [Electron storage contract](https://www.electronjs.org/docs/latest/api/safe-storage).

If a saved key cannot be opened, authenticated requests stop with an explanation
instead of dropping the key and retrying anonymously. The existing ciphertext is
kept. Corrupt, linked or unreadable asset-key files never cause a replacement key
to be generated over the original. Ordinary uncredentialed text chat can still
start while protected assets are unavailable.

OS protection follows the OS account/key store. It does not promise that locking
a keyring erases keys already cached inside a running Electron process, that
other programs under the same Windows account cannot use DPAPI, or that the whole
conversation folder is encrypted. Conversations remain local files in the private
profile; use disk encryption when whole-profile protection is required.

## Recovering access

The setup screen and workspace show protected-storage status; the Dashboard also
shows profile status. None of this depends on a system tray.

1. On GNOME, unlock the original login keyring in **Passwords and Keys**. On KDE,
   unlock the original **KWallet**. On Windows, use the original account and its
   working OS protection. A changed/reset password may require restoring the
   original key store through the operating system.
2. Choose **Retry and reopen…**. Inferint refuses to interrupt active chats,
   coding, optimization, backup or other tracked work.
3. Confirm reopening. The same profile is passed explicitly to the new instance.
   Reopening also lets Electron discover a password manager unlocked or installed
   after the current process initialized. Pending effects are not replayed.
4. If access still fails, preserve the profile and its original key store. Restore
   the correct protected key/account; deleting `asset-key.json` is not recovery.

Retry/reopen is desktop-only. A portal can show the status, but cannot restart the
host. The provider's status never returns credential material to either client.

## Clipboard, files and activation

Normal file pickers and save dialogs continue through the existing desktop
handlers. Paths with spaces and Unicode are preserved. Clipboard paste in the
web-assistance flow asks for native confirmation before reading anything. Cancel
does not read the clipboard. Portal paste uses the browser on the user's own
device. Sanitized clipboard writes are restricted to the trusted main frame;
other permissions retain the speech/capture policy and no global clipboard-read
grant is added.

Desktop notifications retain their in-app attention counterpart. Single-instance
activation now checks its explicit profile before focusing a window. Duplicate,
malformed and foreign profile arguments cannot redirect the running instance.

## Validation and its limits

The [review receipt](../resources/parity/p2-review.json) records exact suite counts
and evidence. Local checks include:

- Profile adoption, explicit locations, missing records, permissions, independent
  caches, legacy browser state, executable updates and profile-bound activation.
- Secure-provider policy, unsupported/fallback backends, backend changes, corrupt
  ciphertext, hard links, missing/locked stores and restoration of the original
  key without replacing encrypted data.
- Actual Windows and Linux Electron text/Office/PDF chat, saved credentials,
  close/reopen, checkpoint restore, export/import and original-source retention.
  These use synthetic inference responses and controlled file selections; they
  test the application workflow, not model accuracy or native picker grants.
- Real GNOME Keyring/libsecret, inside a private D-Bus session with synthetic
  data: encryption, fresh-process decryption, lock refusal, and original-key
  recovery after a simulated re-login. The normal desktop keyring is not touched.
- Actual Electron refusal of `basic_text` and an unavailable KWallet backend.
  Positive KWallet unlock/rotation is still a native KDE acceptance check.

An earlier overlapping GUI run probed unit-test HTTP fixtures through normal
automatic discovery. Those fixtures now return 404 for unrelated GETs instead of
trying to parse them as model JSON. The desktop workflow fixtures also wait for
startup discovery and tolerate formatting changes in their test-only hooks.

Run the source gate with `node scripts/ci-platform-gate.cjs`. On Windows, use a
normal account rather than an elevated or restricted tool-sandbox process. For
the actual desktop workflow, use `node scripts/parity/p2-desktop.cjs`; specify
`INFERINT_QA_ELECTRON` when using a separate pinned Electron binary. `--universal`
also runs the existing broader Windows media/coding fixture; that is not Linux
media-bundle qualification.

`scripts/parity/p2-storage.cjs` refuses an unmarked profile. The private GNOME
controller, `scripts/parity/p2-keyring.sh`, must run inside `dbus-run-session`
with explicitly selected extracted package root, Electron executable and marked
temporary lab. It does not install services or modify the user's keyring. The
same-password daemon restart is a re-login simulation, not proof of an actual
desktop unlock dialog or OS-password-change workflow.

## Acceptance still required before declaring P2 qualified

On the reference **native Ubuntu 24.04 GNOME/Wayland** machine, use a fresh normal
account to test native file-picker grants, keyboard/clipboard behavior,
notifications/click activation without a tray, OS login/keyring lock/unlock,
password changes and package updates with preserved credentials and conversations.
Repeat wallet unlock/reopen behavior on a real supported KWallet desktop before
claiming that environment. Test legacy Windows installer migration before
replacing an installation that still contains its data directory.

These are explicit qualification gates, not successful tests inferred from WSLg
or mocks. P3 services, boot behavior and watchdog changes are outside this step.
