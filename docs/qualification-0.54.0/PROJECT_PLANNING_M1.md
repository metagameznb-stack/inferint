# Project planning M1: source acceptance

Date: 2026-12-01. Branch: `codex/alpha-0.54.0`. Scope: unshipped 0.54.0 source.
The user accepted continuing the expanded alpha coding workflow; this is the
first implementation review boundary. M2 has not started.

## Delivered behavior

Durable, versioned project specs; typed and existing attachment-backed inputs;
tool-free brainstorming; reviewed proposals; confirmed answers and visible
assumptions; structural readiness questions; explicit revision/hash-bound
acceptance; requirement-linked task creation; and host checks against stale or
unbound specs. The Plan dialog uses existing conversation/task controls.
Accepting a spec does not approve a workspace or command.

## Verification

- Full regression: **1,168 passed, 0 failed/cancelled/skipped**, 247,149.8688 ms.
  Command: `node --test --test-concurrency=4 --test-timeout=120000 test/*.test.cjs`.
- Final focused checks after decision-propagation, save-rollback and staged-source refinements:
  **31 passed, 0 failed/cancelled/skipped**. Command:
  `node --test test/project-spec.test.cjs test/prompt-router.test.cjs`.
  The focused run overlaps 28 regression checks and adds three fixtures; these
  totals must not be added as independent coverage.
- Actual Electron source app: new Coding request with a managed Markdown spec,
  source preparation, planning questions, model proposal review, manual answer
  and assumption confirmation, explicit acceptance and task creation all passed.
- Negative checks: invented model answers/approvals were discarded; both direct
  task creation and running a project with an unaccepted spec were blocked;
  creating its task granted no workspace authority; editing the accepted spec
  invalidated execution.
- Actual app restart: original source readable, draft revision/history/discussion
  retained, Plan dialog reopened, coding still blocked for the edited draft.
  Repeat both journeys with `node scripts/check-project-planning.cjs`.
- Captured and inspected the rendered Plan form at the 1440×940 test window;
  readable proportional fields, scrolling requirements and visible draft/readiness.

The source-app journey uses a deterministic **local HTTP model fixture**. It
proves actual IPC, UI, persistence and gates; it does not prove the drafting
quality of a real model or support for every inference server. Expected blocked
handler errors appear in the private test log. Capability-status calls during
test shutdown also report the stopped runtime; the accepted journey itself had
no renderer errors.

Sanitized receipts and log hashes are in [results.json](results.json). Raw logs,
the disposable profiles, attachment originals and screenshots remain in ignored
`.cache` storage and are not published.

## Requirement coverage and remaining work

| Spec criterion | M1 evidence and limit |
| --- | --- |
| P01 | Typed/file originals, proposals, confirmed answers, assumptions and history covered by fixtures and source app |
| P02 | Structural readiness, explicit acceptance and execution binding covered; semantic completeness still requires human review |
| P03 | Stable R IDs, planned verification method and one bound tracked task covered; per-milestone/task graph comes in M2 |
| P12 | Planning gap questions and saved decisions covered; execution blocker/evidence integration remains in M5 |
| P14 | Regression plus planning/restart covered; full Build/pause/review and packaged acceptance remain later gates |

M1 does not deliver the multi-task coordinator, compact code map, impact index,
project vector memory, integrated check orchestration or comparative benchmark.
The new local project records are not yet qualified for backup/deployment export.
Existing unbound legacy coding tasks retain their previous path. Editing during
active project work is refused; replacing a stale task still requires resolving
pending actions and reviewing its Git worktree.

Installed 0.50.0 remains unchanged. Production `desktop-data/state.json` SHA256:
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.
No `dist-0.54.0` candidate was built or installed. The existing
`v0.54.0-alpha.1-source` tag remains on its original commit. No GitHub push.
