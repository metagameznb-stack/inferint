# Code walkthrough

Read this with [the developer guide](DEVELOPER_GUIDE.md). The numbered comments in
the main process, recovery gate, protected queue/bridge and lifecycle modules map
to the flows below. They explain responsibilities and ordering; comments do not
grant permissions or replace the executable validation.

## 1. Read the application in this order

1. [`package.json`](../package.json): application entry, dependencies, build version.
2. [`src/main.cjs`](../src/main.cjs): composition root and trusted desktop host.
3. [`src/preload.cjs`](../src/preload.cjs): narrow browser-to-host API.
4. [`src/renderer/index.html`](../src/renderer/index.html) and
   [`app.js`](../src/renderer/app.js): views, selection, render and event handling.
5. The feature service and its runtime/OS adapter, identified below.
6. Its tests and qualification report, including the stated unverified cases.

`main.cjs` is formatted and section-annotated. Sections cover deployment bootstrap,
recovery gating, protected runtime initialization, safe renderer projection,
validated IPC, prompt routing, owned runners, startup composition, recovery review,
optional supervision, single-instance ownership and orderly shutdown.

## 2. The trust boundaries

The renderer is a web page with Node disabled. It presents data and sends an
allowed action name/payload through `window.inferint.call`. It cannot use Node to
read files, spawn a server or acquire execution authority. The preload allowlist
reduces exposed surface; it does not mean a payload is authorized.

The main process validates the sender, checks operation/optimization locks and
records diagnostics. Feature services validate payloads, scope, current state and
approval. Protected execution/capability operations also pass through the native
runtime's authenticated RPC, queue, ownership and policy checks. Thus hiding a
button is not the enforcement boundary.

Web pages, documents, model output and retrieved notes are untrusted evidence.
Text that says “ignore the policy” cannot configure startup, grant a command recipe,
settle a pending tool outcome or reclassify a verification result.

## 3. Follow one typed request

```mermaid
sequenceDiagram
    participant User
    participant Composer
    participant Host
    participant Runtime
    participant Model
    User->>Composer: Text and selected sources
    Composer->>Host: send(id, text, mode, attachment IDs)
    Host->>Host: Refresh recovery, validate selection and route
    alt Explicit Inferint startup setup
        Host-->>Composer: Open review form; no inference
    else Chat or approved coding workflow
        Host->>Runtime: Acquire current execution revision
        Runtime->>Runtime: Reject unresolved effects / stale authority
        Runtime->>Model: Bounded authorized request
        Model-->>Runtime: Stream / proposed tool calls
        Runtime->>Runtime: Persist and authorize each tool boundary
        Runtime-->>Composer: Saved output and completion state
    end
```

The composer in `renderer/app.js` retains a draft before submission. The host's
`submitPrompt` checks recovery before processing selected sources. The explicit
startup intent matcher in `lifecycle/intent.cjs` returns a setup route, not an OS
command. Other requests use the prompt router and existing chat/coding services.
Attachments are bound by IDs, hashes and the current selection. Coding needs a
task, workspace, approved fixed recipes and verification criteria.

The protected execution state uses an epoch and revision. An old host projection
cannot overwrite a newer turn merely because it still has the conversation ID.
Stream and result persistence is separate from the final UI rendering. A model's
tool request is a proposal until the host/runtime allows that actual operation.

## 4. Follow a crash and recovery

1. Queue dispatch and task journals preserve pending work before an external effect.
2. A crash can lose the settled result while the effect has already happened.
3. Runtime recovery marks interrupted ownership and unknown outcomes explicitly.
4. `ExecutionBridge.recover` projects only compatible protected checkpoints.
   Conflicts stay owned/blocked; explicit restore preserves a protected backup.
5. `RecoveryService` captures reopened counts and merges blockers from all ledgers.
6. The renderer shows a report. Host request paths and native queue/execution
   acquisition independently reject continued work while blocking records remain.
7. An owner reviews actual external evidence and records a current, verified outcome.
8. A later explicit request can continue. Recovery itself never starts that request.

Important files:

