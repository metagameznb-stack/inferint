# Alpha completion contract — slice 1 execution record

Date: 2026-12-22. Contract: Inferint Alpha Completion and Integration Contract v1.0
(2026-12-22), audit baseline `1e445bee` (= HEAD at contract receipt; origin/main in sync).
This record is the contract's mandated start statement for slice 1 and its running receipt log.
It is not a roadmap: every work item maps to an existing ledger ticket and seam.

## Start statement (contract §10)

- **User outcome**: durable unattended execution — a scheduled durable task created from the
  app's scheduling surface runs through real admission (queue/capacity/leases), completes with
  verified artifact evidence, is inspectable/cancellable (queued and active), survives restart
  without duplicate effects, and carries a representative multi-hour unattended acceptance run.
- **Existing authorities (extend, never replace)**: RuntimeStore/ExecutionRepository (T01/T02),
  TaskService + executor (T02), AdmissionQueue in RuntimeExecutionService (T04 4c-2), admission
  leases + typed waits (T04 4a/4b/4c-1), SegmentRunner + segment wrapper (T05 5a/5b),
  RunJournal (T03), ownership acquisition + restart reconciliation (T06), automation records
  (A01/A02), artifact registry, control cards (C03).
- **Missing connections identified against current HEAD** (revalidated, not assumed):
  1. Admission fairness: `admission-queue.cjs` caps the aging bonus at +10 while priority spans
     0..100 — a priority-0 waiter can never overcome a sustained stream of high-priority
     arrivals (contract §4 names this defect explicitly; the 4c-2 "starvation bounded" test only
     covers arrivals below the cap).
  2. Segmented execution: `snapshotOf()` hardcodes `artifactHashes: []` (no verified artifact
     evidence reaches checkpoints); the wrapper never consumes real token/round/step usage;
     the minutes window resets per segment instead of carrying; every stall escalates as a
     `resource` wait regardless of cause.
  3. Task automations: runtime layer complete (A01 stage 1, A02 complete) but the renderer
     scheduling form offers no `task` kind, and queued-admission state is not surfaced in the
     chat surface (seam notes `2026-12-21-t04-4c2-stage1-5-renderer-queued-path-seam-notes.md`).
  4. Restart/race semantics: transient queue loss on restart needs an explicit status; stale
     admission and cancel races need pinned tests.
- **Bounded acceptance checks (contract §4)**: create a real scheduled task from the app's
  scheduling surface; observe queue/admission; complete work with verified artifact; inspect
  result and logs; cancel a queued and an active run; restart and reconcile without duplicate
  effects; representative six-hour unattended workload with real model, mixed tasks and
  checkpoint/recovery evidence.

## Reconciliation note (contract §1)

HEAD at receipt was the audit baseline with an uncommitted Linux-parity workstream in the tree
(Vulkan Qwen embeddings runtime, desktop helper manifest v3, Linux runner identity). It was
verified (full pinned gate 2003/1985/0/18 + Electron qwen-memory app qualification passed=true)
and committed as `5f09982` + `ec68acb` before any contract edit — the baseline was not a rollback
target and the work was preserved, not discarded.

## Stage log

| Stage | Tickets | Content | Status |
|---|---|---|---|
| S1 | T04 4c-2 (fairness fix) | Aging bonus can traverse the full priority range (`MAX_AGING_BONUS = MAX_PRIORITY`, declaration order fixed); bounded starvation window; sustained-arrival test | source-verified |
| S2 | T05 5c | Real consumption (rounds/actions/tokens from existing task/message counters, minutes window carries across segments), verified command-evidence artifact hashes in snapshots (user notes and file churn claim nothing), honest stall taxonomy (`user_approval` wait + `no_progress`/`budget_exhausted` reason), budget deadline enforced even when no usage function is wired | source-verified |
| S3 | A01 stage 2 + T04 4c-2 renderer | `task` kind in the scheduling surface (source-conversation requirement, 4000-char objective bound); automation job cards expose objective, time zone, allowed tools and budget; chat surfaces a queued-run status section driven by `executionOwnership.queued` (bridge pushes state on queue entry; Stop cancels the queued run through the existing admission-cancel path) | source-verified |
| S4 | T04/T05/T06 races | Restart: transient wait positions are honestly lost (no resurrection), durable task records remain the recovery authority; stale admission dropped and surfaced via `execution-admission-stale`, never silent; cancel-arriving-after-drain settles through the active-run path; pinned tests for all | source-verified |
| S5 | §4 acceptance | End-to-end scheduled-task acceptance + six-hour unattended workload | pending |

Statuses follow contract §3: pending → implementing → source-verified → integrated →
live-verified → accepted. Historical records preserved; no silent promotion.

## Receipts

- Affected-file regression run (automations, automation-events, automation-task, admission
  priority, segment execution/runner): 87/87 pass on 2026-12-22.
- Full pinned gate (`build-native.cjs --test-fixtures` + `ci-platform-gate.cjs`) re-run after
  S1–S4 on 2026-12-22: 2013 tests, 1995 pass, 0 fail, 18 skipped, exit 0 (+10/+10 over the
  2003/1985/0/18 pre-slice baseline; pinned .NET 10.0.404 SDK).
- Live verification (real scheduled task from the app, queued/active cancellation, restart
  reconciliation, six-hour unattended workload) remains open — S5.