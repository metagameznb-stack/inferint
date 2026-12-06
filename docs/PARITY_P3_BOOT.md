# P3: Windows boot enrollment and final acceptance

The Windows boot provider is implemented in source. It is opt-in, uses the
shared background chat core, and keeps the normal worker protocol unchanged.
The installed production app and its startup settings have not been changed.
No reboot, logout, account creation or real startup enrollment was performed
while implementing this checkpoint. **P3 is not physically qualified yet.**

## Set up Windows boot startup

1. Configure the primary model and enable the full chat portal in the desktop.
2. Open **Automatic startup and crash restart**. Enable automatic restart,
   choose **Run background chat through my portal**, and select the Windows
   startup checkbox. Sign-in startup can also be selected.
3. Review the settings, then apply the reviewed plan in the native confirmation.
4. Windows requests administrator approval to create the boot trigger. It then
   asks for the original user's account password on the Windows secure desktop.
   Enter that account's password, **not a Windows Hello PIN**. If an administrator
   supplied UAC credentials for another user, the startup task still belongs to
   the original user. The helper rejects a different startup account.
5. Inferint checks the saved task before enabling the policy. Cancelling,
   denying authorization, changing reviewed settings or registration failure
   leaves the new policy disabled with a visible error.

This supports password-capable local and Active Directory user accounts. A
Windows Hello-only account, an Azure AD-only account, an expired password or a
policy denying batch logon needs another startup arrangement. Changing the
account password may require startup setup again. Windows manages the task's
credential; Inferint saves no account password in its profile, logs, arguments,
environment, receipt or JavaScript values. Native credential buffers are cleared
and the short-lived registration helper exits after enrollment.

The task runs with the original user's normal permissions, never as SYSTEM or
with the highest-permission setting. UAC authorizes registration, not chat,
models or tools. The password-free S4U mode is deliberately not used: Windows
documents that it cannot access encrypted files or network credentials.

The task starts the pinned supervisor after a 30-second boot delay. The
supervisor starts the pinned background core. Protected-storage checks still
run before saved conversations, tools, models or runtime databases open. This
does not guarantee that every account's protected storage works before login;
an unavailable store remains in the stable waiting state.

Use **Disable and remove startup** to remove only this profile's owned task.
Replacing or removing a boot task requires Windows administrator approval again;
removal does not ask for the account password. It does not kill an open app or
external inference server. **Pause** keeps the registration but holds relaunches.

## What changed in ownership and recovery

A profile-wide OS pipe lease now complements Electron's per-session singleton.
It is acquired before any profile data opens and excludes another writer across
Windows batch/desktop sessions. It exposes no command interface. Process exit
releases it automatically. The existing authenticated local handoff still waits
for active work, closes the old owner and restores the same conversation.

Startup enrollment binds exact request bytes, a five-minute expiry, the
disabled policy, the executable/archive/supervisor hashes and the original user
SID. The native helper holds read locks and waits for the old disabled monitor
to release its lease before updating the task. Only its fixed monitor action,
normal-permission principal and owned task can be changed. Changed portal/app
settings are checked again after the awaited OS operation, before policy enable.

## Repeatable checks without installing startup

Build the native helpers and run:

```sh
node --test test/lifecycle-windows.test.cjs test/lifecycle-supervisor.test.cjs test/profile-lease.test.cjs test/lifecycle-acceptance.test.cjs
node scripts/ci-platform-gate.cjs
```

On Windows the native task check uses Task Scheduler's **validation-only** flag;
it neither registers a task nor opens credential UI. It checks the password-logon
type, normal permission level, boot/sign-in triggers and fixed action. It also
requires stale or changed requests to fail. Windows sandboxed shells may deny
COM access; run this read-only check as the ordinary desktop user outside that
sandbox. Do not run the full worker suite elevated.

The compiled supervisor fault test crashes disposable model-free cores, replaces
the monitor, verifies the persisted retry allowance, exhausts it and requires
explicit resume. It runs on both OSes.

For an opt-in real Electron/portal managed-server test, set a fresh absolute
`INFERINT_HEADLESS_QA_ROOT`, `INFERINT_HEADLESS_SERVER_FAULTS=1` and
`INFERINT_QA_NODE` to the absolute Node executable. Launch Electron with
`test/headless-app.cjs`. On no-display Linux use the existing marked private
keyring lab through `scripts/parity/p3-headless-keyring.sh`. The resulting
`server-faults.json` requires two real child-server restarts, continued chat and
retry exhaustion. The model, resource assessment and tunnel readback are
synthetic; this is ownership/recovery evidence, not model or hardware tuning.

