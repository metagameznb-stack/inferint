# Unified agent ledger

_Documents the master engineering spec roadmap (UA-*) against the verified repo state. Maintained per the spec's mandatory execution protocol. Statuses: pending · implementing · verified-source · verified-live · blocked · accepted. Source tests never equate to installed qualification._

## 0. Baseline record (F01)

- **Repo**: `metagameznb-stack/inferint` · working clone `~/.hermes/cache/scratch/inferint-linux/repo`
- **HEAD at F01 start**: `d82702d` (main, in sync with `origin/main`) · working tree clean
- **Spec baseline**: `8403e5f` — verified ancestor of HEAD; 12 commits landed after it (Issue 2/3/4 work: `d44eb07`…`d82702d`). Spec §8 requires the implementer to reconcile later commits; §4 below does that.
- **Toolchain (pinned)**: Node v24.14.0 (`~/.hermes/tools/node-v24.14.0-linux-x64/bin`), .NET SDK 10.0.404 (`<repo>/.cache/platform-tools/linux-x64/sdk/dotnet`, exported as `INFERINT_DOTNET`). `TMPDIR=/tmp` required for all suite runs (lifecycle-linux ancestry check).
- **Test commands (from package.json + scripts/, not assumed)**:
  - `npm test` → `node --test test/*.test.cjs` (single-process; NOT the qualified path)
  - Qualified gate → `node scripts/build-native.cjs --test-fixtures && node scripts/ci-platform-gate.cjs` (gate = parity checker + `node --test --test-concurrency=4 test/*.test.cjs`)
  - Focused → `node --test test/<file>.test.cjs`
- **Baseline gate run**: completed 2026-12-20 — 1800/1782/0/18 (see §0.1)
- **Existing skips explained**: the 18 baseline skips are platform-conditional guards, not failures: Windows-only native-worker/AppContainer tests skip on Linux (`test/native-worker*.test.cjs`, `{skip:process.platform!=='win32'…}`), Linux-only isolation tests skip elsewhere (`test/executor.test.cjs`), `test/desktop-profile.test.cjs` win32-inverse skips, `test/native-settings-process.test.cjs` skips on non-linux/win32. All are `{skip:…}` conditions in-test, counted by the runner as skips.
- **Known pre-existing failure**: none at baseline (gate result recorded in §0.1). The documented CI flake (`test/project-code-runtime.test.cjs` simulated-tool-server, run `50511706183`) is tracked as UA-F03, not a baseline failure — addressed by UA-F03 (`355ce70`): review settlement is revision-bound, removing the orphaned-review mechanism behind the spurious `relatedReviewRequired` rounds; CI confirmation pending on the new commit.

### 0.1 Baseline gate result (d82702d)

Pinned gate on 2026-12-20, node v24.14.0, `TMPDIR=/tmp`, clean tree at `d82702d`:
**1800 tests · 1782 pass · 0 fail · 0 cancelled · 18 skip** (log: `/tmp/inferint-gate-baseline-d82702d.log`, duration 178.8 s). Matches the recorded baseline for this HEAD; no pre-existing local failures. The 18 skips are the platform-conditional guards listed above.

### 0.2 M0 milestone gate result (`355ce70`, 2026-12-20)

Pinned gate on 2026-12-20, node v24.14.0, `TMPDIR=/tmp`, tree at `355ce70` (F01–F03 closed):
**1808 tests · 1790 pass · 0 fail · 0 cancelled · 18 skip** (log: `/tmp/inferint-gate-f03.log`, duration 156.3 s). Delta vs baseline: +5 (UA-F02 `test/runtime-migration.test.cjs`), +3 (UA-F03 `test/project-code-review-race.test.cjs`); skips unchanged. Red→green verified for F03: with the fix stashed, both barrier/churn regression tests fail; restored, all pass. Windows CI notes: the F02 backup-fault injection was POSIX-only (`chmod 0o555`) — made cross-platform in `8750100` (icacls deny-W on win32); the Windows deny ACE then survived blind unlock and broke temp-dir teardown (EPERM in `t.after`) — made probe-verified with retry and best-effort removal in `3af8b7a`. M0 (F01–F03) complete at source level; installed/live qualification remains alpha-lane (Q01).

