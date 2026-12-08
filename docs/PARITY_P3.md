# P3: owned processes, watchdog and startup

P3 is an **engineering checkpoint, not completed platform parity**. The shared
supervisor, Linux startup controls and streaming transport are implemented.
[The shared background chat core](PARITY_P3_HEADLESS.md) is now implemented,
with an OS-unlock gate and owner handoff. The [Windows boot provider](PARITY_P3_BOOT.md)
is implemented; native GNOME startup/logout, physical boot acceptance and Linux
media integration remain open. Production has not been updated or rebooted.

## What is implemented

The command worker and independent startup supervisor both publish with the
pinned .NET 10 SDK for Windows x64 and Linux x64. The Windows supervisor remains
windowless. The supervisor build no longer depends on the Framework compiler.
The existing command request/receipt codec and raw command streams are unchanged.
New release manifests use `inferint.native-artifacts/2`, requiring the worker,
supervisor and runtime notices. The verifier still understands earlier manifests.

Git task workspaces now use the same native command supervisor on Linux as on
Windows. Cancellation, deadlines and output limits cannot silently fall back to
an unmanaged child. Existing hooks/filter restrictions and uncertain acceptance
review remain in force. Linux requires a user systemd manager and cgroup v2.
Each command has process, memory and CPU limits. There is extra per-command
startup cost; a persistent supervisor is a possible later optimization, not a
reason to omit cleanup confirmation.

Linux also has an opt-in `inferint.interactive-launch/1` transport. A private,
hash-pinned request file carries launch configuration; stdin, stdout and stderr
remain the helper's original byte streams. Cancellation stops the owned cgroup,
including detached descendants. Completion requires a confirmed native receipt.
A cleanup deadline returns an explicit uncertain result rather than hanging.
This provides the transport for P5 media work; it does not qualify Linux speech
or vision bundles or replace their existing Windows providers.

## Startup controls

Open **Automatic startup and crash restart**, choose settings, select **Review
startup settings**, then approve the native confirmation. Merely opening the
panel changes nothing. Review tokens expire and cannot be reused. Changed app,
supervisor or selected server bytes/settings require a new review.

On Windows, the reviewed task runs as the signed-in user without elevation.
On Linux, a profile-specific user unit starts at `graphical-session.target`.
**Disable and remove startup** removes only this profile's owned registration.
Pause leaves the app and server running; Resume explicitly resets the retry
allowance. Closing the window keeps the app in a notification area only when
that desktop actually provides one. Otherwise the normal close path remains.

The Linux provider rejects foreign unit files, links, writable shared paths,
unexpected manager definitions, additional drop-ins and changed unit bytes.
It never runs a shell assembled from model output. If registration or startup
fails, the newly requested policy stays disabled and reports the failure.
Stopping a monitor does not terminate the user's existing app.
The unit preserves Chromium's normal sandbox selection; it neither injects
`--no-sandbox` nor prevents the installed setuid sandbox from working on hosts
where unprivileged user namespaces are unavailable.

App recovery permits an initial launch and two retries; ten healthy minutes
replenish the allowance. A replacement monitor reads the persisted allowance.
Duplicate monitors exit without launching another app. A live process with an
old heartbeat is reported for inspection; it is neither killed nor duplicated.
An explicit settings review or Resume can reset the allowance.

## Boot, login and protected credentials

Linux optionally registers a **boot monitor** under `default.target`. This
requires user lingering to have been enabled separately. An administrator/user
can explicitly configure that account-wide policy with
`loginctl enable-linger USERNAME`, subject to the system's authorization rules.
Inferint does not enable or disable lingering as a hidden side effect of startup
setup. Disabling Inferint does not change another application's lingering policy.

The boot monitor loads no model, credential or tool. Without an active graphical
session it reports `waiting_for_session` without consuming crash retries. It
obtains the desktop display/session environment from the user manager before
launching the approved app. Once an app is alive with locked protected storage,
the monitor reports `waiting_for_unlock` and leaves that app running. The user
uses the existing protected-storage recovery controls; there is no plaintext
fallback, key replacement or restart storm.

**Desktop-mode boot monitoring is not a pre-login chat service.** The opt-in
[background core](PARITY_P3_HEADLESS.md) can run without a display, but waits for
OS-protected storage. The [Windows boot provider](PARITY_P3_BOOT.md) uses administrator registration
and an OS-managed password-logon task rather than S4U, which cannot access
encrypted files or network credentials. Actual pre-login availability remains
unqualified until native account/storage and physical boot tests pass.