## Qualification checkpoint

[Clean Windows and Ubuntu CI](https://github.com/metagameznb-stack/inferint/actions/runs/47584617298)
passed on qualification source `b1c493c9fee9dd36d7baddaf4c3d6ebbea2d16a0`:

| Platform | Passed | Platform skips | Failures | Preview build |
| --- | ---: | ---: | ---: | --- |
| Windows standard user | 1,569 | 6 | 0 | Passed |
| Ubuntu 24.04 | 1,553 | 22 | 0 | Debian and portable passed |

The [qualification receipt](../resources/parity/p3-boot-qualification.json)
separates exact CI source gates from the local source smokes and remaining
native acceptance. The runtime-crash fixture observes actual child termination
within twelve seconds against a thirty-second command lifetime, so ordinary
command expiry cannot satisfy controller-loss cleanup. Its interrupted-work
assertions remain unchanged. No production runtime code was changed for that
fixture correction.

The evidence commit changes documentation and the receipt only. Source is on
`p3-windows-boot`; the original local machines documentation commit is retained
on local `main` and its files are unchanged in this review snapshot.

## Native desktop and physical startup acceptance

These are remaining acceptance tasks, not successful tests inferred from CI.
Run `node scripts/parity/p3-native-preflight.cjs` on the acceptance machine.
It records only environment metadata and refuses WSL or a missing GNOME/Wayland
session for Linux desktop qualification. Passing preflight does not pass the
following steps. Use a disposable profile and an engineering preview, not the
production profile. Keep a separate copy of the test conversation and settings.

| Step | Action and required observation |
| --- | --- |
| Native desktop | On Ubuntu 24.04 GNOME/Wayland, open the packaged desktop, configure the portal, complete chat and file interactions, close/reopen and confirm the same saved conversation. Observe the actual desktop prompts; a hidden-renderer smoke is insufficient. |
| Sign-in registration | Review and enable startup. Inspect the exact owned user unit or Windows task and principal. Sign out/in only after the machine owner separately authorizes it. One owner opens the profile and the saved conversation remains intact. |
| Background transfer | Switch idle desktop to background. Use authenticated portal chat, then reopen desktop and confirm a single profile owner. Active generation, pending confirmations and transfers must refuse handoff. |
| App and server faults | Repeat disposable core/helper/server fault checks on that native host; capture receipts, retry counts and saved state. Never fault an unrelated server or real work. |
| Locked store | With a disposable OS-protected store, verify the waiting page exposes no saved data or action routes, consumes no crash retries and opens only the original key after OS unlock. Never lock or replace the person's real keyring to run this test. |
| Physical boot | Only after separate reboot authorization, boot the target with reviewed background startup. Before desktop sign-in, use another browser to observe either the generic locked-store page or authenticated chat according to actual OS readiness. After sign-in confirm the same conversation, one owner and no replay of uncertain actions. Record whether pre-login chat truly worked; a later successful login does not prove it. |
| Removal | Disable/remove this test profile's startup. Confirm only its owned registration is removed, a second profile's registration remains and no restart occurs at the next separately authorized sign-in/boot. |

Until those observations exist, `preLoginChatQualified` stays false and P3 stays
partial. The available Linux test environment is WSL; it cannot certify the
selected native GNOME target. No instruction in this checklist authorizes this
assistant to reboot the current PC. P4 is not started by this checkpoint.

## Code guide and upstream rules

- `src/lifecycle/windows.cjs`: expiring, hash-bound native enrollment boundary;
  no credentials or scripts cross it.
- `src/native/LifecycleWindows.cs`: native UAC, secure credential prompt, fixed
  Task Scheduler definition, ownership checks and readback.
- `src/lifecycle/profile-lease.cjs`: independent cross-session writer exclusion.
- `src/lifecycle/service.cjs`: preview/apply, disabled-on-failure and final grant
  rechecks; `src/renderer/lifecycle-panel.js` exposes the reviewed option.

The implementation follows Microsoft's [task registration and boot-trigger rules](https://learn.microsoft.com/en-us/windows/win32/taskschd/taskfolder-registertaskdefinition),
[logon types and S4U restrictions](https://learn.microsoft.com/en-us/windows/win32/taskschd/principal-logontype),
and [secure credential prompt and buffer cleanup](https://learn.microsoft.com/en-us/windows/win32/api/wincred/nf-wincred-creduipromptforwindowscredentialsw).