## 1. Namespace and ticket reconciliation

The alpha acceptance plan (`docs/plans/2026-12-18-alpha-acceptance.md`, 82 tickets) and the Linux adapter parity plan use G/P/O/B/R/C/U/M/W/Q IDs. This roadmap reuses several letters with different meanings (e.g. new C01–C03 vs alpha C1–C8; new M01–M04 vs adapter M1–M6; new R01 vs alpha R01–R03 live-server receipts). **All tickets in this ledger are namespaced `UA-*`** per spec §F01. Cross-references to alpha tickets are written `alpha:<ID>`.

| UA ticket | Subject | Overlaps | Reconciliation |
|---|---|---|---|
| UA-F01 | Baseline reconciliation | — | This document |
| UA-F02 | Contract & migration inventory | — | New; no alpha equivalent |
| UA-F03 | Coding recovery race | alpha CI-flake investigation (work manifest, open) | Same underlying race (`relatedReviewRequired` stale review under map refresh); alpha treated it as CI flake awaiting reproduction — UA-F03 makes it a deterministic barrier test + revision-bound fix |
| UA-T01…T05 | Durable task identity → long-horizon | tasks/service, runtime/execution-* | Existing TaskService/RunJournal are the seams to extend, not replace |
| UA-L01/L02 | Observability correlation + diagnostics | observability journal (done), cap_ui_help | Journal + instrumentation exist; cross-component task/run/step correlation and archive-before-truncation are the gaps |
| UA-C01 | Discoverable native operations | cap_ui_help (6ec9433), ui-guide.cjs TOOL/search/INDEX, runtime/catalog.cjs FEATURES | **Partial**: discovery + bounded search exist; missing risk class, permission scope, side-effect class, resource requirements as descriptor fields, and dispatch revalidation |
| UA-C02 | Settings transaction | config-native-preview/apply, control-preview/apply, apply-settings, runner-settings-staging | **Partial**: preview-token expiry, dialog authorization, snapshot-revision guards, archive-and-restore on failure exist; missing formal stage machine (known-good receipt, per-target serialization, self-modify checkpoint) |
| UA-C03 | Chat control cards | capability-operation-review dialog, recovery cards | Approval dialogs exist natively; typed durable card payloads + portal parity are the gap |
| UA-A01/A02 | Automation jobs / cron+events | automations/* (unique(job_id,slot), leases, encrypted bodies, timezone schedule) | Job kinds reminder/report/check exist; durable agent-task kind, event registry, cron validation are the gaps |
| UA-S01…S03 | Service registry / recovery / availability | lifecycle/, availability/, managed-runner-process.cjs, headless | Discovery vs owned-service distinction and restart-policy persistence are the gaps |
| UA-M01 | Personal memory revisions | memory/service.cjs (spaces, sources, revision, supersededBy, invalidation) | Doc-source memory exists; **Dec 4 plan Stage 2 personal memory is explicitly "Not implemented"** (plan doc status line) — UA-M01 implements it on the existing store |
| UA-M02 | Episodic/operational learning | skills-from-task IPC exists | Candidate-lesson pipeline at task boundary is the gap |
| UA-M03 | Skill lifecycle | skills/service.cjs, sources.cjs, security.cjs (quarantine, import/export) | Import/quarantine exist; draft→evaluate→promote→rollback revisions are the gap |
| UA-M04 | External skill derivation | skills/sources.cjs inspection | Pinned-commit retrieval + evidence-only candidates are the gap |
| UA-W01/W02 | Declarative workflows | Dec 4 plan Stage 3 (status: not implemented) | New |
| UA-I01/I02 | General image generation + chat artifacts | Issue 3 (5f8cac7, cee097f, 5dc47ae): chat image analysis, Image Studio, thumbnails, follow-up menu; sprite generation-worker/handoff/generators | **Partial**: chat-native image analysis + Image Studio + artifact registry exist; extracting a general generation adapter (non-sprite operations, provider discovery) is the gap |
| UA-B01/B02 | Durable browser / desktop cowork | cowork/browser.cjs, session.cjs, pc.cjs, desktop.cjs | Isolated sessions exist; binding to canonical task steps with observation revisions is the gap |
| UA-P01 | Semantic coding diagnostics | Dec 4 plan Stage 1 (status: not implemented); current mapper is syntax-only | New |
| UA-P02 | Durable project development | projects/coordinator.cjs M1–M6 milestones | Map milestones to canonical task IDs |
| UA-P03 | Chat-native project experience | Issue 2 (d44eb07, 89da05a): PromptRouter auto never blocks, per-project settings {workspaceRoot, language, repository, references} | **Partial**: composer routing + project settings + reference attach exist; diff/check cards and scope-change approval are the gap |
| UA-G01…G03 | Portable env / GitHub sync / adaptive deployment | backup/profile.cjs, github-transport.cjs, snapshots.cjs, deployment/, platform-intelligence.cjs | Transport + snapshots exist; manifest schema, conflict-preview, staged activation are the gaps |
| UA-R01 | Conversational inference optimization | control/, optimization/, resourcePlanner (evaluate/constraints/status), runner-dashboard | **Partial**: measured planning + native apply exist; bounded comparable trials + rollback-on-regression formalization is the gap. NOTE: distinct from alpha:R01–R03 (live-server source receipts) |
| UA-U01/U02 | Unified task/artifact UI / first-run integration | task panel, artifact registry, setup routes (alpha O1–O9) | Partial; integration gaps per ticket |
| UA-Q01 | Release qualification | alpha G1/G2/Q lanes, 498-row inventory, scripts/parity/* | Reconciles the 82-ticket alpha backlog; alpha tickets stay tracked in the alpha plan |

**No duplicate tickets**: every UA row above is new work or an explicitly reconciled extension; alpha ticket closures remain owned by the alpha plan and its inventory. Already-implemented requirements are recorded as evidence-linked no-ops inside the relevant UA rows (C01/C02/P03/I01 partials above), not rewritten.

## 2. Seam matrix (F01 deliverable)

Columns: capability · entry point · caller · authoritative store · host broker · permission check · resource gate · renderer/portal consumer · existing tests · missing behavior.

| Capability | Entry point | Caller | Authoritative store | Host broker | Permission check | Resource gate | Consumer | Tests | Missing |
|---|---|---|---|---|---|---|---|---|---|
| Chat request | IPC `send` → `submitPrompt` (main.cjs:1150) → `runtimeChat` (main.cjs:1048) | renderer app.js `action('send')` via preload allowlist | runtime worker store (ExecutionRepository, execution-state.cjs) | `executionBridge.run` → controls.client → RuntimeExecutionService (execution-service.cjs) | busy/ownership guards (`controllers`, `executionBridge.owns`), recovery gate `ensureRecovery` | capacity ≤2 active (`RuntimeExecutionService.start`), model-idle leases | renderer chat view; portal via same broker | chat/recovery/executor suites | canonical task identity (1 task/chat today), typed wait reasons |
| Capability tool call | host `capabilityCall` (main.cjs:405/1024 region) | runtime worker capabilities.call | capabilities registry (src/capabilities/) | controls.client | contract rows + preload allowlist (deep-equal guarded), effect classification | delivery receipts, digest check `deliveryMarker` | capability panels | capability suites | operation descriptors with risk/scope metadata (UA-C01) |
| Project action | IPC `project-code` → `projectCode.act` (main.cjs:2285) | renderer Projects/ Coding panels | projects store + taskWorkspaces | projectCode → projects/code/service.cjs | `exact(p,['chatId','action','args'])`, actor `'local-user'` vs `'model'` | task executor budget (maxMinutes) | project panels, task record | project-*/coding suites | revision-bound related-review settle (UA-F03), canonical task mapping (UA-P02) |
| Automation fire | `AutomationRecords.claim` (automations/runtime.cjs:182) | schedule tick / manual `automations-run` | automation_jobs/fires/outputs (UNIQUE(job_id,slot), sealed bodies) | automations host (host.cjs) → dedicated chat + `send` | definition validate (D.validate), lease hash `D.hash(lease)===f.lease`, state machine claimed→running | `automations.yield(id)` before interactive chat; capacity cap on active fires | automations inbox renderer | automation suites | durable agent-task kind, event registry (UA-A01/A02) |
| Settings apply | IPC `apply-settings`/`config-native-apply`/`control-apply` (token) | renderer settings/controls panels | runner-settings-staging + native plans maps | nativeApply / runnerControl / runnerSettings.transactions | preview-token expiry, `dialog.showMessageBox` human authorization, expectedSnapshotId | runner restart checkpoint | settings/controls views | control/native-settings suites | formal transaction stages, known-good receipt, self-modify resume (UA-C02) |
| Recovery | IPC `execution-recover` / `recovery-*` (main.cjs:3119/3370+) | renderer recovery UI | RunJournal (run-journal.cjs, pending authoritative) + capabilityControls recoveryStatus | executionBridge.restore(chatId, expectedFingerprint) | fingerprint guard, `expectedUpdated` revision, 20–4000 char verified note, dialog | none (recovery is free) | recovery cards | recovery suites | effect-class taxonomy, needs_review routing (UA-T03) |
| Memory search | chat tool `cap_memory_search` (memory/service.cjs:148) | executor grounding slot | memory_spaces/memory_sources (sealed, revision, supersededBy) | runtime.authorize({feature:'memory'}) | space revision + chatId selection validate; excluded chats never contribute | semantic search deferral under pressure | memory panel | memory suites | personal-preference entries, snapshot-at-admission (UA-M01) |
| Skill import | IPC `skills-import-*` | renderer capability registry | skills registry (security quarantine) | capabilities service | quarantine + validation | none | capability panels | skills suites | revision lifecycle draft→evaluate→promote→rollback (UA-M03) |
| Observability | journal.within (observability/journal.cjs) | all instrumented categories (~35) | hash-chained SQLite journal | components.cjs instrument/invoke | redaction policy (no prompts/tokens/paths) | bounded retention | logs UI | observability suites | task/run/step correlation IDs, archive-before-1000-truncation (UA-L01) |

