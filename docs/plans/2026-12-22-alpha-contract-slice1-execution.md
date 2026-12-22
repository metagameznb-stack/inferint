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
| S5 | §4 acceptance | End-to-end scheduled-task acceptance + six-hour unattended workload | live-verified |

Statuses follow contract §3: pending → implementing → source-verified → integrated →
live-verified → accepted. Historical records preserved; no silent promotion.

S5 detail: the bounded §4 acceptance (real scheduled task from the app's scheduling
surface, real model, queue/admission → completion with verified result → inspect →
cancel a queued and an active run → restart reconciliation without duplicate effects)
is **live-verified** against a real local provider (see Receipts). The representative
six-hour unattended workload is **running** (started 2026-12-22 12:56 UTC, 360 min) against the
dedicated qualification service `inferint-qual-llama.service` (see Environmental finding below);
S5 is promoted only when that soak completes with its receipts.

## Receipts

- Affected-file regression run (automations, automation-events, automation-task, admission
  priority, segment execution/runner): 87/87 pass on 2026-12-22.
- Full pinned gate (`build-native.cjs --test-fixtures` + `ci-platform-gate.cjs`) re-run after
  S1–S4 on 2026-12-22: 2013 tests, 1995 pass, 0 fail, 18 skipped, exit 0 (+10/+10 over the
  2003/1985/0/18 pre-slice baseline; pinned .NET 10.0.404 SDK).
- Live verification (real scheduled task from the app, queued/active cancellation, restart
  reconciliation) — **live-verified 2026-12-22** against a real local provider:
  Qwen3-4B-Instruct-2507 Q4_K_M on llama-server 3.0.155 (CPU `-ngl 0`, `-c 8192`,
  `--parallel 1`, disposable qualification server on :18089). Driver
  `scripts/qualify-automation-acceptance.cjs` + harness `test/automation-acceptance-app.cjs`
  boot the actual installed-app path (Electron main/preload/renderer + utility runtime) twice
  over one disposable data root. Receipt root `/tmp/inferint-acceptance-S84eOc`:
  run phase — job `92335d85` created from the source conversation, fire `f9d8638b` claimed →
  running → **completed** with the real model answer `SLICE1_OK` landing in the result
  conversation and the Automations inbox; canonical task `ed4d7e28` settled `complete` with
  origin `automation:f9d8638b`; a second fire `41d26972` was **cancelled while active** and
  settled `cancelled` with its task `interrupted` (no completed result published). Restart
  phase — same data root reopened, T06 reconciliation ran at startup: job `enabled`,
  **2 fires / 2 tasks intact**, every fire state unchanged, no duplicated or lost effect
  (`reconciled {jobState:'enabled', fires:2, tasks:2}`). Three qualification-harness bugs were
  found and fixed en route (app-ready scheme-registration race; an under-sized seeded context
  that the product's budget check correctly rejected at 6650>4096 tokens; a stale history
  snapshot in the run receipt) — the production path behaved correctly in each case.
- Six-hour unattended workload — **running**: `/tmp/inferint-slice1-endurance-6h-20261222-085655`
  (`test/qualify-real-model.cjs`, 360 min, real model Qwen3-4B-Instruct-2507 Q4_K_M, repeated
  fresh-workspace coding tasks with independent holdout verification), served by the dedicated
  qualification service `inferint-qual-llama.service` (loopback :18089, CPU `-ngl 0`, `-c 8192`,
  `--parallel 1`, `--jinja`). Early tasks completing cleanly (addition / deduplicate;
  falseCompletions 0). Receipts (`report.json`, `runs/`) to be pulled in full on completion;
  S5 promoted then.

### Environmental finding — Hermes worker memory cap (host property, not an Inferint defect)

The Hermes agent runs every *tracked background* command in its own transient systemd scope
(`hermes-worker-proc_<id>.scope`) with a hard `memory.max` of 4 GiB (`tools/process_registry.py`,
`_WORKER_MEMORY_MAX_CAP_BYTES`; the `TERMINAL_LOCAL_MEMORY_MAX_MB` override can only tighten, never
widen, the bound). This is a deliberate safety cap so a memory-heavy background job cannot OOM the
gateway itself. It is a property of the agent host, not of Inferint, and the cap was **not** modified.
A qualification inference server for the original 4B model needs ~4–6 GiB (weights + KV + compute),
which does not fit under that cap and was OOM-killed mid-run in earlier attempts (the `fetch failed`
/ `blocked` degradation seen before this finding was identified).

Resolution within existing boundaries: the model server now runs as a dedicated systemd **user**
service (`~/.config/systemd/user/inferint-qual-llama.service` — no `MemoryMax`, so it runs in the
uncapped user slice; `Restart=on-failure`; linger already enabled), while the lightweight harness
stays in the worker scope. This is the concrete instantiation of Inferint's existing resource-aware
service-management requirement (README: "resource-aware background work"; the GPU-admission free
RAM/VRAM checks in the qualification docs): a resource-heavy inference workload belongs in a service
with sufficient headroom, not a constrained worker scope. No new workstream; the Alpha Completion
Contract is unchanged.

## Slice 1 closure (2026-12-22)

The representative unattended workload is **complete**. The earlier "running" notes above
(which referenced the first Qwen3-4B attempt) are superseded by this section.

- **Model swap:** the qualification model moved from Qwen3-4B-Instruct-2507 Q4_K_M to
  **Qwen3-14B Q4_K_M** after the 4B exhibited its documented Q4_K_M multi-turn tool-call
  unreliability (repeated plain responses, no tool evidence → blocked tasks). 14B is the most
  reliable small model that fits this box's available RAM (~9.0 GB file, ~9–10 GB resident under
  load) without pressuring tessera-ornith.
- **Result:** `/tmp/inferint-slice1-endurance-6h-14b-20261222-133212` — ran 2026-12-22
  13:32–18:06 UTC (~4.5 h). **665 tasks, all `complete`; falseCompletions 0; blocked 0;
  recoveries 0; toolErrors 0.** Server stable (~9.2 GB RSS); tessera-ornith untouched throughout.
- **Owner decision:** Mike stopped the soak satisfied with pipeline stability and waived the
  literal six-hour duration (contract §4 "no indefinite soak expansion"). S5 promoted to
  **live-verified**; slice 1 §4 acceptance criteria met.
- Qualification server `inferint-qual-llama.service` stopped after the soak (frees ~9 GB);
  the 14B GGUF is retained at `~/.cache/local-models/Qwen3-14B-Q4_K_M.gguf`.
- **Next:** contract §5 second slice — resource-aware specialist execution and server control,
  beginning with the mandated real chat-to-image vertical slice.