# P0: Windows/Linux parity review package

Status: **in progress; ready for review, not fully accepted or qualified**.
This milestone has not enabled a Linux desktop, isolation provider or service.
P1 has not started. The implementation follows the milestone review stops in the
[parity plan](plans/2026-12-04-windows-linux-parity.md).

## What was delivered

- A [versioned requirement ledger](../resources/parity/requirements.json) with
  24 requirement IDs, owners, milestone assignments, Windows/Linux providers,
  evidence references and definite acceptance criteria.
- Fourteen end-to-end workflows covering every requirement, and an individual
  mapping for every one of the 22 current Windows-only guarded tests.
- Seven [CPU workload definitions](../resources/parity/cpu-workloads.json), pinned
  by SHA-256. These pin case definitions, not unqualified model weights or audio
  recordings. Native model/runtime/recording assets remain P5/P7 requirements.
- A contract validator which rejects uncovered tests, missing providers/criteria,
  unknown evidence, escaping paths, changed workload inputs and physical Linux
  qualification without a native reference host. It never grants capabilities or
  declares product parity complete.
- Read-only environment inspection and isolated mechanism probes, separate from
  shipping runtime code. Raw profiles, package downloads and logs stay in `.cache`.

The user confirmed **Ubuntu 24.04 GNOME/Wayland x64** as the native reference
target. The currently accessible Linux environment is WSL, not that reference
desktop. The ledger records the native machine as unavailable in this session.

## Feasibility results

| Probe | Observed result | What it does not establish |
| --- | --- | --- |
| Linux environment | Ubuntu 24.04 WSL, systemd 255.4, cgroup v2 and user/network namespaces available | Native GNOME/Wayland, hardware or before-login acceptance |
| Desktop services | Desktop portal, Secret Service and KWallet not present on the current user bus; graphical target inactive | User consent cannot be tested here; WSLg display variables alone are insufficient |
| Bubblewrap mechanism | Synthetic host read/write denied, approved-project write allowed, host loopback denied, synthetic inherited secret absent, capabilities dropped and no-new-privileges set | Shipping execution policy, scoped account/file provider, dependency closure or a native Ubuntu AppArmor installation |
| Parent-death revocation | Killing only the fixture sandbox parent stopped its detached descendants; unrelated host fixture listener remained alive | Portal permission revocation or production media supervision |
| Electron 45 storage API | Actual pinned Windows Electron 45.0.0 exposes both synchronous and asynchronous storage methods; DPAPI availability observed | Linux keyring unlock, revocation, cryptographic roundtrip or unattended boot |
| Portal lab readiness | Refuses to report WSL as a native desktop and exits blocked | Native grant, denial and closed-session rejection are still unrun |
| Existing protected-storage tests | Insecure backend refusal and unreadable-key preservation pass | A simulated backend test is not real GNOME/KWallet acceptance |

The sandbox lab used Ubuntu's `bubblewrap` **0.9.0-1ubuntu0.3** package, downloaded
and extracted only under the project cache. Package SHA-256:
`2461f1beee9cb04c8942739fe1a2b37e7b7c2a3d518f0779dc75f9245baa3094`.
Extracted executable SHA-256:
`e318903862396f96de3df57264e0158682b952fd3fb53ac23d876413e7b30f71`.
It ran without setuid/setgid, system installation, sudo or a host policy change.
The fixture child used the existing `/usr/bin/node` (22.22.1); the orchestration
and contract tests used Node 24.14.0. Production runtime/dependency closure is
still a separate P4 gate. Path-based host sockets, inherited descriptors and
adversarial mount races are not qualified by the loopback/canary spike.

The current WSL user already has lingering enabled. The probe only read that
state; it did not enable it. A running user manager is not evidence of an unlocked
keyring or a graphical session.

## Runtime and security decisions for review

1. Preserve the already qualified .NET 8 worker and its IPC bytes during P0.
   Before broader distribution, recommend moving to .NET 10 LTS through the
   same Windows/Linux protocol and security tests. The planning evidence records
   .NET 8's 2026-11-10 end of support. No target/runtime upgrade was performed.
2. The pinned Electron 45 already has async storage APIs. Isolate provider access
   and preserve existing encrypted formats in P2; do not assume an Electron 46
   upgrade can retain deprecated synchronous calls.
3. Bubblewrap is a viable mechanism in this WSL kernel. A shipping provider still
   needs the reviewed mount, IPC, network, file, UID, environment, cgroup and
   distribution/AppArmor policy from P4. No unrestricted fallback is permitted.
4. Sign-in startup and pre-login service operation remain different modes. Native
   boot/keyring behavior needs evidence; neither current WSL nor the Windows
   session supervisor qualifies arbitrary unattended protected workflows at boot.