## Related inference servers and interrupted work

Restart permission for Inferint does not authorize starting arbitrary servers.
The user separately selects a saved managed profile with recovery enabled.
Its executable and launch settings are pinned. Fresh resource admission and an
unoccupied loopback port are required. An already listening external server is
left alone. Changed profile bytes/settings require review again.

No saved tool call, unfinished model request or uncertain external action is
automatically replayed by the watchdog. Existing crash-recovery review governs
those actions. The supervisor cannot itself run chat tools or tune a model.

## Initial foundation evidence and remaining acceptance

The later shared-core result is recorded in the [background checkpoint](PARITY_P3_HEADLESS.md).
The initial [Windows and Ubuntu CI](https://github.com/metagameznb-stack/inferint/actions/runs/47551986743)
passed on runtime source commit `316036cdaa0b70884b1cbbadbf1c2e251c67bfef`:

| Platform | Passed | Platform skips | Failures | Preview build |
| --- | ---: | ---: | ---: | --- |
| Windows standard user | 1,549 | 6 | 0 | Passed |
| Ubuntu 24.04 | 1,533 | 22 | 0 | Debian and portable passed |

Local packaged smoke checks passed on Windows and Linux/WSLg: the UI rendered,
the preload bridge worked, renderer Node access remained unavailable, the
profile was writable and browser sandboxing stayed enabled. Both packaged
native inventories verified the worker, supervisor and runtime notices.

Focused tests cover native binary stream preservation, finite lifetime with
open stdin and detached-child cancellation on Linux; foreign-unit refusal and
failed registration; and locked storage, duplicate monitors and monitor
replacement on both OSes. The existing disposable Windows qualification also
verifies two retries, exhaustion, changed application rejection, pause and
simulated session-end holding. No production task was registered by these checks.

An additional opt-in Linux smoke creates only a fresh **transient** user unit,
kills its monitor, verifies systemd restarts it, confirms that waiting for a
session consumes no app retries, then checks pause/disable and removes the unit.
Run from the checkout after building the native helpers, as a normal Linux user
with no active graphical-session target:

```sh
INFERINT_P3_LIFECYCLE_CHECK=1 node scripts/parity/p3-lifecycle.cjs
```

It records `.cache/parity-p3/linux-monitor-fault.json`. The script was executed
successfully under WSL; it neither enables login/boot registration nor changes
lingering. This repeatable QA script and the evidence documentation were added
after the tested runtime revision; packaged runtime files are unchanged.
The [machine-readable receipt](../resources/parity/p3-qualification.json) separates
these checks from unperformed native desktop/boot acceptance.

Windows boot enrollment and automated core/server faults are now implemented
(see the [boot checkpoint](PARITY_P3_BOOT.md)). Still required within P3: native
GNOME login/logout, native target fault acceptance, startup registration/removal; and separately
authorized physical boot acceptance. WSL and CI cannot substitute for those
desktop/boot checks. P4 is not started by this checkpoint.

## Implementation guide

- `src/lifecycle/service.cjs`: preview, grant pins, disabled-on-failure policy,
  heartbeat and separate server approval.
- `src/lifecycle/linux.cjs`: reviewed user-unit generation, ownership checks,
  manager inspection and registration/removal.
- `src/native/LifecycleSupervisor.cs`: independent lease, process identity,
  retry budget, session/unlock waiting and application launch.
- `src/execution/interactive-runner.cjs` and `WorkerLinux.cs`: versioned helper
  transport, cgroup supervision and cleanup receipt.
- `src/repositories/git.cjs`: shared native Git execution.
- `test/lifecycle*.cjs`, `test/interactive-runner.test.cjs` and
  `test/native-worker-*.test.cjs`: policy, process and wire-format evidence.

The boot/session design follows [systemd's user lingering documentation](https://www.freedesktop.org/software/systemd/man/latest/loginctl.html),
[graphical session targets](https://www.freedesktop.org/software/systemd/man/latest/systemd.special.html),
and Microsoft's [task registration and S4U restrictions](https://learn.microsoft.com/en-us/windows/win32/taskschd/taskfolder-registertaskdefinition).
