# Crash recovery and automatic startup

Source version **0.54.4** includes the shared Windows/Linux supervisor,
[background chat core](PARITY_P3_HEADLESS.md) and reviewed
[Windows boot enrollment](PARITY_P3_BOOT.md). Production and startup settings have
not been changed by this parity work, and no new reboot was performed. The
historical packaged results linked below do not qualify this new boot provider.
Native GNOME and physical startup acceptance remain pending.

## 1. The recovery promise

After an unexpected stop, Inferint aims to reopen the most recent durable state,
explain what it has, and prevent uncertain actions from being repeated. It cannot
restore unsaved bytes, guarantee power-loss survival, roll back a remote service,
or resume an arbitrary model response at the exact interrupted token.

Four things are different:

| Item | What can be recovered | What is not implied |
| --- | --- | --- |
| Conversation | Committed messages, saved partial replies, summaries, retained tool results and attachment references | Every external file still exists, or every source was fully processed |
| Execution state | Protected runtime checkpoint, task record, pending-action evidence and command journal | The interrupted operation did or did not happen externally |
| Model context | Reconstruct from saved conversation; optionally restore a compatible native cache | Generic cross-server KV portability or verified reuse merely because a cache file loaded |
| Running programs | Restart the approved harness; optionally launch a separately reviewed managed runner | Permission to kill/adopt a foreign process or automatically replay tasks |

The report's retained-data counts are captured when data is reopened/restored.
New messages afterward do not inflate the number described as restored. The
report file contains counts/provenance, not another copy of private message text.

## 2. Read the conversation recovery report

1. Open the conversation that was active before the crash.
2. Select **Review recovery report**.
3. Read **Restored**: message, tool-result, attachment-reference and summary counts.
4. Read **Context and cache** using the meanings below.
5. Read **Interrupted**: saved partial responses and task status.
6. Resolve each blocking record using external evidence.
7. Close the report and explicitly send or resume the intended next request.

Opening a report can match an already-saved tool reply to its durable delivery
record using existing route/digest proof. This acknowledges retained data; it does
not resend it or rerun the tool.

| Context state | Plain meaning |
| --- | --- |
| Rebuild pending | The conversation is present; the next request will reconstruct context unless you explicitly load compatible native state |
| Native state loaded | A compatible native file was loaded; actual reuse remains unverified |
| Reused | The runner reported positive cached-token reuse |
| Rebuilt | The runner reported zero cached tokens for the continued request |
| Unverified | The conversation continued, but usable cache telemetry was absent |

Restarting the app invalidates a previous live native-slot binding. Inferint does
not assume a cache still belongs to this process or silently restore one at boot.
Native save/restore remains limited to the qualified llama.cpp conditions in
[conversation states](SESSION_STATES.md). Other compatible connections can rebuild
context from retained conversation data.

## 3. Reconcile an uncertain external action

An operation may complete externally just before the harness loses its receipt.
For example, a file could be written, a message sent, or a server configuration
changed even though the local call ended without a settled result.

Do not guess. Inspect the destination: read the expected file, check the remote
service's record, compare IDs/timestamps, or use its own audit trail. Then record a
specific verification note and the outcome you established:

- **Completed** means you verified the operation occurred. It does not recover a
  missing result or authorize doing it again.
- **Not executed** means you verified it did not occur. A later explicit request
  can decide what to do next; recording the outcome does not retry it.
- **Unknown** keeps the conversation paused. This is the correct choice when the
  available evidence is insufficient.

Capability and connector records open their native review controls. Interrupted
task/journal actions offer a verified-outcome form. Review uses the current record
identity/revision; a stale form cannot settle a newer action. Notes need at least
twenty characters so the decision can carry actual inspection evidence.

Uncertain saved-reply delivery is separate from the external operation. If the
reply cannot be matched to a saved conversation message, inspect the originating
conversation and external effects. **Discard reviewed saved reply** cancels only
its delivery record. It neither undoes the operation nor repeats it. A delivered
or changed record rejects a repeated discard.

An unknown action blocks its affected conversation. If its conversation scope
cannot be verified, the block applies conservatively to all conversations. A
truncated display does not remove hidden blockers. Review remaining records in
Capabilities until the report allows continuation.

## 4. Handle protected checkpoint conflicts

The protected runtime can have a newer checkpoint than the desktop's saved view.
Automatic projection occurs only when compatibility and ownership checks pass.
A conflict stays visible and blocks continuation. **Review runtime checkpoint**
opens an explicit recovery confirmation. The host preserves a protected backup of
its current view, rechecks the checkpoint fingerprint and then restores the view.
Pending actions remain pending until reconciled.

If the protected runtime or its key is unavailable, do not manufacture a fresh
key or delete the ledger to get past the block. Restore the original account/key
environment or inspect the retained records. Repairing presentation metadata does
not repair execution authority. A damaged optional `recovery-report.json` is kept
for inspection; the authoritative ledgers continue to decide what is blocked.

## 5. Configure automatic restart and sign-in startup

