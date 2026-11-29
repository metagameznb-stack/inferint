# Crash recovery, user-session availability and documentation

## Objective

Finish the existing recovery increment: explain retained/rebuilt/interrupted state,
require reconciliation of unknown actions, and connect it to opt-in automatic
availability and separately approved related-server startup. Add a complete current
README, a readable feature/user reference and a section-annotated implementation
walkthrough. This increment began on production 0.38.0. Version 0.40.0 was promoted
on 2026-11-29 after real Windows reboot/sign-in acceptance.

## Accepted architecture

1. Keep the protected runtime checkpoint, capability queue, task record, execution
   journal and connector state authoritative. Add one human-facing report rather
   than another execution ledger.
2. Freeze restored-data counts at reopen/restore, report native cache loading
   separately from telemetry-confirmed reuse, and retain partial output.
3. Check blockers in the host and at protected execution/dispatch boundaries.
   Unknown scope is conservative; missing keys and truncated output cannot unlock.
4. Record specific owner evidence before settling unknown effects. Handle reply
   delivery separately: proven adoption or explicit delivery-only discard. No
   review implicitly repeats an operation or starts a model request.
5. Use a separate model-free native monitor for Windows user-session availability.
   Configure it through prepare/review/native-confirm/apply, with bounded retries,
   current-user Task Scheduler logon registration, heartbeat/process identity and
   application-file pins.
6. Use a separately pinned managed runner profile. Free port and fresh *feasible*
   resource admission are required. Existing listeners stay externally owned.
7. Preserve existing deployment startup and task/snapshot boundaries. No production
   launcher, account key, workload, permission or automatic-startup preference is
   silently changed by building/testing the candidate.

## Why after sign-in

The desktop UI, account-bound keys, media devices and existing execution approvals
belong to an interactive user. Windows system services run in a separate session;
pretending the Electron desktop is an interactive system service would not satisfy
that contract. The implemented mechanism therefore runs unelevated after sign-in.
A true pre-sign-in/headless service is explicitly outside this increment, pending
its own identity, transport and deployment design.

Primary references consulted:

- [Microsoft: interactive services](https://learn.microsoft.com/en-us/windows/win32/services/interactive-services)
- [Microsoft: logon triggers](https://learn.microsoft.com/en-us/windows/win32/taskschd/logontrigger)
- [Microsoft: starting an executable at logon](https://learn.microsoft.com/en-us/windows/win32/taskschd/starting-an-executable-when-a-user-logs-on)
- [Electron application lifecycle](https://www.electronjs.org/docs/latest/api/app)

The model-free monitor uses a profile lock and approved executable/archive/helper
hashes. Startup itself never reads model weights or protected tool request bodies.
The app-level startup gate remains separate from every model/tool execution gate.

## Failure behavior

| Event | Result |
| --- | --- |
| Protected checkpoint newer/conflicting | Verified projection or explicit backed-up conflict restore; no automatic request |
| Unknown tool effect | Affected conversation blocked until current owner reconciliation |
| Unknown scope / missing authority | Conservative block; no guessed fallback or fresh key |
| Reply delivery uncertain | Prove existing durable delivery or review/discard delivery only |
| App absent | Monitor launches unchanged approved app after admission |
| App alive but heartbeat stale | Show waiting/review; do not kill or duplicate |
| Initial app start plus two retries fail | Model-free Needs review until owner action or a new clean session allowance |
| Clean Windows session-end signal | Thirty-second launch hold; preserve Pause and record next-session allowance |
| App/profile/native bytes change | Fresh setup review required |
| Startup task registration fails | New policy stays disabled and error is visible |
| Selected runner port occupied | Preserve existing process; no automatic ownership transfer |
| Resources infeasible or unknown | Held unless the unchanged mapped native recipe passes the separately pinned, conservative cold-start envelope; this remains an estimate |
| Shutdown while resource preflight awaits | Final closed/quitting/ownership/transaction checks prevent a late launch |

Pause is monitor/startup scope. It does not cancel current tools or stop a running
server; independently enabled owned-runner recovery remains its profile setting.
Stopping that runner is the explicit maintenance action when it must stay stopped.

## Documentation and annotations

The new README leads to a complete user guide, feature coverage reference,
recovery/startup guide, documentation map, code walkthrough and developer guide.
Existing versioned manuals remain available with their historical scope explained.
The main process, preload boundary, recovery service, native queue/execution bridge,
lifecycle service/desktop/intent and native supervisor have section annotations.
Critical formerly compact flows are formatted for human reading. A repository-wide
unrelated formatter rewrite is intentionally avoided.

## Verification plan and outcome

Final backend regression: 964 checks. Dedicated real-main/preload/renderer/runtime
fixture proves interrupted projection, restored/rebuilt/interrupted reporting,
effect and delivery gates, stale review rejection, no replay, explicit continuation
and setup/Tray/pause/close/disable behavior. It simulates model output and prevents
test-harness monitor relaunch. Separate real native-probe qualification verifies
bounded restarts, changed-app rejection, reapproval, pause and temporary task
registration/removal, including a simulated clean-session marker transition.

Automatic/manual web-continuation fixtures remain passing. Candidate source/schema
and pinned resources are hash checked and the actual packaged app is smoke tested.
The [qualification report](../qualification-0.40.0/REPORT.md) records final hashes
and what remains unqualified. Actual packaged crashes and real Windows reboot/sign-in
passed. Power cut, physical cross-PC operation, pre-sign-in service, Linux and broad
server/model coverage are not inferred.

## Release handling

The stopped, unpromoted 0.39.0 generated directory was superseded to make disk
space. Its original app archive, native unpacked files, resource configuration and
receipt were preserved locally, along with its existing qualification evidence.
Original resource inputs remain available. Production 0.38.0 and rollback 0.36.0
were retained. Promotion/automatic startup for the production profile is separate.
