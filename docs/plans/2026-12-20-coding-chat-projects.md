# Coding via standard chat + per-project coding settings (Mike feedback, Issue 2 — 2026-12-20)

## Feedback
> Issue 2: Coding is a mess right now, coding should be 100% accessible via
> the standard chat and the "coding settings" should fall under "projects" as
> settings for a specific project. They should not prevent continuation nor
> should they be mandatory. Things like where the workspace is located,
> Language to prefer, Git hub repository connection, and spec sheets would
> attach as artifacts for reference within that specific project.

## Implemented

### Part 1 — standard chat never blocks (`d44eb07`)
- The composer prompt-mode selector (Auto/Chat/Coding), the route-choice
  dialog and the prompt-route box are removed; `prompt-intent.js` is no
  longer loaded in the renderer (the main-side router still requires it).
- `PromptRouter.stage()` in auto mode: ambiguous requests, or coding-looking
  requests without a prepared task/workspace, are answered as normal chat
  with a short non-blocking note (`codingNote`, surfaced via `notice()`).
  Prepared projects still route coding requests through the persistent task
  flow, so coding is fully accessible from standard chat.
- Explicit coding (task panel "Run as Coding", project plan) keeps its setup
  funnel — those are deliberate actions outside standard chat.
- App-level lanes driven through the removed selector now use explicit
  `send(mode:'coding')` + `InferintTasks.fromPrompt`, or the direct voice
  flow (universal-composer-app).

### Part 2 — coding settings under Projects (`89da05a`)
- Project records carry inert `settings` — `workspaceRoot` (absolute path or
  null), `language`, `repository`, `references[]` — validated,
  revision-guarded (`edit()`), backward compatible (legacy records load with
  defaults). Settings never grant execution rights; workspace authority
  still comes only from approved task workspace configuration.
- Spec sheets/documents attach as project reference artifacts:
  `attachReference()` copies the file into `projects/references/<id>/` with
  sha256, dedupe by (name, sha256), 10 MiB cap, real-files-only.
- New IPC: `project-settings`, `project-attach-reference` (desktop portal,
  coding) and `project-references-folder` (desktop, host) — registered in
  the preload allowlist and contracts rows.
- Projects view: per-project "Coding settings" card (workspace location with
  folder picker via `task-pick-workspace`, preferred language, GitHub
  repository) + "Reference artifacts" list with attach/open-folder.
- The standalone "Coding settings" view is removed; worker identity and
  keep-tasks-running controls moved into Projects as "Coding defaults".

## Verification
- `test/project-settings.test.cjs` — 3 tests: defaults/persistence/restart
  reload + readiness inertness, validation + stale-revision rejection,
  reference attach (copy, sha256, dedupe, directory rejection, legacy-record
  compatibility).
- App-level: `test/prompt-ui-smoke.cjs` repaired (`a3e1c8f`) and passing on
  Linux — it had pre-existing rot (missing `project-readiness` fixture
  handler since `34969ad`, reproduced identically on the `e128a69` baseline
  via a clean worktree). The lane now proves the explicit coding funnel
  end-to-end plus the worker-settings dialog opening from the Projects
  view; the scoped-account review segment is Windows-only by design
  (AccountManager requires the native Windows helper) and is skipped with
  an honest unsupported-message assertion elsewhere. `result.json`:
  passed:true, errors:[], started:2, exactly-once continuation.
- Live desktop verification: app relaunched from the working tree; sidebar
  no longer shows "Coding settings" and the composer no longer shows the
  Mode selector (screenshot 2026-12-20 04:09 local).
- Count pins updated for the intentional removals: navigation-audit
  (148 controls / 24 panels / 172 mapped / 13 views), alpha-inventory floor
  (panels ≥ 24), ui-help view-entry count (11).
- Alpha inventory refreshed; `panels-view-coding` retired (unknown, zero
  evidence on both platforms).
- Full platform gate on pinned node v24.14.0 + `TMPDIR=/tmp`:
  **1786 tests / 1768 pass / 0 fail / 18 skip** at `89da05a` (Issue 1
  baseline 1783/1765). CI: `d44eb07` success; `89da05a`/`4e3a080`/`a3e1c8f`
  runs in progress at handoff.

## Follow-ups (not in this change)
- Preferred language / repository connection are stored reference metadata;
  wiring them into coding task context (prompts) is a separate ticket.
- Project `workspaceRoot` could pre-fill the approved-task workspace folder
  picker (`task-configure`); execution authority unchanged.