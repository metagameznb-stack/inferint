# UA-A01 seam notes — durable agent-task automation

Date: 2026-12-20. Baseline HEAD `6709b0f` (main; UA-T06 verified-source).
Gate baseline 1904/1886/0/18 exit 0.

## Mandate (spec §4 A01)

Extend existing job kinds to durable agent tasks; preserve unique(job_id,slot),
encrypted body and lease semantics. A fire atomically claims the schedule AND
associates a canonical task ID before work starts; retries resolve the same
origin key. Existing reminder/report/check jobs stay compatible. Revocation
stops future fires and prevents new effects in active tasks. Acceptance:
recurring task executes across restart; one fire per slot; revocation stops
new work. Tests: duplicate tick, crash after claim before admission, crash
after admission, disabled job, changed definition during run.

## Existing seams (verified)

| Seam | File:line | Role |
|---|---|---|
| Job kinds + validation | `src/automations/definition.cjs` `validate` L21-88 (kinds reminder/report/check; sourceChatId rule; tools/checkIds rules; limits bounds; prompt ≤8000) | Add kind `task` here |
| Run binding | `definition.cjs` `runConfig` L206 | Unchanged (limits shape identical) |
| Fire custody | `src/automations/runtime.cjs` `claim` L182 (transaction: job guard, active-fire guard, prune, slot=revision:type:due, INSERT fire, advance schedule), `valid` L263 (lease + enabled + revision), `started` L272, `finish` L284 (lease + settle + output inbox), `recover` L339 (claimed/running -> interrupted + needs_review + no-replay output) | claim is where the atomic task association goes |
| Canonical tasks | `src/runtime/execution-state.cjs` `admitTask` L573 (unique origin_key, sealed body), `acquireRun` L734 (T06: CAS + wake + live-owner conflict + run_acquired), `commitTransition` L636 (non-transactional core), `transitionTask` L696 | admitTask/acquireRun open their OWN transactions — claim() must call non-transactional cores to stay atomic (nested BEGIN is illegal) |
| Task shape | `src/tasks/service.cjs` `validateTask` (objective ≤4000, criteria 1-50, plan 1-50, limits = DEFAULTS keys) + exported `DEFAULTS` | Task record built from the definition |
| Host coordinator | `src/automations/service.cjs` tick/claim/execute/finish; `yield` interactive preemption; busy deferral (`kind==='reminder'` runs during busy, others wait) | Kind-agnostic except reminder; task waits like report — unchanged |
| Host execute | `src/automations/host.cjs` `inspect` (report branch requires primary model + bounded read tools), `execute` (check branch / report branch: dedicated chat + send with automation config) | `task` reuses the report binding+execute path; no new permissions |
| Restart settlement | runtime `recover()` + T06 `reconcileOwnership`/`reconcileClaims` | Crash windows covered: fire claimed w/o work -> interrupted+needs_review; claimed task w/o session -> interrupted |

## Design (stage 1 — smallest honest vertical slice)

1. **definition.cjs**: kind `task` added to the allowlist (error message
   updated; nothing pins it). Task rules: sourceChatId required (existing rule),
   tools/checkIds empty (existing rules), prompt ≤4000 (validateTask objective
   bound) — new kind-specific check. Limits shape unchanged (minutes 1-15 etc.);
   "replace short fixed budgets only for newly authorized kinds" is deferred to
   the T05 segment wiring — stage 1 keeps bounded budgets, interactive
   preemption already handled by `Automations.yield`/busy deferral.
2. **execution-state.cjs**: extract non-transactional cores —
   `admitTaskCore` (check+INSERT+event) and `acquireRunCore` (checks+wake+
   commitTransition+run_acquired). Public `admitTask`/`acquireRun` keep their
   exact contracts, now wrapping the cores in the existing transaction.
   Add `taskByOrigin(originKey)` bounded lookup for finish/recover settlement.
3. **runtime.cjs claim()**: inside the SAME transaction as the fire INSERT,
   for kind `task`: build the harbor.task/1 record from the definition
   (objective=prompt; criteria=[host-verifiable: scheduled result recorded in
   the Automations inbox]; plan=[execute prompt in dedicated conversation];
   limits={maxRounds from definition, rest TaskService DEFAULTS}; usage/
   progress zeroed), `admitTaskCore` with originKey `automation:<fireId>`
   (unique per fire — retries of the same slot resolve the same origin key;
   a retried claim while the fire is active returns null via the existing
   active-fire guard), then `acquireRunCore` (actor `automation:<jobId>:<slot>`,
   T06 ownership claim persisted before work). Claim result gains `taskId`.
   Keyless stores: admitTaskCore's requireKey throws -> whole claim rolls back
   (fail-closed, no partial fire).
4. **runtime.cjs finish()**: inside the settle transaction, for kind `task`
   fires: settle the canonical task via `taskByOrigin` + `commitTransition`
   (CAS): completed -> complete (criterion verified with fire-id evidence
   note); failed/interrupted/cancelled -> interrupted; needs_input -> blocked
   with typed wait_reason `user_approval`. Terminal tasks skipped (idempotent).
   Restart settlement of claimed-but-unsettled tasks is T06 reconcileClaims'
   job — not duplicated here.
5. **host.cjs inspect()**: `task` takes the report branch (same binding
   value shape + review); execute() needs NO change (task falls through to
   the report path; work runs as a dedicated-conversation send with the
   automation config, exactly as reports do today).
6. **No renderer change in stage 1**: the kind selector keeps offering the
   three existing kinds; task jobs are created through the existing
   preview/commit API. UI surface rides with the C03/U-series tickets.
   Natural-language drafting (INSTRUCTIONS) keeps offering reminder/report/
   check only — task creation stays an explicit reviewed action.

## Constraints

- No schema change: fire->task association lives in task_records.origin_key
  (unique) — the canonical store, not a second authority.
- Existing kinds byte-identical behavior: claim() task branch is kind-gated;
  finish() settlement is kind-gated; recover() untouched.
- No new permissions: task binding uses the same inspected model/tool/recall
  scope as reports; host check() revalidation unchanged.
- Revocation: pause/remove -> valid() throws (job state/revision) -> host
  check() aborts the run before new effects; due()/claim() stop future fires.
  Pinned by tests.
- Crash windows: claim is atomic with association; host crash after claim
  before execute -> restart recover() marks the fire interrupted +
  needs_review with a no-replay output; the claimed task settles via
  reconcileClaims. Neither replays work.

## Evidence plan

- Focused `test/automation-task.test.cjs`: atomic claim+admission (origin
  key, active status, run_acquired actor), one-fire-per-slot + duplicate tick
  null, finish settlement matrix (complete+verified / interrupted / blocked
  user_approval), restart after claim (interrupted + needs_review + no replay,
  task settled), revocation (pause stops due/claim/valid; definition change
  invalidates), recurring across restart (next_due advances, next fire gets a
  fresh task).
- Adjacent: automations, automations-host, canonical-task, ownership-acquisition,
  ownership-restart suites.
- Full pinned gate before commit; CI watcher after push; ledger in same commit.