| File | Read these responsibilities |
| --- | --- |
| [`execution/recovery-service.cjs`](../src/execution/recovery-service.cjs) | Numbered sections: bounded presentation metadata, fixed restored counts, telemetry labels, pending-run index, authoritative blocker union, continuation gate, report |
| [`runtime/queue.cjs`](../src/runtime/queue.cjs) | Durable deduplication, dispatch claim, restart uncertainty, result/outbox separation, delivery proof, scoped recovery status and delivery-only discard |
| [`runtime/execution-state.cjs`](../src/runtime/execution-state.cjs) | Protected acquire/write/recover and revision checks |
| [`runtime/execution-bridge.cjs`](../src/runtime/execution-bridge.cjs) | Verified host projection, conflict recovery, protected backup and execution ownership |
| [`runtime/worker.cjs`](../src/runtime/worker.cjs) | Authenticated method dispatch, including recovery status/discard RPC |
| [`execution/run-journal.cjs`](../src/execution/run-journal.cjs) | Pending/settled execution evidence |
| [`tasks/attention.cjs`](../src/tasks/attention.cjs) | Task input/recovery review tied to current task/attention identity |
| [`capabilities/registry.cjs`](../src/capabilities/registry.cjs) | Connector pending-call scope and native uncertainty review |
| [`renderer/recovery-panel.js`](../src/renderer/recovery-panel.js) | Report and outcome-review controls, never execution authority |

`recovery-report.json` is optional metadata. Corruption must not erase evidence,
authorize replay or prevent authoritative blockers being reported. Native queue
scope is derived from authenticated stored input; a malformed scope fails closed.
An outbox reply is distinct from the job that created it: discarding one does not
mark the external job not executed.

## 5. Follow automatic startup

The monitor is a separate native executable, not a model prompt and not a system
service. Windows Task Scheduler starts it with an unelevated interactive token
after the user signs in. The same monitor can also be launched from the running
app when supervision is enabled without sign-in startup.

| Layer | File and flow |
| --- | --- |
| Setup UI | [`renderer/lifecycle-panel.js`](../src/renderer/lifecycle-panel.js): select, preview, invalidate edits, apply and status |
| Host adapter | [`lifecycle/desktop.cjs`](../src/lifecycle/desktop.cjs): native confirmation, notification-area controls, heartbeat and independent related-server checks |
| Cold resource admission | [`lifecycle/startup-admission.cjs`](../src/lifecycle/startup-admission.cjs): shared solver first, narrowly mapped native envelope when calibration is absent, fresh memory/thermal checks and explicit estimated confidence |
| Policy | [`lifecycle/service.cjs`](../src/lifecycle/service.cjs): numbered storage/grant/status/review/task/heartbeat/runner sections |
| Native monitor | [`native/LifecycleSupervisor.cs`](../src/native/LifecycleSupervisor.cs): numbered JSON, process identity, hash/admission, lock and bounded-recovery sections |
| Build | [`scripts/build-supervisor.cjs`](../scripts/build-supervisor.cjs): compile the checked-in C# source using Windows .NET Framework |

Prepare creates only an expiring in-memory plan. Apply rechecks app/profile hashes,
performs the owned task change and enables the policy only after success. The
monitor verifies its configuration identity and file pins before app launch.
An exclusive file handle prevents duplicate monitors. Process creation time and
path prevent mistaking a recycled PID for the harness. The monitor does not kill
live processes or dispatch tools.

The related runner uses a separate grant. `startRelatedRunner` checks a free port,
fresh resource feasibility, the port again and the still-current grant. Existing
listeners are left externally owned. Updating a deployment or source entry changes
the app pin; startup review must be repeated rather than silently weakening it.

## 6. Follow a managed configuration change

The adapter registry supplies runner identity and setting declarations. A setting
definition identifies scope and evidence; it is not a universal setter. The
control service resolves the selected base/model and current authorization.
Resource planning evaluates the complete proposed configuration. The transaction
archives the original state, stops only an owned process, installs the proposed
configuration, starts it, verifies readiness/identity/readback, then commits or
restores. Interrupted transactions stay reviewable.