## 3. Request traces (F01 deliverable)

### 3.1 Composer → model → back (real path, current code)
1. Renderer `app.js` submit → `action('send', {id, text, mode, attachmentIds, imageMode, sourceTools})` → preload allowlist entry `send` (preload.cjs:383) → contract row in `src/contracts/actions.cjs`.
2. main.cjs `handle('send', p => submitPrompt(p))` (main.cjs:4922).
3. `submitPrompt` (main.cjs:1150): `automations.yield(id)` (interactive preemption) → `ensureRecovery(id)` (recovery gate) → startup-intent routing (`lifecycle/intent.cjs`) → attachment revision guards (`expectedRefs` vs draft digest) → PromptRouter routing (auto never blocks coding; Issue 2).
4. `runtimeChat` (main.cjs:1048): busy guards (`controllers.has(id) || executionBridge.owns(id)`), audit `chat.runtime-requested`, then `executionBridge.run(id, {chatRequest})`.
5. ExecutionBridge (runtime/execution-bridge.cjs) dispatches into the protected runtime worker; `RuntimeExecutionService.start` (execution-service.cjs): validates execution-input asset scope (owner `execution-input`, audience `local-owner`, json, ≤MAX, ≤1024 index, sha256), `executions.acquire({...bundle, expectedRevision})` (optimistic revision), durable ownership record **before** acknowledgement (`entry.done` setImmediate chain), capacity cap 2.
6. `runObserved`: wrapped in `journal.within(...category:'runtime-execution')`; chat mode → `runChat`; task mode → TaskExecutor/ChatExecutor with capabilities facade: `call` → host `capabilityCall` (with `delivery` marker + digest verification), `resolve`/`measure` → host; tool results verified against delivery receipts (`deliveryMarker`).
7. Model round-trip: worker → host broker → SessionService/ContextService → approved connection → streaming deltas → `executionListeners` → bridge.event → notify/onDelta → renderer. Completion: `outcome.result.completion` → `sessionService.completed` + `recoveryService.completed`; audit `chat.runtime-completed` with runtimePid. Failure: audit `chat.failed`, `inputController.pause`, error push. Finally-block: controller cleanup, attachment consume, autosave, queued-input drain.