5. Resource controls must disclose process-versus-thread counts and helper
   overhead. P0 does not relabel Linux `TasksMax` as Windows process-count parity.

## Reproduce the noninteractive checks

Focused P0 verification passed **13/13** Windows checks and **25/25** Linux checks,
with no failures or skips. The Linux selection additionally included the 12
existing worker/protocol parity tests. The real sandbox spike passed separately.
The portal prototype was syntax checked and its WSL refusal exercised; no native
GNOME grant was simulated or counted as a pass. The pinned Electron API was
inspected in a real windowless Windows process.
See the [content-free review receipt](../resources/parity/p0-review.json) for
scope, raw-log hashes, source pins and explicit incomplete gate fields.

The earlier full application suites remain the qualification baseline. They
were not rerun for this standalone audit/tooling milestone, which changes no
shipping application code.

From the repository root with its dependencies installed:

```sh
node scripts/check-platform-parity.cjs
node scripts/parity/environment.cjs
node --test --test-concurrency=1 test/platform-parity.test.cjs test/runtime-assets.test.cjs
```

Linux worker qualification can additionally run:

```sh
node --test --test-concurrency=1 test/native-worker-protocol.test.cjs test/native-worker-parity.test.cjs
```

The validator scans test syntax with Babel; it does not execute tests to infer a
claim. A new Windows-only test guard without a mapped Linux guarantee fails the
audit. Referencing a nonexistent counterpart also fails. The existing native
tests still require a real worker and the codec fixture built with
`node scripts/build-native.cjs --test-fixtures`.

To repeat the isolated lab, select an explicitly verified, unprivileged
`bubblewrap` executable:

```sh
node scripts/parity/sandbox-feasibility.cjs --bwrap /absolute/path/to/verified/bwrap
```

This creates synthetic canaries and a loopback listener, builds disposable
namespaces, exercises parent death, cleans only owned fixture processes and
removes its temporary files. It never enables Inferint isolation or changes
system services. A failure is not a passing feasibility result.

## Native GNOME review work still required

Use an unprivileged disposable QA user on the selected native Ubuntu desktop,
not the production profile. Record `scripts/parity/environment.cjs` output first.
Do not lock, reset or manipulate a real user's existing keyring for this lab.

1. Install/verify the QA machine's desktop portal and Python GObject/GIO
   prerequisites through its normal administrator process. No automatic package
   or privilege escalation is performed by these probes.
2. Run the portal lab once and cancel the OS permission dialog:

   ```sh
   python3 scripts/parity/portal-feasibility.py --expect deny
   ```

3. Run it again and explicitly allow pointer/keyboard control:

   ```sh
   python3 scripts/parity/portal-feasibility.py --expect grant
   ```

   This prototype requests no screenshots or persistent grant. It sends a single
   zero-motion request while authorized, closes its own session, then requires
   rejection of the same request after closure. It types no keys or clicks. An
   unsupported method or unexpected error does not count as verified revocation.
   It is syntax/readiness checked here, not yet native-GNOME validated; failures
   must be investigated rather than edited into a passing receipt.
4. Use the project's pinned **Linux Electron 45** runtime, with Chromium sandbox
   enabled, to inspect storage and then, only in the QA account, test synthetic
   roundtrips:

   ```sh
   "$ELECTRON_LINUX" scripts/parity/electron-storage-probe.cjs
   "$ELECTRON_LINUX" scripts/parity/electron-storage-probe.cjs --roundtrip
   ```

   The availability-only mode never reports a roundtrip pass. The explicit
   roundtrip may initialize the QA account's application secret provider; no
   plaintext test value or ciphertext is written into the receipt. Each run uses
   a disposable userData directory. Retain needed evidence, then remove only the
   identified QA temporary profiles after the process exits.
5. Under the QA user's control, repeat with missing, locked and unlocked storage,
   using a new process each time. The read-only availability run does not prove
   unlock/revocation. Do not use `--no-sandbox` or insecure storage as a workaround.
6. Review native startup/keyring constraints before approving the P3 service
   design. Actual reboot, logoff or keyring locking belongs to that explicit QA
   procedure; none was performed on the user's current machine.

## Gate and remaining blockers

The requirement/workflow/skip ledger is valid. Isolation mechanism feasibility
is demonstrated in WSL, and the pinned Windows Electron API was inspected.
The milestone is **not complete**: native GNOME permission grant/denial/revocation,
native keyring states and the reference-host manifest remain outstanding. Runtime
policy and the requirement ledger also await the milestone review.

P1 packaging and product runtime changes have not started. This is the planned
review checkpoint, not a claim that all Linux features have been implemented.
No production install, startup setting, profile, model, tunnel or reboot changed.
