# Coding reliability: proposals, commands and evidence

This source change addresses the two concrete failures seen during M6: rejected
planning proposals had no correction loop, and the model could select an HTTP
smoke-server launch as an ordinary command. It does not change the frozen M6
results or establish a general improvement in coding quality. Coding remains an
experimental, reviewed alpha feature.

## Building a specification in ordinary language

Describe the task in Coding mode or attach an existing specification. Brainstorm
with the model until the inputs, expected results and checks define done. Model
proposals remain drafts. **Use proposal** applies a draft; **Accept** is a separate
owner action. Workspace and command approval are separate again.

If a completed model response contains invalid JSON, an unknown existing ID,
invalid requirement links or another schema error, Inferint requests a corrected
proposal. There are at most **three attempts total**, including the original.
Each correction receives the original snapshot and the validation error. A
bounded rejected candidate may also be included as reference data. New spec
entries omit IDs; the host allocates them. Graph IDs still follow the milestone
schema. The prompt enumerates existing IDs and unknown-ID errors show the actual
allowed IDs. Existing validation preserves confirmed answers to unchanged questions
and prevents model-authored assumption approvals. Interpretations must quote
the latest user reply and require draft review before application.

The same repair mechanism covers milestone graphs. It validates requirement
coverage, dependency order and stopping boundaries before saving an unaccepted
plan. It cannot start coding or grant command authority.

Cancellation and revision checks apply before and after every attempt. A late
response cannot replace a newer project state. Transport failures, incomplete
responses and attempted tool calls do not trigger this repair loop. Exhaustion
retains the user's input and original draft and reports the last validation
error. Successful spec proposals record attempt counts and bounded diagnostics;
the review panel identifies repaired proposals. Valid first responses incur no
extra inference call. A corrected schema is not proof the proposed work is right.

## Ordinary commands versus HTTP smoke servers

Approve a short focused test recipe for acceptance criteria, a regression recipe
for broader checks, and a separate server-launch recipe for an HTTP smoke check.
For example: `test-greeting`, `test-suite`, and `serve-smoke`. A smoke check also
defines the loopback port/path, expected successful status and response text.
Its launch recipe must be bounded to at most 60 seconds.

The model's `run_command` choices exclude HTTP smoke launch recipes. Before an
ordinary command runs, the executor rechecks the host-owned recipe reservation.
The reservation survives stale test results. A rejected request launches nothing,
returns a corrective tool result and settles its receipt; it does not create an
uncertain native action requiring reconciliation. Missing command policy stops
execution rather than guessing. Non-project tasks retain their ordinary commands.

The model uses `get_project_checks` to inspect evidence and `finish_task` to
request scoped verification. The existing check driver selects the appropriate
task/milestone checks and owns server launch, response observation and confirmed
termination. Failure diagnostics return to the coding loop; manual checks still
need owner evidence. A claim that tests passed never substitutes for receipts.

New check plans reject a server-launch recipe reused as a focused/regression
command or ordinary acceptance verifier. For an older conflicting configuration,
completion stops before launch and asks for a focused verifier binding. Update
the reviewed workspace/check plan; increasing the server timeout will not solve
that conflict. Owner-approved ordinary command budgets still support complex
commands up to 30 minutes, within the total run budget.

## Research and decisions

Reviewed official sources on 2026-12-02. These are design precedents, not evidence
that a particular model or Inferint configuration achieves their reported results.

| Source | Relevant practice | Decision for Inferint |
| --- | --- | --- |
| [Aider: linting and testing](https://aider.chat/docs/usage/lint-test.html) | Feed real compiler/test failures back into the edit loop; configurable checks can run automatically. | Retain the existing bounded diagnostic-repair loop and approved focused/regression gates. Use exact schema failures as planning feedback too. Avoid automatic dependency installation or an expensive full suite after every file write. |
| [Aider: chat modes](https://aider.chat/docs/usage/modes.html) | Separate architecture discussion from concrete editing. | Retain tool-free planning and explicit spec/graph acceptance. Share validation repair between both proposal types; no additional model is required. |
| [Anthropic: effective harnesses for long-running agents](https://www.anthropic.com/research/effective-harnesses-for-long-running-agents) | Work incrementally, preserve progress, and test the actual workflow before declaring completion. | Retain durable milestones, source-bound receipts and restart checks. Make smoke launch/use/cleanup a host-managed lifecycle rather than leaving the model to run a blocking server command. HTTP evidence still does not prove a complete browser UI journey. |
| [OpenAI: harness engineering](https://openai.com/index/harness-engineering/) | Give agents observable environments and enforce important constraints mechanically. | Advertise appropriate recipe choices and enforce them again at execution. Preserve actual logs and receipts. Keep model assertions separate from completion evidence. |
| [GitHub: getting the best results from Copilot](https://docs.github.com/en/copilot/tutorials/cloud-agent/get-the-best-results) | Clear acceptance criteria, scoped tasks, repository instructions and an environment able to validate changes. | Retain the specification readiness gate, project maps, scoped tasks and AGENTS.md guidance. Repair proposal formatting without inventing missing requirements. |

Broader model-selection tool preflight, richer browser checks, automatic
language-specific lint configuration and independent model review remain separate
work. None is silently enabled here. A second model or unrestricted command
execution is not necessary to repair these two observed harness failures.

## Verification and reading path

`test/proposal-recovery.test.cjs` exercises the actual desktop planning routes
against durable project records: syntax/ID repairs, bounded exhaustion, literal
interpretations, cancellation, concurrent state changes, truncation and graph
validation. `test/executor.test.cjs` covers recipe filtering, host rechecks,
missing policy and conflicting legacy verifier bindings. The real HTTP smoke test
in `test/project-checks.test.cjs` attempts the rejected model launch, then verifies
baseline and completion launches through the actual driver, probes the owned
server and checks termination. `test/project-code-runtime.test.cjs` exercises the
protected runtime/host bridge. These are deterministic regressions, not model
benchmark scores.

Read `src/projects/proposal-recovery.cjs` first, then the call sites in
`src/projects/service.cjs` and `desktop.cjs`. Command reservations live in
`src/projects/checks/service.cjs`; approved-plan conflicts are checked in
`definition.cjs`. `src/tasks/executor.cjs` filters advertised commands and enforces
the policy before native execution. The benchmark harness uses the same host
dispatch and includes all completed proposal-attempt token usage.

Qualification results for this change are recorded in
[the reliability report](qualification-coding-reliability/REPORT.md).