### 3.2 Project action
Renderer → IPC `project-code` → `exact(p, ['chatId','action','args'])` → `projectCode.act(chatId, action, args, 'local-user')` (main.cjs:2285; model-initiated calls use actor `'model'` at main.cjs:366). service.cjs keeps `relatedReviews` (capped 100, line 1017); tools.cjs exposes the follow-up-decision tool ("not test evidence or permission to expand scope"). Cancel path: `project-code-cancel` → `projectCode.cancel(chatId)`; global `stop` → `projectCoordinator.stopNow`.

### 3.3 Automation fire
`AutomationRecords.claim({id, revision})` (runtime.cjs:182): transaction checks no other claimed/running fire for the job, enforces active-fire cap, inserts `automation_fires` row with `slot = revision+':'+(scheduled?'scheduled:':'manual:')+due` under `UNIQUE(job_id,slot)` — schedule advances **before** work starts. Lease = random UUID sealed as `"automation-fire:"+fireId`; `begin` verifies `D.hash(lease)===f.lease` and state ∈ claimed|running before marking running and attaching chat_id. Host (host.cjs) validates definition via `D.validate`, gives reports a dedicated conversation with an exact native-read/skill subset. Outputs land in `automation_outputs` (fire_id UNIQUE) with read custody. Interactive chat preempts via `automations.yield(id)` at `submitPrompt`/`runtimeChat` entry.

