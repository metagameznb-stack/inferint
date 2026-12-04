# Autonomous executor and coding workspace — Inferint 0.15.0

## Starting a run

For current project planning, validation repair and host-managed HTTP smoke
recipes, see [Coding reliability](CODING_RELIABILITY.md).

1. Enable advanced features, connect a tool-capable model and create a conversation.
2. Use **Define tracked task** to record the objective, constraints, plan and acceptance criteria.
3. Expand the task record and select **Configure coding workspace**. Choose a project folder and add fixed command recipes. Each recipe has a name, existing absolute executable path, argument array and timeout. Windows recipes use `.exe` directly; for npm, use node.exe with the installed npm CLI script and fixed arguments. No guessed install or update command is run.
4. Bind a verification command name to each acceptance criterion. Review the folder, recipes and run duration in the native approval dialog. Configuration itself runs no commands.
5. Select **Run task autonomously**. **Stop autonomous run** cancels the active request/managed process. The composer and configuration controls are locked while a run is active.

Command approval is meaningful authority: recipes run as the current user account and may execute repository scripts. The file tools constrain paths; this is **not an operating-system sandbox**. Only approve commands and code you trust. A user-approved interpreter or test runner can access files/network outside the project. No container, OS isolation, dependency installation or Git worktree is implied by this feature.

## Controller behavior

The autonomous executor is separate from ordinary chat's six-tool-round loop. It continues tool/model rounds within the durable task budgets, without another user message. A plain text answer, including “done”, does not stop execution or prove completion. Three plain responses without tool evidence initiate bounded recovery. The task may revise its plan, inspect files, edit and run approved commands. It can report a blocker with a concrete question or propose completion through `finish_task`.

The existing task controller enforces cumulative round/action/recovery limits and repeated-action/failure/cycle checks in host code. Exact output repetition aborts that generation attempt, preserves its partial response and enters bounded recovery with a new request. Exhausted recovery blocks the run. Default run duration is 30 minutes; configuration permits 1–480 minutes, independently of cumulative task limits. Each command has an owner-reviewed timeout from 100 milliseconds to 30 minutes. Existing approvals retain their current timeouts; edit and review a recipe to extend one. Give the total run budget enough room for model responses, tool calls and verification together. Host waits for project checks and complex calls follow the approved remaining run budget, and expiry sends cancellation before requiring reconciliation. Run time includes model waits and managed commands through a linked cancellation signal.

Automatic context compression uses Inferint's archive-first compression path when enabled and needed. Host checkpoints separate completed tool rounds, allowing older work to be summarized while the objective, constraints, plan and acceptance criteria remain in the durable task record. Failure to fit or safely summarize interrupts the task with its records preserved; it does not silently drop history. Model/server changes during a run also interrupt it.

## Coding tools and checkpoints

- `list_files`, `read_file`, literal `search_files`, and `write_file` operate beneath the approved folder. Absolute/traversal paths, links and excluded directories are rejected. Windows case variants are treated consistently. `.git`, `.codex`, `.agents`, `.aws`, `.env*`, dependencies and common generated folders are excluded; Inferint's application-data tree is also excluded from file tools.
- Existing files require the SHA-256 returned by a fresh read. New files use exclusive creation. Pre-edit metadata and original bytes are flushed to `task-checkpoints/<task-id>/<checkpoint-id>/` before modification. The write checks for changes again before editing. This protects ordinary concurrent edits, not a hostile process racing filesystem operations. A crash during an in-place write can require manual recovery from the pre-edit copy; it is not a filesystem transaction.
- Scans are bounded: up to 10000 visited entries, depth 20, 2 MiB per text file, 32 MiB searched data, and 128 MiB for a verification fingerprint. Listing/search responses are bounded. Choose a smaller project when a limit is reached.
- `run_command` accepts only an approved name. The model cannot supply executables, arguments, shell fragments or a different working directory. Arguments are passed directly with `shell:false`.
- Process journals under `task-processes/<task-id>/` record the call ID, recipe, PID, timestamps, exit result and bounded output. Logs keep the last 1 MiB per output stream; model responses keep the last 32 KiB. Large output is explicitly marked truncated.

On Stop/timeout, Windows process-tree termination is requested, or the spawned process group is killed on POSIX. If termination is not confirmed within five seconds, the journal records `termination_unconfirmed`; it does not pretend the process stopped. Detached descendants and external services are not guaranteed contained. No PID is blindly killed or restarted after app restart. A cancelled, timed-out or unconfirmed command leaves the task's operation pending for inspection and reconciliation before resuming.

## Completion contract

`finish_task` runs the configured verification commands in the approved workspace. Every criterion needs a binding for automatic completion. A nonzero exit, timeout, blocked progress state or changed before/after source fingerprint prevents completion. The model gets verification failures for bounded recovery. Successful commands on the same scanned source fingerprint produce host-recorded criterion evidence and complete the task. A missing binding leaves it in `needs_review` for manual acceptance evidence.

This verifies the checks the user configured, not arbitrary semantic correctness. A command that merely exits zero is a weak check. Common generated/dependency folders are excluded from source fingerprints; changes there and changes that occur and are reversed between scans are not proven absent. Tests should validate actual requirements. External edits after completion are not continuously monitored.

Workspace authority and command recipes live in local `state.taskWorkspaces`, bound to both task ID and conversation ID. They are not exported in session bundles. Restored/imported tasks remain suspended, clear historical acceptance authority, and need a separately approved local workspace for a new conversation. Checkpoints/process journals remain local; bundles preserve conversation and task records, not an entire project checkout or live processes.

## Validation

The executor tests cover more than six rounds, unsupported completion claims, real successful/failing verification commands, source changes, path/link/stale-write rejection, pre-edit recovery copies, process timeout and Stop, unresolved operation retention, bounded output-loop recovery and imported-authority rejection. The full-app integration uses a deterministic fake inference server with the real request/tool loop: it continues after a plain “done”, completes eleven model requests and finishes only after a real Node verification command passes. This tests the harness, not the coding quality of an arbitrary model. Renderer tests cover configuration, criterion bindings, run availability, busy/Stop controls and bundle preservation.

Multi-hour stress, real-model coding benchmarks, strong OS isolation, Git worktrees, remote/distributed workers, semantic loop detection, live-process recovery and checkpoint garbage collection remain future work. No inference server, model or driver is automatically upgraded by this release.

## 0.16.0 standard-prompt entry

Coding requests can now enter this executor directly from the standard composer, with automatic setup routing when needed. See [PROMPT_CODING_FLOW.md](PROMPT_CODING_FLOW.md). The manual Run task control remains available.

## Complete responses and slow tools (0.54.1)

Streaming has no new idle or short-generation cutoff. Inferint waits for a terminal
completion marker; a clean EOF without one is an interrupted reply. Partial text
and reasoning remain saved, and incomplete tool calls cannot execute. A valid
`finish_reason` (including a token limit or tool-call finish) or OpenAI `[DONE]`
terminates the protocol response; a token-limit finish still means the server
used its output budget, not that the user's task is done.

Complex calls can take the time explicitly approved for them. The overall run
budget includes generation and commands; provider-specific limits and manual
cancellation still apply. Timeout is not a successful result and never grants
automatic retry of a tool whose external outcome is uncertain.