The source first-run discovery screen recommends this
setup before a connection is required. **Availability and remote chat** in the
main header also opens the existing reviewed controls, plus scheduled care and
the optional browser portal. See [availability setup](AVAILABILITY_AND_REMOTE_CHAT.md).
For background and boot startup, also follow the [current P3 setup](PARITY_P3_BOOT.md).

Open **Managed runners → Configure automatic startup**. Alternatively, with an
existing conversation in Auto mode, send **Set up Inferint as a service**. That
explicit request opens the same setup form locally without model inference.
Questions about services and requests concerning other programs remain chat.

Choose each setting deliberately:

1. **Restart Inferint automatically after an unexpected exit** enables the
   independent, model-free monitor.
2. **Start after I sign into Windows** registers this data profile's current-user
   Task Scheduler entry. It does not request administrator privileges or a password.
3. **Related inference server to launch** is optional. Choose a saved managed
   profile with crash recovery enabled. None means no additional automatic runner.
4. Select **Review startup settings**. Check the app executable, data directory,
   planned effects and limits.
5. Select **Apply reviewed startup settings** and confirm the native dialog.

The runner is launched on the next normal Inferint startup, not during setup.
You can start it manually now through Managed runners and its normal confirmation.

Editing any field invalidates the preview. The preview expires after five minutes.
Changing the policy, app bytes, supervisor bytes or selected runner during review
also invalidates it. A Windows registration failure leaves the new policy disabled
and visible for review. Disabling supervision removes only this profile's owned
sign-in task; an unexpected task with the same name is not overwritten.

## 6. Understand boot, sign-in and a system service

Desktop mode starts after sign-in as the current user. The opt-in background
mode runs the same chat and portal workflows without a desktop window and waits
for OS-protected storage before opening conversations, models or tools.

Windows boot enrollment requires administrator approval and a password-capable
local/domain account. Windows collects and stores the task credential; the app
and related server run with normal account permissions. Linux uses a reviewed
user unit; boot monitoring requires user lingering to be enabled separately.
The [P3 boot guide](PARITY_P3_BOOT.md) explains setup, account limitations,
disable/removal and the remaining native acceptance checks.

An already-present process is checked by executable path, creation time and
heartbeat; a reused PID is insufficient. A profile-wide lease prevents another
writer across Windows batch/desktop sessions. Opening the desktop requests an
idle handoff from background mode and preserves the same conversation. Active
work or transfers hold the handoff. These source checks do not establish physical
pre-login availability, and this guide does not authorize a reboot or logout.

## 7. What the monitor does

The native `InferintSupervisor.exe` runs independently of Electron and any model.
It holds an exclusive lock for the data profile and checks policy/process state
approximately every two seconds. Inferint writes a heartbeat every five seconds.
A heartbeat older than thirty seconds is reported as waiting/unresponsive evidence;
the monitor does not kill a live process or start a duplicate just because a
heartbeat is late.

Before launch, the monitor verifies SHA-256 pins for the executable, app archive
(or source entry file) and itself. It requires at least 512 MiB of available RAM
for the harness launch. That is not a model-memory estimate. Runner admission
uses the separate hardware/resource planner.

The initial start is followed by at most two crash-recovery retries, with bounded
delay. Exhaustion leaves a model-free **Needs review** status until the owner
chooses Resume. Ten minutes of continuously healthy operation replenishes the
normal crash allowance. Restarting the monitor alone preserves its retry record.
A Windows session-end notification holds relaunch for thirty seconds and records
a fresh allowance for the next sign-in; it does not unpause a paused policy. If
shutdown is cancelled, the hold expires and normal monitoring continues. The
fixture verifies this marker/hold transition. A separate packaged 0.40.0 journey
also passed an actual Windows reboot and subsequent sign-in with the real model.
The Windows task also requests up to two monitor restarts if the monitor fails;
repeat acceptance on other deployments. Power-cut recovery remains unqualified.

Reinstallation, a changed source file or a new packaged version changes approval
pins. Reopen Inferint manually and review setup for the new version. Resume alone
does not reapprove different application bytes.

## 8. Pause, close, quit and resume

With supervision enabled, closing the desktop window hides it in the Windows
notification area. Double-click the icon or choose **Open Inferint** to reopen it.
There are separate controls for **Pause automatic restart**, **Resume automatic
restart**, and **Quit Inferint and pause automatic restart**.

Pause does not kill the harness, stop a runner, cancel a task, or revoke its tools.
It stops future monitor launches until resumed and persists across app restarts
and reboots. Use normal task/server stop controls when you want work stopped.
This Pause controls Inferint's monitor and selected next-start launch. A currently
owned runner's independently enabled **Recover** profile setting remains separate;
stop the runner explicitly when it must not restart during your maintenance.
Resume explicitly resets the monitor's retry-review hold. It does not start an
interrupted coding task or retry an uncertain tool action.

If supervision is disabled, the earlier **Keep coding tasks running when I close
the window** preference retains its narrower behavior during eligible active
runtime work. It does not install a sign-in task. These are separate preferences.