### 3.4 Settings apply
`config-evaluate` requires `expectedSnapshotId` (stale-snapshot guard) → `config-native-preview` (token into `nativeApply.plans`) → `config-native-apply(token)`: plan lookup (expiry = token gone), `dialog.showMessageBox` human authorization listing exact changed fields + warnings, then `nativeApply.apply(token)`; finally-block reconciles model bindings, `runnerControl.refresh()`, `environment.reconnect()`. Parallel paths: `apply-settings` → `runnerSettings.transactions.apply(token)` (dialog: "original configuration will be archived and restored if verification fails"), `control-apply` → `runnerControl.apply(token)`. All three are preview→authorize→apply with revision/expiry guards; the formal stage machine (UA-C02) layers known-good receipts and per-target serialization on top.

### 3.5 Recovery
Startup/IPC `recovery-status` → `capabilityControls.client.call('recoveryStatus')` + `recoveryService.status(chatId, scoped)`. `execution-recover` (main.cjs:3119): requires `capabilityControls.snapshot.available`, `executionBridge.owns(chatId)`, fingerprint guard (`currentFingerprint` vs restore expectation), dialog warning ("Pending tool outcomes stay unresolved. No model request, command or remote action is retried.") → `executionBridge.restore(chatId, expected)`. `recovery-reconcile-journal`: `runJournal.read(runId)`, pending-id match, outcome ∈ completed|not_executed, 20–4000 char verified note, dialog → settle. RunJournal itself (run-journal.cjs): `pending()` refuses a second unresolved operation; `recover()` marks running runs interrupted at restart with "no replay was attempted" — the existing fail-closed semantics UA-T03 builds on.

## 4. Ticket ledger

