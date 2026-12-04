# Conversational specifications and M2 source acceptance

Date: 2026-12-01. Branch: `codex/alpha-0.54.0`. Scope: unshipped 0.54.0 source.
The user requested natural-language spec building and support for an existing
specification, then authorized proceeding to M2. Stop here for M2 review; M3 has
not started. Installed production remains 0.50.0.

## Implemented

- Conversation-first planning: describe an idea, paste an existing spec or upload
  it. Initial drafting starts from that input; detailed fields are optional.
- Natural follow-up replies produce reviewable draft interpretations with literal
  quotations from the submitted reply. Using the draft confirms those decisions;
  only explicit acceptance approves the resulting spec.
- Reviewed milestone/task graphs with stable IDs, backward dependencies,
  requirement coverage and concrete steps. Plan acceptance is independent from
  spec and workspace approval.
- Host-enforced one-task, selected-milestone and whole-plan runs; pause after a
  safe task boundary; immediate stop and existing uncertain-action recovery.
- Durable completed/active tasks and checkpoint identity. Restart starts no work.
  External edits require review and conservatively invalidate earlier evidence.
- Scoped runtime verification, manual result review, visible historical versus
  current checks, and a final current-source evidence gate.

The graph reuses the existing approved coding task, workspace, recipes, verifier
pins and cumulative execution budgets. It does not move approval between folders
or reset budgets for every graph item.

## Checks

| Check | Result |
| --- | --- |
| Full regression | **1,181 passed**, 0 failed/cancelled/skipped; 250,618.1638 ms |
| Focused planning/coordinator/executor/runtime checks | **77 passed**, 0 failed/cancelled/skipped; 49,659.3423 ms |
| Natural spec source-app journey and restart | Passed with a managed existing Markdown spec and no required detailed-form editing |
| Milestone source-app journey | Passed: accepted graph, workspace approval fixture, actual runtime writes and native checks, one-task stop and first-milestone stop |
| App restart and remaining work | Passed: T001/T002 retained, only T003 executed, no completed implementation replay |
| Visual review | Inspected the rendered conversation-first Plan dialog; detailed editor remains collapsed |

Full command:
`node --test --test-concurrency=4 --test-timeout=120000 test/*.test.cjs`.
The focused command includes `project-coordinator`, `project-spec`, `prompt-router`,
`executor` and `runtime-execution` test files. Its 77 checks overlap 76 full-suite
checks and add one scoped-verification fixture, so the totals are not additive.
Final UI/guard refinements were also checked by both actual source-app journeys.

Repeat the app journeys with `node scripts/check-project-planning.cjs` and
`node scripts/check-project-planning.cjs --milestones`. The scripts create marked
disposable profiles and workspace folders under `.cache`.

The source-app model outputs and the workspace approval click are deterministic
fixtures. The command processes, filesystem changes, protected runtime, desktop
actions, persistence and restarts are real. There were four coding-model calls
before restart and two after restart; three graph steps received actual approved
verification receipts. This is workflow qualification, not real-model coding
quality measurement or broad hardware/server qualification.

## Requirement map and limits

| Criteria | Evidence |
| --- | --- |
| P01–P02 | Natural submission, supplied file, quoted interpretation, acceptance, cancellation and structural readiness fixtures; source app/restart |
| P03–P04 | Requirement-covered graph, dependency validation, explicit plan acceptance and all stopping policies; source-app one-task and milestone boundaries |
| P05 | Durable progress, no automatic restart, stop with uncertain action fixture and existing runtime recovery tests; actual app restart resumes only T003 |
| P06 | Spec edits archive/invalidate the graph; external source/identity changes require review, retain implementation history and mark checks stale |
| P14 | Full regression plus planning and milestone app journeys; packaged alpha and independent-PC acceptance remain release gates |

The source scan is bounded by existing coding-workspace limits (including the
128 MiB fingerprint budget). It conservatively invalidates receipts rather than
claiming precise affected-file analysis. Missing command bindings require manual
review; M5's mixed-check orchestration and automatic baseline/regression/smoke
pipeline remain pending. Existing Git worktree review and verifier changes still
use their established approval/recovery paths.

M3 code mapping/impact search, M4 project embeddings, M5 evidence orchestration
and M6 real-model comparisons remain pending. New project records have not yet
been qualified for backup/session/deployment export. Linux and independent-PC
qualification have not been added here. A review note never becomes automatic
test evidence.

## Preservation and evidence

Sanitized receipts and log hashes are appended to [results.json](results.json).
Private profiles, raw logs and screenshots remain ignored. Production state SHA256
remains `9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.
No `dist-0.54.0` candidate, installer update, GitHub push or source-tag move.
