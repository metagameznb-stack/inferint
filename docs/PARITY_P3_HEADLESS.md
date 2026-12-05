# P3: shared background chat core

Background chat is now an opt-in startup mode. It runs the existing composition
root, runtime, primary-model routing and authenticated portal without opening the
desktop chat window. There is no second implementation of chat or its workflows.
The normal command-worker request, receipt and raw-stream protocols are unchanged.
This is source engineering work; production and startup settings are unchanged.

## Setup and daily use

First configure the full chat portal and primary model in the desktop app. Open
**Automatic startup and crash restart**, choose **Run background chat through my
portal**, review the effects and approve the existing native confirmation. The
review binds the portal configuration as well as the application, supervisor and
optional related-server grant. Changing the portal after preview invalidates it.

Select **Switch to background chat now** when your work is idle. Inferint resumes
the reviewed watchdog and closes the desktop through the normal orderly shutdown.
The monitor then starts background mode. Merely choosing a startup mode does not
interrupt the current desktop conversation.

Opening the desktop app while background mode owns the profile requests a local
handoff. Active generation, coding, optimization, automation, file transfers, pending
confirmations and remote media resources prevent transfer. An idle core stops accepting new actions, pauses
automatic relaunch and closes its existing services before yielding the real
Electron profile lock. The desktop restores the existing startup grant using a
short-lived, one-use handoff ticket. Conversations remain in the same profile;
no second writer opens that profile during the transfer. The local owner channel
uses an independent private token and exposes no chat or arbitrary execution API.

## Password stores and restart behavior

Before opening the conversation store, runtime database, tools or models, the
background core waits for OS-protected storage. It does not ask the portal user
for an OS account password and never saves one. There is no plaintext or new
portable-key fallback. Existing encrypted files are preserved.

On the Ubuntu GNOME target, Secret Service metadata must identify an unlocked
default collection. The checks never invoke the service's Unlock method or an
interactive password prompt. A fresh, supervised Electron probe then checks the
same secure-storage policy and can decrypt the existing protected asset key.
Windows probes use the existing DPAPI policy and the same original-key check.
Only a readiness result leaves the probe, never decrypted key material. Native
supervision bounds the probe and confirms descendant cleanup; its recent
receipts are capped. Retry uses a fresh process to avoid stale backend state.

While waiting, the saved portal port serves only a generic waiting page. It
accepts no login, prompt, file, tool or configuration action and reveals no
profile, model inventory or conversation. Heartbeats keep the watchdog informed
without burning through restart attempts. The gate rechecks every 30 seconds.
After the OS store is unlocked, the waiting listener closes and the existing
authenticated portal takes over. Interrupted requests retain the existing
recovery rules; nothing is replayed just because storage became ready.

Unattended jobs cannot open native dialogs, file pickers or desktop browser
windows. They report owner attention instead of assuming consent or waiting for
an invisible click. Portal-bound requests retain the existing authenticated
remote prompt, upload and download adapters.

## What boot support means

Linux can start this background core without DISPLAY or WAYLAND_DISPLAY. Reviewed
Linux boot monitoring still requires separately enabled user lingering. The
generated command includes the pinned Electron headless platform switches; it
does not disable Chromium's sandbox. The related server launches only through
its separate saved grant, fresh resource checks and port/ownership checks.

**A normal GNOME keyring may stay locked until desktop login.** In that case the
core starts at boot but chat waits. An administrator may arrange an appropriate
OS unlock mechanism, but Inferint does not silently bypass that requirement.
This is not a promise that every configuration is immediately usable before login.

Windows background mode works under an ordinary signed-in user. The opt-in
[Windows boot provider](PARITY_P3_BOOT.md) is also implemented: Windows owns the
password-logon task credential and runs it with normal user permissions. Native
batch/profile/DPAPI and physical pre-login behavior still require acceptance.

## Verification and its limits

[Clean Windows and Ubuntu CI](https://github.com/metagameznb-stack/inferint/actions/runs/47563042422)
passed on runtime source commit `c35adb735e15a546e1a542b4b7029b352c9de1b6`:

| Platform | Passed | Platform skips | Failures | Preview build |
| --- | ---: | ---: | ---: | --- |
| Windows standard user | 1,562 | 6 | 0 | Passed |
| Ubuntu 24.04 | 1,546 | 22 | 0 | Debian and portable passed |

The [qualification receipt](../resources/parity/p3-headless-qualification.json)
records these exact source gates separately from local engineering-preview
smokes and the remaining physical acceptance. The final evidence commit changes
only documentation and the receipt; tested runtime files remain unchanged.


Local source checks exercise the real compiled supervisor launching background
mode, protected-store waiting, token authentication, busy refusal, one-use owner
handoff tickets and changed-portal refusal. The legacy worker codec remains under
its golden byte comparisons. Linux now pins controller/supervisor identity before
launch and rechecks controller loss when finalizing a receipt, preventing an
immediate controller exit from being mislabeled as finished. The regression
requires confirmed cleanup, including repeated immediate-loss runs. The coding
benchmark reference-server fixture also uses a bounded ten-second cold-start
budget with early-exit diagnostics; exact HTTP and holdout assertions remain.

The real Electron smoke uses the normal main module, actual OS-protected storage
and authenticated portal. It signs in, uses the configured primary model route,
saves a synthetic model reply and yields the profile to a second real desktop
process. Windows and no-display Linux/private-GNOME runs pass. A locked-store run
also confirms unchanged conversation bytes, no runtime database/model startup,
and successful automatic startup after the original private OS store is unlocked.
The Linux desktop-renderer test suppresses the tray because no desktop display
exists; it does not qualify native GNOME tray behavior. Tunnel inspection and
model output are fixtures: these checks neither configure Tailscale nor prove
inference quality. No physical boot or login/logout is performed.

Repeatable opt-in entry points are `test/headless-app.cjs`,
`test/headless-takeover.cjs` and `scripts/parity/p3-headless-keyring.sh`. They require
fresh disposable profiles. The shell controller uses the marked private P2
keyring lab, and can enable `INFERINT_HEADLESS_LOCK_TEST=1` or
`INFERINT_HEADLESS_TAKEOVER=1`. It starts/stops only its own lab processes. The
normal source gate includes `test/headless-core.test.cjs` and
`test/lifecycle-supervisor.test.cjs`.

The [boot-provider checkpoint](PARITY_P3_BOOT.md) adds Windows enrollment, a
cross-session profile lease and repeatable core/server fault coverage. P3 still
requires native GNOME startup/permission acceptance, native target fault
acceptance and separately authorized physical boot qualification. Linux media bundles remain P5 work. This step does
not start P4 or update the installed production app.

## Code guide

- `src/lifecycle/headless.cjs`: reviewed portal grant, waiting listener,
  credential metadata, supervised readiness and bounded receipts.
- `src/lifecycle/secret-probe.cjs`: isolated secure-storage/original-key check.
- `src/lifecycle/owner-channel.cjs`: private owner handoff and one-use ticket.
- `src/main.cjs`: early headless entry, the shared composition root and orderly
  transfer after actual profile-lock acquisition.
- `src/lifecycle/service.cjs` and `LifecycleSupervisor.cs`: reviewed launch mode,
  executable pins, background launch and existing retry policy.

The display-free backend follows [Chromium's Ozone headless platform](https://chromium.googlesource.com/chromium/src/+/HEAD/docs/ozone_overview.md).
It is verified against the pinned Electron build rather than inferred from the
existence of a command-line flag.