| UA ticket | Deps | Status | Next action |
|---|---|---|---|
| UA-F01 | — | verified-source | Done — ledger committed `3fbf3c4`; gate 1800/1782/0/18 at `d82702d` |
| UA-F02 | UA-F01 | verified-source | Done — inventory `docs/plans/2026-12-20-contract-migration-inventory.md`, ADR `docs/adr/2026-12-20-runtime-store-sole-writer.md`, tests `test/runtime-migration.test.cjs` (5/5) |
| UA-F03 | UA-F01 | verified-source | Done — commit `355ce70`: reviews settle by exact source revision (path+sha256) in `pendingReviews` (`src/projects/code/service.cjs`), not the generation-bound report id; barrier-controlled regression + stress suite `test/project-code-review-race.test.cjs` (3/3, red without the fix); gate 1808/1790/0/18; stale-manifest record guard unchanged |
| UA-T01 | UA-F02 | verified-source | Done — canonical task projection on the existing runtime store, no second store. Stage 1a (`1409d23`): `task_records` (unique origin keys, optimistic revisions, sealed bodies, orphan survival) 7/7. Stage 1b (`1f49d60`): worker RPC task methods, `src/tasks/projection.cjs` bridge (idempotent replays, deferral when runtime unavailable), startup migration of existing chat tasks, admission with rollback-before-ack 7/7. Stage 1c (`a361ebc`): project-task creation-time admission + full local-commit rollback 4/4. Gate 1826/1808/0/18 exit 0 at `a361ebc`. Acceptance: restart survival/ID preservation/migration/stale-revision rejection all test-pinned |
| UA-T02 | UA-T01 | verified-source | Stage 2a: `src/tasks/lifecycle.cjs` explicit state machine (existing vocabulary + additive `paused`/`verifying`; closed 6-reason typed wait vocabulary; authorized-wake-only exit from waiting/paused; terminal final), enforced in `transitionTask`; seam map `docs/plans/2026-12-20-t02-lifecycle-seam-map.md`; `test/task-lifecycle.test.cjs` 6/6 (T01 suite still 7/7). Stage 2b (`024c0dd`): `task_checkpoints` + commitCheckpoint CAS at exact revision (completed steps, artifact hashes, pending-op refs, context refs, budget, next step), worker RPC, kill/restart durability matrix across all 10 states 4/4. Stage 2c: `recover()` reconciles the projection (active/recovering -> interrupted, planned stays runnable, typed waits survive for T03, terminal untouched) 4/4. Gate 1840/1822/0/18 exit 0 at stage 2c. CI confirmed: run 50656911377 (e4ffa19) completed success on linux and windows |
| UA-T03 | UA-T02 | verified-source | Done — Stage 3a+3b: RunJournal truncation archives evicted events (digest-verified JSONL batches, corrupt isolation, bounded retention, never-prune-under-pending), events carry diagnostic correlationId, failed-run cross-restart traceability; `test/run-journal-archive.test.cjs` 7/7. Stage 3c: disk-full append injection — ENOSPC at the atomic fsync and at the archive append leaves the journal intact, surfaces the error, and keeps unresolved operations unresolved through restart reconciliation; `test/run-journal-diskfull.test.cjs` 3/3. Gate 1864/1846/0/18 exit 0 at stage 3c. ID propagation through broker/worker payloads pinned by UA-L01's cross-process correlation test. CI confirmed: run 50657630288 (728b617) and run 50660266457 (13f19a9) success linux+windows |
| UA-T04 | UA-T02 | implementing | Stage 4a: `src/runtime/leases.cjs` durable admission leases (admission_leases table, partial unique held index, canonical KIND_ORDER fixed-order all-or-nothing acquisition with prefix rollback, owner epoch + heartbeat, death-confirmed reclaim with conservative null default, releaseOwner for cancellation), wired into RuntimeStore + worker RPC; `test/admission-leases.test.cjs` 5/5. Stage 4b: execution-service admission holds a model_endpoint lease per execution (owner=chat id, epoch-bound), heartbeat timer keeps live leases reclaim-proof, every exit path (complete/failure/cancel/shutdown) releases the owner's leases; `test/execution-lease.test.cjs` 3/3 (hold-on-start, cancel-releases, shutdown-releases + dead-epoch reclaim). Gate 1855/1837/0/18 exit 0. Remaining: release-on-typed-wait wiring through TaskService blocked transitions, priority/aging/starvation at the service level; 4c specialist handoff protocol |
| UA-T05 | UA-T03,T04 | implementing | Stage 5a: `src/tasks/segment-runner.cjs` — budgeted segments ({steps,tokens,rounds,minutes}, carry via checkpoint budgetRemaining), every boundary commits a T02 checkpoint at exact revision (CAS, stale revision rejected), durable-progress comparison across the boundary (completedSteps/artifactHashes/nextStep); a segment spending budget without advancing the snapshot is a `stalled` verdict for host block/escalate instead of looping; `test/segment-runner.test.cjs` 6/6; adjacent T01/T02 suites 28/28; gate 1861/1843/0/18 exit 0. Remaining: wire runner into TaskExecutor loop (segment boundaries at safe points), host-side stalled→typed-wait escalation |
| UA-L01 | UA-T01 | verified-source | Done — correlation chain wired end-to-end and each link test-pinned: desktop span (`src/main.cjs` diagnostics.within around IPC) → client trace attach+validate (`src/runtime/client.cjs:44,99`) → worker trace validation (`src/runtime/worker.cjs:71` safeId) → worker span opened with propagated trace (`worker.cjs:115` diagnostics.within) → adapter/model events (`src/core.cjs:86` wraps complete in observedComplete; `src/observability/model.cjs` emits model.request.* under active span) → journal archive (UA-T03 3a). Tests: `test/component-logging.test.cjs` (real cross-process RPC keeps desktop correlationId across the process boundary), `test/observability.test.cjs` (model.request.started/completed share correlationId), `test/run-journal-archive.test.cjs` (correlation captured inside spans). This also pins UA-T03 3c ID propagation through broker/worker payloads |
| UA-L02 | UA-L01 | verified-source | Done — bounded read-only diagnostic query contract pinned by `test/diagnostic-queries.test.cjs` 5/5: page size hard-bounded 1..200, cursors validated and paginate strictly forward, kind filters validated (empty = explicit no-filter), evidence queries bounded/deduped and fail closed on damage (health surfaces the gap), and a read-only invariant (20 rounds of events/latest/summary/health queries never change count or health). Existing surface: `diagnostics-events`/`diagnostics-status`/`diagnostics-renderer` IPC (main.cjs:4267-4311, preload allowlist) delegating to the journal's bounded read API; adjacent observability/component-logging suites green |
| UA-C01 | UA-F02 | implementing | Stage 1 landed: `src/capabilities/operation-descriptors.cjs` — validated frozen descriptors (risk class low/medium/high/critical, permission scope, side-effect class read/write/external/internal/capture, resource requirements network/capture/model) over the 9 dispatched coding tools + capability families (use_skill/read_reference/cap_connector) + privacy capture families (vision_camera/vision_screen/speech_microphone, feature-referenced, never redefining catalog ids); pure `revalidate(descriptor, {policy, context})` denies disabled features, denyCapture, localOnly/network-denied resources, provider allow-list misses, unknown operations. `test/operation-descriptors.test.cjs` 6/6 incl. anti-drift coverage of every CODING_TOOLS name; gate 1875/1857/0/18 exit 0. Seam notes `docs/plans/2026-12-20-c01-operation-descriptor-seam-notes.md`. Remaining: Stage 2 dispatch wiring — revalidate before `beforeTool` (executor.cjs:113) with environment policy threaded into the executor; typed refusal on deny |
| UA-C02 | UA-C01 | pending | Settings transaction stages on existing preview/apply |
| UA-C03 | UA-C02,T02 | pending | Typed durable control cards, desktop+portal |
| UA-A01 | UA-T05,C01 | pending | Durable agent-task automation kind |
| UA-A02 | UA-A01 | pending | Cron validation + event registry |
| UA-S01 | UA-C02,L01 | pending | Owned-service registry on lifecycle/supervisor |
| UA-S02 | UA-S01,T03 | pending | Layered readiness probes + bounded recovery |
| UA-S03 | UA-S02 | pending | Platform availability qualification (attended) |
| UA-M01 | UA-F02 | pending | Personal memory on existing memory store (Dec 4 Stage 2) |
| UA-M02 | UA-M01,T05,L01 | pending | Task-boundary learning candidates |
| UA-M03 | UA-M02 | pending | Skill revision lifecycle |
| UA-M04 | UA-M03 | pending | Pinned-source skill derivation |
| UA-W01 | UA-T03,M03,C01 | pending | Declarative linear workflows |
| UA-W02 | UA-W01,A01 | pending | Bounded DAG + scheduled fires |
| UA-I01 | UA-T04,C01 | pending | General generation adapter (extract from sprite) |
| UA-I02 | UA-I01,T03 | pending | Chat image edit + artifact lineage |
| UA-B01 | UA-T03,C01 | pending | Durable browser actions on task steps |
| UA-B02 | UA-B01 | pending | Desktop cowork scopes |
| UA-P01 | UA-F03 | pending | Semantic diagnostics (Dec 4 Stage 1) |
| UA-P02 | UA-P01,T05 | pending | Project milestones → canonical tasks |
| UA-P03 | UA-P02,C03 | pending | Chat-native project experience (extends Issue 2) |
| UA-G01 | UA-F02,M03,W01,A01 | pending | Portable manifest schema |
| UA-G02 | UA-G01,T03 | pending | GitHub sync conflicts/restore preview |
| UA-G03 | UA-G02,S03 | pending | Hardware-adaptive deployment |
| UA-R01 | UA-C02,T04 | pending | Measured optimization trials + rollback |
| UA-U01 | UA-C03,T05,L02 | pending | Unified task/artifact UI |
| UA-U02 | UA-U01,I02,B02,P03,R01 | pending | First-run + multimodal integration |
| UA-Q01 | UA-A02,S03,M04,W02,G03,U02 | pending | Release qualification + alpha reconciliation |

