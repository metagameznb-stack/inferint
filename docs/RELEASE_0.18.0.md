# Inferint 0.18.0: bounded diagnostic recovery

The coding executor now records actual command failures, classifies common diagnostics and manages bounded repair before escalating to the user. Failed verification output is supplied to the next model turn as clearly marked diagnostic data; previously the model often received only a generic failure reason.

## Behavior

- Syntax/compiler errors, failing tests and missing local project modules receive at most two repair cycles for an unresolved group of failures, subject to the existing cumulative recovery, model-round, action and time budgets.
- Multiple failing checks share one recovery cycle. Changing error text or command names does not restart the unresolved repair allowance. Known diagnostic failures have one recovery owner; the ordinary loop guard still handles unclassified command loops and other repetition.
- A premature coding-help request can be deferred while the recorded failure still has a repair opportunity. Deferrals are bounded too. If the agent ignores the repair guidance, the existing loop guard may escalate sooner.
- Observed permission errors and missing external dependencies request user input immediately. No permissions are granted and no dependencies are installed automatically. Explicit requirement/authority/setup questions can also escalate immediately through the optional report_blocker kind field; this is a model claim about why input is needed, not proof of semantic necessity or a grant of authority.
- Repair instructions and bounded diagnostic excerpts persist with the task across restart and context compression. Attempts and cumulative usage survive user recovery. Imported/restored checkpoints discard local diagnostic authority while retaining cumulative task budgets.
- Only the affected successful command clears its outstanding diagnostic. Passing user-approved verification on unchanged source is still required for completion. Pinned checker files, workspace boundaries and command recipes remain enforced.
- Escalation uses the existing desktop alert and persistent question flow. The reply dialog now includes the last checker diagnostic, and replying resumes the same task as in 0.17.1.

Classification is conservative pattern matching over bounded output, not a semantic proof or a guarantee of successful repair. Unknown failures retain the existing inspection, loop-control and user-handoff paths. Output remains untrusted data and cannot authorize new commands, network access or OS permissions.

## Verification

- 250/250 regression tests passed, zero skipped, including 15 diagnostic-specific tests and the existing native supervision/containment/recovery fixtures.
- Packaged repair scenario: a real pinned checker produced a SyntaxError; a scripted premature help request was deferred; a source edit then passed the checker. Five model-protocol requests, one recovery cycle, no user intervention.
- Packaged exhaustion scenario: three failed verifications produced exactly two repair cycles, then one user-input escalation; no false completion.
- Packaged permission-diagnostic fixture: immediate escalation after one request and zero repair cycles.
- Packaged restart/reply/resume and standard-composer continuation still passed. Account setup review/cancel did not create an account.
- Short Qwen3 8B compatibility corpus: 2/2 independent AppContainer holdouts passed, no tool errors, interventions, unconfirmed workers or cleanup failures. These cases used zero repair cycles; diagnostic behavior is demonstrated separately by the deterministic failing-check fixtures, not claimed from those model cases.
- All 63 packaged source files match implementation SHA-256 781b82dc397395fd7e4a28a10d64ec46e015bba7d24a2ffc30e39478d0cc4b46.

Evidence is under docs/qualification-0.18.0. The native worker binary is unchanged. No new four-hour endurance run or live scoped-account lifecycle test is claimed. Existing isolation/identity limitations and unsigned-distribution status remain as documented in 0.17.0/0.17.1.

The 0.17.1 build is retained. The deployment receipt records the source/launcher backup. Restart through Start-Inferint to load 0.18.0; existing task and conversation data are preserved.