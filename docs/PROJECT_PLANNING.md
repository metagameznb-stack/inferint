# Plan a coding project

Status: implemented in **unshipped 0.54.0 source**, now extended through M5. The installed
0.50.0 product does not include this workflow. See the [acceptance report](qualification-0.54.0/PROJECT_PLANNING_M1.md)
and the [remaining milestone plan](plans/2026-12-01-project-coding-workflow.md).

## Start with an idea or a specification

1. Connect and select your chat model. Start a new conversation.
2. Choose **Coding**, type the requested change and optionally attach a spec.
   Send opens planning before workspace configuration. Alternatively, choose
   **Plan a coding project** in the conversation's task panel.
3. Describe your idea, paste a spec you already have, or choose **Upload an existing
   specification**. A project name is optional. Select **Build my specification**.
   The model starts drafting and asking useful follow-up questions. The original request,
   source references and prepared source evidence are retained separately from
   the editable specification.
4. Reply in ordinary language. Review the proposed spec and continue the
   conversation until the expected behavior and checks are clear. No structured
   form is required. **Optional: edit the detailed specification fields** remains
   available for exact corrections.

Attachments use the existing import workflow and its file, extraction and
resource limits. **Original input and source coverage** shows what was actually
read, including partial extraction. A large PDF is not a promise that every page
fits into a planning request. Reduce the sources when the input/context budget
is exceeded. The saved originals remain in managed conversation storage.

## Brainstorm without starting coding

Enter a question, answer or refinement under **Your reply or changes to the
specification**, then choose **Send reply**. When a proposal is waiting, the button
is **Use this draft and reply**: it records the reviewed draft before continuing.
For a remote
server, that sends the planning inputs to that server just like a chat request.

Planning has no command or editing tools. A proposal appears as text for review;
**Use proposal as a new draft** is a separate action. The model cannot accept the
spec or grant workspace permissions. It can suggest how your reply answers an
existing question or confirms an assumption, with an exact quotation of your
words. **Review how your reply was understood** shows those interpretations.
They become confirmed decisions only when you choose to use that draft.
Unchanged previously confirmed answers are preserved; changed questions need a
fresh answer. Review removals and changed scope before applying a proposal.

Use **Cancel brainstorming**, the conversation's Stop control, or close the
planning dialog to cancel a running proposal. Your submitted note stays saved.
A late answer cannot be applied after cancellation. If the model returns invalid
data, the error is visible and the draft remains editable manually. Reopening the
app does not rerun an incomplete planning request automatically.

## Define done and accept it

Each requirement has a stable ID such as R001 and records:

- **When:** the action or input that triggers the behavior.
- **Expected observable result:** what a person or check can actually observe.
- **How to verify:** the test or demonstration that establishes the result.
- **Verification method:** automated check or manual demonstration. Manual checks
  also name their reviewer.

For example: “When reopening after saving a greeting, the saved greeting appears;
verify with the restart fixture.” A check name is a plan for evidence, not proof
that a test already passed.

Readiness shows at most three current gap questions and the remaining count.
Required fields and criteria, unanswered blocking questions and unaccepted
assumptions prevent acceptance. Literal placeholders such as “TBD” and “works”
do not satisfy the required fields. This is a structural gate; it cannot prove
that every sentence is unambiguous or that every possible requirement was listed.

Answer decisions and discuss assumptions in your own words. Use the reviewed
draft, then choose **Accept this definition of done**. You can also confirm answers
or assumptions in the optional detailed editor. Any later edit creates a new draft and invalidates that acceptance.
Restoring an old revision also creates a new unaccepted revision, preserving the
history rather than reviving an old approval.

## Move from planning into coding

After accepting the spec, choose **Break into milestones**, review the proposed
tasks/dependencies, and **Accept milestone plan**. Then choose **Create task and
review coding setup**. A small project can continue as a single tracked task
without generating a graph. The generated
tracked task includes the accepted requirement IDs, scope, constraints,
assumptions and confirmed decisions. Existing workspace selection, command
approval, Git review and verification controls still follow.