## 5. Decisions log

- **D1 (F01)**: Work on `main` (established repo pattern: direct push, CI on main); spec authorizes development in the approved repository, no dedicated branch requested.
- **D2 (F01)**: UA-* namespace for all roadmap tickets; alpha plan keeps ownership of its 82 tickets and the 498-row inventory.
- **D3 (F01)**: Extend, never replace: ExecutionRepository/TaskService (T01), RunJournal pending semantics (T03), existing preview/apply dialogs (C02), memory spaces/sources (M01), sprite handoff (I01/I02) are the authoritative seams per spec §3 invariants.
- **D4 (F03)**: Related-change review settlement is bound to the exact source revision (path + current sha256), not the generation-bound report id. Generation churn (any edit advancing the map) no longer orphans a still-valid review — this removes the spurious `relatedReviewRequired` extra model rounds behind the documented CI flake. A review can never settle a newer or stale-manifest revision: the record-time stale guard (`report.generation !== s.generation` → "Related-change report is stale") is unchanged, and `pendingReviews` looks up by the file's *current* sha, so an older review cannot clear a newer dirty state. Publication stays serialized behind the single session job (compare-and-settle on revision, no arbitrary sleeps); regression coverage is the barrier-controlled `test/project-code-review-race.test.cjs` (deterministic parser gate) plus a bounded stress cycle.

## 6. Blockers

- None at F01. (Windows attended sessions and TheComputer native runs remain alpha-lane blockers, not UA blockers; UA tickets are source/CI-verifiable except S03/U02/Q01 attended portions.)