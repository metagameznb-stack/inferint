# Automations

H4 is included in installed **0.54.4** as of 2026-12-04. See the
[packaged verification and local deployment](qualification-0.54.4/DEPLOYMENT.md).
Automations run reminders, read-only reports and already approved project checks.
Results appear in a shared desktop/browser inbox. Nothing is scheduled merely
because a model suggests a task or a user asks how scheduling works.

## Create a schedule

1. Open **Automations** in the chat header. This works on desktop and in the full,
   password-protected portal.
2. Describe the task and schedule, then select **Draft schedule from description**.
   For example, “Remind me in 10 minutes to call Alex” works without a model.
   Common today/tomorrow reminders also use local parsing. Other requests use
   the current primary model to produce a draft with no tools.
3. Review or edit the name, task type, task text, source conversation, time zone,
   schedule and limits. If the model needs clarification, answer by improving the
   description or complete the fields manually. A failed draft creates no job.
4. Select **Preview schedule**. Check the next dates in local time and UTC and
   expand the source/tool/recipe details. Changing form inputs invalidates the
   old preview.
5. Choose **Approve this schedule**, then confirm the native/browser review.
   Only that final approval creates or enables a persistent job.

Review tokens expire after five minutes. Changes to the model, source selections,
tools or check permissions invalidate a stale approval. Revoking a browser before
the final save prevents creation. An already approved schedule keeps running when
the browser closes; it does not keep that browser's login or device permissions.

The resident model is not equally reliable at every scheduling phrase. Drafting
reuses the existing bounded proposal-repair mechanism: at most three syntax/schema
attempts under one time budget. It never retries a failed network/transport request
as if it were a valid proposal. A human must verify the proposed dates and task.

## Choose the right task type

| Type | What happens | What it needs |
| --- | --- | --- |
| Reminder | Publish the approved text in the inbox | No model, tools or project required |
| Read-only report | Ask the approved primary model in a dedicated result conversation | A source conversation, selected native read tools and model limits |
| Approved project checks | Run selected, existing automated check recipes and summarize their actual outcomes | Current accepted project, workspace/execution approval and approved check plan |

Reports can use selected native conversation recall, Memory Spaces, web read tools
and approved instruction skills. They cannot access arbitrary file-writing tools,
devices, generic HTTP/MCP connectors, shell commands or schedule-management tools.
Selecting a source chat authorizes recall of that chat and its explicitly selected
earlier-chat scope, within the existing twenty-chat budget. Selected Memory Space
IDs and workflow versions are pinned; content within approved sources can evolve.
Actual retrieval still uses the existing memory/recall permissions and provenance.

Reports use the primary model selected on desktop at approval. A later model,
endpoint/credential identity, selected scope, tool contract or relevant permission
change requires another review. Model output and retrieved text cannot grant new
permissions. They also cannot create further schedules or promote skills.

Project checks use existing host-managed command/HTTP-smoke recipes. The model
does not select an executable, edit code, invent a check result or supply a new
command. The preview shows the recipes and workspace. These recipes execute the
current workspace code under its existing policy; review that recurring access.
Spec/check-plan/platform/workspace identity and verifier-pin changes invalidate
the binding. Manual attestations are excluded and never automatically marked done.
Results keep the existing native check ledger and process/effect receipts.

## Time zones and recurrence

Supported schedules are **Once**, a fixed interval of **5 minutes to 30 days**,
**Every day**, and **Selected weekdays** at a local time. Choose a valid named
time zone, such as `America/Halifax`, rather than assuming the browser and PC use
the same zone. The first occurrence must be within one year. Calendar entry is
at minute resolution.

Calendar schedules follow their approved named zone through daylight-saving
changes. A local time that does not exist is skipped; a repeated local time runs
only at its first occurrence. A one-time entry at a nonexistent local time is
rejected so you can choose another time. The zone is part of the schedule; travel
or a changed browser/system zone does not silently move it.

Fixed intervals retain their anchor instead of drifting from completion time.
After sleep, shutdown or a forward clock jump, one catch-up occurrence is admitted;
older missed intervals are coalesced. A backward clock jump cannot replay an
already claimed occurrence. Paused schedules need a fresh review to resume.

The coordinator checks due work about every five seconds and admits one background
run at a time. A large batch of due jobs is handled serially; this is not a
hard-real-time alarm clock.

## Interactive work and budgets

Interactive inference, active checks and other resource use defer new reports and
check runs. Reminders do not need model resources and can publish during interactive
work. Starting interactive model work yields an active background run through the
existing cancellation and native-worker paths. Possible uncertain command effects
remain for reconciliation, not automatic replay.

Defaults are five minutes, a 2,048-token maximum reply, six model rounds and 48,000
reserved model tokens. Advanced controls allow 1–15 minutes, 128–4,096 reply tokens,
1–6 model rounds and 4,096–131,072 reserved tokens. A model request reserves its
measured/estimated input plus the maximum reply allowance before sending. This
conservative accounting can stop sooner than actual token usage would suggest.
Context fit, model-resource admission, host policies and existing check-recipe
deadlines still apply. No extra model is downloaded or loaded for a schedule.

