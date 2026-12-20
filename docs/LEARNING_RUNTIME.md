# Learning in the application runtime

Status: integrated source implementation. The installed application has not been
rebuilt or newly qualified. Fixture model output tests the integration, not the
quality or usefulness of a real model's lessons.

## Enable and review

Open **Skills & recall → Learning & remembered lessons** on the owner desktop.
Both settings initially default to off:

- **Use approved lessons in local conversations** adds relevant accepted personal
  and project lessons to subsequent local chat and coding turns.
- **Propose lessons after completed turns** uses the primary model while idle to
  propose preferences, facts and procedures. It never accepts them automatically.

Choose **Save learning choices**. Extraction consent binds to the selected primary
model route. Changing that route requires saving the choice again. Interactive
inference cancels extraction and waits for it to stop. Disabling extraction also
cancels an active extraction; late results cannot save proposals.

**Exclude this conversation from learning and recall** prevents it from supplying
sources or receiving remembered lessons. It also invalidates lessons derived from
that source when they are checked for use in other conversations. Learning review
routes are local-owner desktop actions. Browser, remote, scheduled-report and
observation-only turns receive no personal learning context.

Choose personal or project scope. Use **Remember or correct a lesson** to select
an actual user message or verified task, enter its type/key/text and save a
proposal. Review the text and provenance before accepting it. Proposing a new
version with the same kind/key/scope corrects the accepted lesson; accepting the
correction supersedes the old lesson atomically. Stale reviews are rejected.
History is available beside each non-forgotten lesson. Restoring a forgotten
family requires an explicit revival choice.

**Forget lesson and derived selections** tombstones the entire lesson family,
removes its historical lesson payloads and disables invalid derived skill
selections. Earlier conversation text and independently edited registry history
are retained. Old derived skill versions cannot be activated, used or exported
while their lesson/source is invalid.

## One skills pipeline

Extracted procedures are copied into the existing inactive skills registry using
the same template, editor, review and activation controls as URL and manual drafts.
Repeated handoffs of a lesson revision deduplicate. A correction appends a new
draft version; it does not silently switch an active skill. A lesson's acceptance
or correction changes its revision, so open its current skill draft and review
that version before activation. Skills grant no execution permission.

The separate per-conversation verified-work workflow preference remains available.
It drafts a workflow directly from verified coding work; the new learning setting
also supports reusable preferences/facts and the reviewed memory lifecycle.

## Storage, sources and recovery

The desktop-owned host is `src/learning/runtime.cjs`. It composes the independent
domain services and resolves source references against the current profile.
Only complete local-owner user messages and completed tasks with recorded command
verification evidence qualify. Assistant prose and host continuation messages are
excluded. Attached document content is excluded; only the user's accompanying
text can supply a statement. Source edits, project moves, exclusions and removal
invalidate snapshots. If compaction removes a source message, its lessons cease
to qualify until supported by a new user statement.

Verified task receipts are retained as bounded encrypted source records so a new
task can replace the current task without invalidating earlier verified evidence.
Their originating conversation and project must still qualify. This does not
upgrade the strength of the existing task-verification evidence.

Schema version 1 lives in `<profile>/learning/learning.sqlite`. Initialization is
transactional; unsupported newer schemas are refused. Lesson records, history,
task source receipts, extraction claims and outcomes use the existing OS-protected
SecretStorage. Context-bound record envelopes reject swapped ciphertext. No
plaintext fallback or replacement key is created when protection is unavailable.
Private lessons are excluded from portable setup/deployment snapshots. Moving the
learning database requires its original OS protection and qualifying profile.

Extraction claims persist before a model call. Interrupted claims become visible
as interrupted after restart and are never replayed automatically. A manual
extraction action can retry them. Model calls have no tools, finite time/context
budgets, source and candidate scanning, and checks for cancellation, route,
permissions, opt-in and source changes before committing an atomic batch.

At most 500 lesson entries, 500 retained verified sources and 500 extraction claims
are admitted. Each lesson has at most 12,000 characters. A turn selects at most
8,000 serialized lesson characters, and normal context measurement still applies.
Full stores stop with a reviewable error; entries are not silently evicted.

Accepted guidance is reference data. Each turn records the exact selected lesson
revisions in a RAM-only snapshot. Model admission and tool boundaries validate it;
coding workers also check over authenticated IPC before local effects. A changed
source stops the pending action without replaying it. Existing command recipes,
permissions, verification criteria and task budgets remain authoritative.

Later-use outcomes record only actual host-verified completed tasks bound to the
lesson revisions selected for that run. Ordinary assistant answers do not count
as successful verification. Observations are inspectable beside a lesson and do
not automatically rewrite, promote or rank it.

## Validation

`learning-runtime.test.cjs` exercises persistence, review, correction, forgetting,
fresh-task reuse, source exclusions, scope isolation, late output, cancellation,
interrupted extraction claims, skill invalidation and the shared review UI.
Executor and authenticated runtime tests verify revocation before a local write.
The existing modular learning, skill drafting, memory, recall and action-contract
tests cover compatibility. Native Electron review uses the same modules and UI
with fixture model output and the operating system's protected storage.
