# M5 evidence in the spec: source acceptance

Date: 2026-12-02. Branch: `codex/alpha-0.54.0`. Parent:
`5ec3e9cebbf3eff63c4bdf08e0fd5a56a4baeb95`.
Scope: T17–T20 / P11–P12 of the
[accepted project-coding plan](../plans/2026-12-01-project-coding-workflow.md).
See [setup, operation and limits](../PROJECT_CHECKS.md).
Unshipped source 0.54.0; installed production remains 0.50.0.
Stop after M5 for review. M6 is not started by this increment.

## Contract coverage

| Task | Implemented behavior and evidence |
| --- | --- |
| T17: orchestration | Reviewed existing command recipes; automatic approved pre-edit baseline; explicit pre-existing-failure acknowledgment; frozen starting evidence after coding begins; focused checks for each task and regression/smoke at milestone boundaries; cancellation and bounded execution |
| T18: requirement receipts | Separate authoritative ledger with source/spec/plan/configuration/platform identities, recipe pins, process/exit/output/artifact references; current passed/failed/not-run/blocked/stale/waived states; current evidence required for automatic and manual completion paths |
| T19: blockers | Actual task/requirement/attention/recovery evidence; labelled model recommendation or host advice; answers retain earlier confirmed decisions and use normal task gates without executing; explicit scope amendment creates a draft requiring reacceptance |
| T20: shared review UI | Requirement progress, baseline review, current checks, native logs, manual demonstrations/waivers, uncertain-action reconciliation and blocker answers in the desktop/shared full-browser project dialog |

Manual observations require the approved declared reviewer and current source.
Owner attestations are not independent reviewer authentication. Waivers remain
visibly waived; they are not counted as tested passes. Models have read-only
check-status tools and cannot approve plans, attest, waive or reconcile.

## Verification results

| Check | Result |
| --- | --- |
| Full source regression | 1,272 passed; zero failed/cancelled/skipped; 266,070.78 ms |
| Final focused suite | 86 passed; zero failed/cancelled/skipped; 22,702.30 ms |
| Final project-memory/provider/renderer suite | 23 passed; zero failed/cancelled/skipped; 23,898.61 ms; verifies record freshness and existing provider behavior after M5 integration |
| Full browser source/restart | Passed; actual approved native commands, pre-existing failing baseline review, protected coding, focused/regression results, owned-process HTTP smoke, rendered requirement evidence, file upload/download and 390-pixel composer layout |
| Multi-milestone source/restart | Passed; three tasks over two milestones, one-task/milestone stopping boundaries, approved M5 baseline, real native focused/regression/HTTP smoke, two tasks before restart and only the remaining task afterward; later spec edit invalidates execution |
| Restart currentness | Browser reload retains all current passing results and identical recorded run IDs, no pending operation, no new check/model execution |
| Interrupted-effect fixtures | Durable pre-effect claims, interrupted restart, no replay/pass, explicit inspected reconciliation; crash windows on either side of journal/ledger saves; idempotent retry |
| Static/source integrity | JavaScript syntax and Git whitespace checks; production profile and immutable source tag retained |

The full suite preceded final baseline-freezing, claim/reconciliation,
platform/currentness, artifact and decision-history refinements. The final focused
suite and source journeys cover those changes; the last platform-plan guard and
artifact lookup checks were included in the final focused suite. Test counts
overlap and must not be added into a claimed independent total.

The focused suite covers new/legacy policy, invalid smoke relabelling, missing
baseline bypass, existing failures, stale source/spec/verifier/approval/platform,
source changes during checks or manual confirmation, explicit waiver phases,
bounded real HTTP ownership/termination, occupied ports, actual blocker
answer/resume, draft amendments, renderer text safety and native artifact binding.
The protected runtime integration uses eight scripted model requests with actual
file reads/edits, impact review, a blocker/answer/explicit resume and native checks.

## What was real and what was scripted

Source commands:

```text
node --test --test-concurrency=4 --test-timeout=120000 test/*.test.cjs
node --test --test-concurrency=4 test/project-checks.test.cjs test/project-checks-renderer.test.cjs test/project-code-runtime.test.cjs test/project-coordinator.test.cjs test/project-spec.test.cjs test/diagnostic-recovery.test.cjs test/task-attention.test.cjs test/execution-state.test.cjs test/execution-recovery.test.cjs test/remote-full.test.cjs
node scripts/check-remote-full.cjs
node scripts/check-project-planning.cjs --milestones
node --test --test-concurrency=4 test/project-memory.test.cjs test/project-memory-provider.test.cjs test/project-memory-renderer.test.cjs
```

The source browser uses deterministic model replies and a Tailscale fixture.
Approval choices are scripted owner actions, not independent user acceptance.
The Electron renderer, authenticated HTTP/SSE/file transfer, native execution,
listener-PID inspection, actual HTTP request, termination and persistence are real.
The milestone journey now configures M5 rather than exempting its new project.
Its HTTP app is a small fixture; it does not qualify a real application's complete
behavior or a live Internet portal. The rendered M5 panel was visually inspected.

Private local artifacts are under `.cache/remote-full-c0eda783-f0da-41c1-b8a0-b46a9a0d8962`
and `.cache/project-milestones-7a02835f-59e5-41ff-9762-86b805b2348d`.
These disposable profiles, workspace files, native logs, screenshots and private
conversation identifiers are excluded from Git. Sanitized results and SHA-256
bindings are appended as `projectChecksM5` in [results.json](results.json);
earlier milestone evidence remains intact.

## Limits and remaining gates

M5 is bounded evidence orchestration, not proof that a selected check fully
specifies the user's intent. Direct-process HTTP smoke supports literal loopback
only, not arbitrary GUI interaction or child-owned wrapper ports. Network-denied
or unsupported process environments use named manual demonstrations. An expected
supervised HTTP timeout remains visible as its real exit code; ordinary timeout
or uncertain termination cannot pass.

Ledger limits and review steps are in the user guide. Current evidence is
conservative across edits/platform changes. The durable project library's
backup/export/redeployment is not yet qualified. A model-quality benchmark,
held-out tasks, real-model comparisons, new installer qualification, independent
PC tests and actual Internet/media-provider coverage remain separate gates.
No models were downloaded or run for M5's deterministic coding fixtures.

Installed `desktop-data/state.json` retained SHA-256
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.
Tag `v0.54.0-alpha.1-source` still resolves to
`a1cc7175af577602a45a16a206b4087947d96c8a`.
No installer, production update, startup change, public tunnel or GitHub push was
performed. The next reviewable milestone is M6, not implied by these results.