## 9. Launch the related inference server

The selected profile is bound to its complete launch configuration and executable
hash. Changing its command, arguments, environment, model or executable requires a
fresh startup review. Runtime bookkeeping such as desired-running state is not
treated as a new launch configuration.

At startup Inferint checks the port, takes fresh resource evidence, checks the port
again and rechecks the grant before spawning. A port already occupied is left
alone: Inferint can use its existing connection normally but does not acquire
process ownership from that fact. This also prevents blindly starting a second
large model when an orphaned server survived a harness crash.
Unknown resource feasibility normally blocks automatic launch/recovery. A narrow
cold-start exception reuses the conservative native optimization envelope for a
previously observed, unchanged llama.cpp b11960 dense Qwen3.5 recipe: one slot,
explicit context of 2,048–16,384 tokens, bounded batch and thread settings, no
draft model or multimodal projector, and mapped arguments only. Setup pins the
model, runtime dependencies and hardware fingerprints; startup checks them again
and samples current memory and temperature. This is an **estimated startup
admission**, not measured workload qualification. Changed fingerprints, unmapped
settings and insufficient headroom hold startup for review. Other unknown cases
remain blocked. Inspect the
resource report and use the separately reviewed manual start path when needed;
startup never treats missing memory evidence as proof that a model will fit.

Owned runner crash recovery has at most two retries and rechecks resources/port
availability. A retry does not bypass optimization transaction locks. Managed
configured deployments retain their own dependency/resource startup checks;
unsupported deployment adapters do not become supported just by enabling a monitor.

## 10. Locate the evidence

Paths below are relative to the chosen data directory:

| File or directory | Purpose |
| --- | --- |
| `state.json` | Working conversations, settings, managed profiles and task projections |
| `runtime/` | Protected runtime state, execution ownership, durable capability queue and keys |
| `recovery-report.json` | Bounded counts/provenance for the human-readable report |
| `lifecycle/config.json` | Explicit app/runner startup policy and approved file hashes |
| `lifecycle/heartbeat.json` | Current app PID, creation-time estimate, profile and freshness |
| `lifecycle/monitor-state.json` | Retry count and explicit resume token |
| `lifecycle/status.json` | Monitor state, explanation, launch count and timestamp |
| `lifecycle/monitor.lock` | Exclusive monitor lease; the OS releases its handle after exit |
| `sessions/`, `session-cache/` | Portable conversation snapshots and optional compatible native state |
| `diagnostics/`, action journals and run journals | Correlated lifecycle, dispatch and review evidence |

These files are not intended as a manual settings interface. Do not copy startup
grants into another employee's profile. Destination setup needs its own account,
paths, resource checks and approval. Raw local evidence is excluded from GitHub.

## 11. Troubleshooting

| Symptom | Check and next step |
| --- | --- |
| Send is disabled after a crash | Open the recovery report; review each current checkpoint/tool/delivery blocker |
| You cannot determine a tool outcome | Leave it unknown and inspect the destination; do not mark it not executed merely to unlock Send |
| Native cache cannot load | Reopen the conversation without native state and rebuild context on an explicit next request |
| Report summary is damaged | Preserve it; inspect the authoritative ledger/key errors separately |
| Startup helper unavailable | Build/install a version containing the native supervisor before enabling it |
| Startup task registration denied | Check current-user Task Scheduler policy; no administrator/system-service fallback is attempted |
| Monitor says app changed | Open the intended version manually and review setup again |
| App is alive but heartbeat is stale | Inspect the app/OS; a hung process is not automatically terminated |
| Retry limit reached | Inspect logs/recovery, fix the cause, then explicitly Resume automatic restart |
| Runner did not start | Check selected profile, changed hashes, recovery flag, occupied port and resource violations |
| Nothing starts after reboot | Confirm sign-in occurred, startup is enabled and Pause is not still active |
| You need operation before sign-in | This user-session mechanism does not provide it; a separate headless-service architecture is required |

## 12. Verification and limits

The recovery fixture exercises the actual main process, preload, renderer,
protected checkpoint and queue with a simulated model. It proves retained partial
output, visible restored/rebuilt/interrupted status, blocked Send, separate effect
and delivery reviews, stale-review rejection, no model request before review, and
one model request after explicit continuation. Its sentinel external effect is
not repeated.

The native supervisor fixture uses real disposable Windows processes. It proves
initial launch, two retries, retry exhaustion, changed-app rejection, reapproval,
Pause, and temporary current-user task registration/inspection/removal. It does
simulate the clean-session-end hold and a later allowance, but does not perform
a whole-machine reboot or power cut. The separate packaged journey performed a
real Windows reboot/sign-in, verified app and model startup, retained interrupted
output without replay, and removed its temporary tasks. Its setup policy was
installed through the test backend; native confirmation automation was inconclusive.
The existing protected-runtime tests also cover process crashes and checkpoint ownership. See the
[0.40.0 qualification report](qualification-0.40.0/REPORT.md) for final results.