The optimization coordinator builds on those same boundaries. It is not allowed
to bypass ownership/resource/restart checks. Usage observations and model-assisted
suggestions are evidence inputs; only qualified, bound measurements can justify
validated staging or a known-good result.

## 7. Follow an optional modality

The composer binds selected originals/references in `chat/`. Speech, vision and
Co-work reuse their existing service defaults. Resident capability, explicit
source choice, permission, compute admission and model availability are checked
before inference. Native workers and sandboxed decoders isolate specific process
and decoding responsibilities; they do not make every external model trustworthy.
Completed interpretation and provenance can join the same conversation. Live
device handles and arbitrary mid-codec state are not serialized as conversation KV.

## 8. Folder-by-folder map

Every source folder belongs to one of these layers:

| Folder | Responsibility |
| --- | --- |
| `src/` | Desktop composition, base persistence/API helpers, platform discovery, runner/settings registries and prompt framing |
| `renderer/` | HTML/CSS, composer, panels and safe presentation/event handling |
| `runtime/` | Protected state, authenticated RPC, native capability queue, execution ownership, memory/web runtime hosts |
| `execution/` | Command policies/receipts, worker accounts, journals, checkpoints and recovery report |
| `lifecycle/` | Current-user startup/restart policy, desktop controls and explicit local setup routing |
| `native/` | Checked-in C# worker/media/desktop/supervisor implementations and native resource helpers |
| `tasks/` | Task contract, budgets, routing, autonomous executor, workspace approval and human attention |
| `repositories/` | Repository selection, task worktrees, review/accept/undo and GitHub integration boundaries |
| `chat/`, `chat/pdf/` | Original/reference integrity, text/image/Office/audio/PDF processing and bounded PDF sandbox |
| `context/` | Token/context accounting, compaction policy, bounded history and context controls |
| `sessions/` | Immutable/automatic conversation states, optional native slots and portable bundles |
| `runner-adapters/` | Per-server identity, facts, setting/staging declarations and optional lifecycle facets |
| `control/` | Scoped native/owned-runner management, plans, limits and authorization |
| `optimization/` | Hardware/model facts, feasibility, calibration, trials, watchdogs, suggestions and corroboration |
| `observability/` | Durable event journal, correlation, component logging, allocation parsing and diagnostics |
| `capabilities/` | Tool manifests/schema, installation/activation, brokered dispatch, MCP and network policy |
| `memory/` | Canonical sources, selected spaces, chunking, keyword/vector search, embedding profiles and generations |
| `web/`, `web/browser-helper/` | Public research, extraction, handoff/watch grants, pairing and continuation |
| `speech/` | Recognition/synthesis routing, models, transport, capture, playback and worker lifecycle |
| `vision/` | Image normalization, OCR/description routes, model profiles and compute policy |
| `cowork/` | Browser/window/camera observation, reviewed actions, video/audio timelines and motion evidence |
| `deployment/`, `deployment/adapters/` | Capture/closure, package verification, destination plan/install/rollback and backend providers |
| `testing/` | Acceptance/qualification helpers used to evaluate real application outcomes |
| `schemas/` | Versioned external data contracts |
| `scripts/` | Preparation/build/qualification/benchmark entry points; inspect each before use |
| `test/` | Backend tests, explicit app/native fixtures and controlled external-service simulations |
| `resources/` | Small checked-in manifests/notices; large model/runtime payloads stay outside Git |

## 9. Test the behavior, not just a label

The full regression suite checks contracts and integration boundaries. The recovery
app fixture runs the actual main/preload/renderer and protected runtime while
simulating only model output and, in its UI supervision portion, monitor relaunch.
The separate native fixture launches real disposable processes and a temporary
Task Scheduler entry. These two fixtures intentionally cover different layers.

The native probe cannot load a model, browse or run commands. Its start counter
proves launch/retry behavior. The recovery sentinel proves an external effect was
not repeated. A screenshot proves a displayed state, not a successful remote tool
operation. Tests and reports must keep those distinctions explicit.