New projects also require a [reviewed M5 checks plan and pre-edit baseline](PROJECT_CHECKS.md)
before building. The check panel links focused, regression and actual workflow
smoke evidence to the accepted requirements.

Acceptance alone grants no execution access. The host checks the current spec
revision, its acceptance and its binding to the task before coding starts and
before serving coding actions. A changed spec, altered task criteria or a
project-linked conversation without a matching local task binding blocks execution. Stop active work
before changing a spec. Review unresolved actions and any managed Git worktree
before replacing its task.

M2 coordinates the reviewed graph through the existing approved coding task.
Choose one task, a selected milestone or the entire accepted plan. Pause waits
for the current task's safe boundary; Stop interrupts immediately and retains
uncertain actions for recovery. See [milestones and safe resume](PROJECT_MILESTONES.md)
for the complete workflow and evidence limits. Integrated evidence orchestration
and the benchmark remain later milestones.

## Reopen and retain your work

The project library and conversation link survive app restart. Open **Project
specification · Plan / Build** to continue editing, inspect the planning
conversation, or view specification history. A new taskless conversation can
select **Use selected project**. Its task binding and workspace authority must
be created/reviewed locally; attaching a project starts no commands.

Existing conversations that already have a legacy tracked task keep their
existing workflow. Start a new conversation to use project planning. This change
does not migrate or reapprove those tasks.

Project records are local JSON under the data folder's `projects` directory.
Original attachments remain under their source conversation. Keep the complete
data folder and source attachments together when retaining this source test
profile. The new project library has **not** yet been integrated or qualified
with GitHub backups, session export or configured-deployment export. Do not rely
on those exports to carry these new records yet.

## Limits and implementation guide

There are at most 64 local projects, 20 requirements/questions/assumptions in
each respective list, 160,000 characters of prepared planning input and 2 MiB per
project record including history. Fields have smaller visible edit limits. The
selected model's context may require a much smaller request. Planning output is
limited to at most 4,096 tokens, a three-minute completion timeout and bounded
transport/parser sizes. An error does not truncate and accept a partial spec.

| Code | Responsibility |
| --- | --- |
| `src/projects/spec.cjs` | Bounded fields, stable IDs, readiness, acceptance hashes and task scope |
| `src/projects/service.cjs` | Atomic durable records, history, cancellation and execution bindings |
| `src/projects/planner.cjs` | Tool-free planning messages and proposal parser |
| `src/projects/desktop.cjs` | Explicit desktop actions and prepared-source handoff |
| `src/projects/plan.cjs` | Requirement coverage, ordered dependencies and accepted plan identity |
| `src/projects/coordinator.cjs` | Run boundaries, progress, restart and source-change review |
| `src/renderer/project-plan.js` / `.css` | Human-labelled planning form, proposal review and history |
| `src/main.cjs` | Resource/context admission, completion cancellation and host coding gates |
| `src/runtime/execution-state.cjs` | Protect the project link with execution-owned conversation state |
| `test/project-spec.test.cjs` | Persistence, revision, cancellation, binding and malformed-input fixtures |
| `src/testing/project-plan.cjs` | Isolated source-app controls, attachment import and restart journey |

[M3 project mapping](PROJECT_CODE_MAP.md) now adds the compact guide, JS/TS and
Python syntax coverage, current excerpts and edit-triggered related-location
decisions within approved workspaces. Project embeddings and comparative coding
benchmarks remain planned. Existing Memory Spaces and embedding settings are unchanged.

Developers can repeat the source-app planning and restart check with
`node scripts/check-project-planning.cjs` after installing repository dependencies.
It creates a new marked profile under `.cache`, uses a deterministic local model
fixture and leaves its logs/receipts for inspection. It does not build an installer.
Add `--milestones` to exercise actual protected coding runs, native checks and
resuming the remaining graph task after restarting the source app.
Add `--code-map` for map controls, source changes and restart with zero model
inference; its separate runtime integration fixture uses scripted model requests.