Keep Inferint and its required model/server available. Scheduled work does not wake
a sleeping PC or run before Windows sign-in. The existing optional watchdog can
restart the app after sign-in; it does not convert these jobs into a pre-sign-in
system service. Existing fixed maintenance/repair and optimization schedules keep
their own controls and share the busy/resource checks.

## Read results and manage jobs

The header shows an unread count. The **Automations inbox** contains completed,
failed, cancelled, interrupted and needs-input results. Reading an item changes
only its read status; it never retries a task. Load older results or mark all read
when appropriate.

Report items link to their dedicated result conversation. The inbox holds a bounded
excerpt; if truncated, open the conversation for the full saved answer. Check items
identify the project/check run and actual outcomes; inspect the project checks
ledger for full evidence. A model's completed answer is not a factual guarantee.

- **Run once now (keep schedule)** requests an additional occurrence under the
  current approval. It leaves the original scheduled occurrence intact.
- **Stop current run** cancels that occurrence; it does not erase results or prove
  that an interrupted command had no effects.
- **Pause schedule** disables future work and stops an active run.
- **Review or resume** loads the saved task into the form. Preview and approve
  again to enable it with current permissions.
- **Remove schedule** stops future work and hides the job from the active list.
  Results and uncertain action evidence remain available.

A report needing browser assistance publishes a needs-input result. Its saved
research sources remain readable. It cannot resume through the ordinary chat web
continuation path and silently acquire broader permissions; review the automation
before starting another scheduled run. Unknown native check outcomes must first
be reconciled through the existing check/effect recovery controls. Review records
and inbox text explain the blocking condition.

## Restart, storage and retention

Definitions, approved scope, fire claims and inbox results live in the existing
protected runtime SQLite database. Text bodies use its existing encryption key.
A schedule is advanced and its occurrence claim committed in one transaction
before work starts. Result publication and terminal run state also share one
transaction, so a saved result cannot be mistaken for an unstarted occurrence.

On restart, an in-flight claim becomes an interrupted inbox item and the job needs
review. No model request, recipe, message or unknown effect is automatically
replayed. A result-save failure stops further scheduling until restart/recovery.
Execution success and inbox read/delivery status are separate. This version has
no external message/email delivery and makes no such delivery claim.

There can be at most 32 non-removed jobs and 10,000 retained occurrences. Acknowledged
old terminal history can expire while the newest 100 runs per job remain. Unread
and unresolved records are not silently pruned to make room; at the safety limit,
scheduling requires attention. Inbox pages hold forty items and per-job history
shows the latest twenty. Output excerpts are at most 8,000 characters; definitions,
scope records and RPC frames have separate bounded size checks.

The runtime schema is now **9**. Existing schema-8 data receives an integrity-checked
`runtime.pre-automations-v8-*` backup before migration. Earlier schema backups
retain their prior names. Older source/release binaries reject schema 9. To roll
back, close Inferint and restore a coherent pre-update profile and runtime backup;
never replace a live database or combine unrelated profile/runtime generations.

Configured deployment and lightweight GitHub setup snapshots do **not** transfer
active schedule authority. Recreate/review schedules on the destination with its
own model, workspace, check recipes and permissions. This avoids launching jobs
against source-machine paths or credentials merely by restoring a package.

## Maintainer reference and evidence

| Concern | Source |
| --- | --- |
| Definition, natural-language draft validation and bounded repair | `src/automations/definition.cjs` |
| Named-zone recurrence and explicit DST policy | `src/automations/schedule.cjs` |
| Single-writer approval/occurrence/output transactions | `src/automations/runtime.cjs`, runtime schema 9 |
| Serial admission, cancellation, consent and browser-context separation | `src/automations/service.cjs`, `desktop.cjs` |
| Exact read-tool subset and existing project-check integration | `src/automations/host.cjs`, main chat broker |
| Shared desktop/portal controls and inbox | `src/renderer/automations.js` |
| Unit/security/recovery cases | `test/automations*.test.cjs` |
| Real app, transport, native checks and restart | `src/testing/automations.cjs` |
| Bounded existing-local-model drafting probe | `scripts/qualify-automation-drafts.cjs --run` |

Time-zone calculations use the runtime's [ECMAScript internationalization API](https://tc39.es/ecma402/#sec-intl-datetimeformat-prototype-formattoparts)
and its named-zone data, not a hard-coded offset or a promise of future political
time-zone rules. Runtime transactions reuse the existing [Node SQLite integration](https://nodejs.org/download/release/v24.14.0/docs/api/sqlite.html).
See the [H4 qualification record](qualification-automations-2026-12-03/REPORT.md)
for test counts, actual app journeys, model-draft failures and remaining acceptance.
