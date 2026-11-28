# M0: runtime-owned autonomous coding

Status: source increment. **M0 remains in progress.** [Qualification evidence](execution-qualification.json) identifies the exact source snapshot and completed checks. No new installer, account, login task or system service is created by this increment.

## Completed workflow

Autonomous coding now runs the existing task executor inside the separate runtime process. That process owns model generation, loop/progress checks, workspace operations, command supervision, automatic context compression, task counters, acceptance verification and the active conversation/task checkpoint. Electron no longer instantiates the coding executor.

Before the first model request, the runtime verifies the local workspace/recipe approval, verifier pins, task status and unresolved-operation state. It atomically acquires an execution epoch and stores an encrypted checkpoint. A checkpoint contains the conversation's execution fields and its approved configuration, with an initial 8 MiB bound. An oversized input fails without silently truncating its history or changing its scope.

During execution, only the current epoch/revision can publish a checkpoint. Budget counters cannot decrease when the same task is admitted again. Clearing an unresolved operation requires the existing matching user-reconciliation evidence in its run journal; an old planned checkpoint cannot bypass that rule.

The runtime emits progress and small streaming events. Electron consumes bounded, stable checkpoint views for its UI and compatibility files. Those views are read-only while runtime ownership is active. Stale main-process writes to execution-owned fields are rejected and the cached view is restored. Other chats, settings and draft text retain their existing behavior.

The completed or paused checkpoint is handed back only after the desktop has durably projected and acknowledged its exact revision. Ordinary chat and idle task editing remain on the legacy host path after that handoff. This is a complete migrated coding workflow, not yet permanent runtime ownership of every conversation in every mode.

## Broker and permissions

Electron remains the trusted broker for credential resolution, current runner controls, token measurement and approved repository connectors. Broker requests are scoped to the admitted chat/task and approved configuration; arbitrary worker method dispatch is rejected. Resolve replies are ephemeral and are not checkpoint inputs. The worker performs the inference request itself.

The existing HTTP/MCP connector implementation, per-invocation MCP approvals, capability/provider switches and network policy remain in force. Tool results are written to the runtime's authoritative encrypted checkpoint before their durable queue receipt is acknowledged. The display copy can arrive later without requiring another provider call.

Coding processes still use the selected execution identity and isolation configuration. The native supervisor now watches the runtime controller PID. Losing that controller terminates its owned command job and retains unresolved work for review. Moving the executor into another process is not an OS sandbox and does not enlarge the model's approved operations.

Private execution RPCs and projection receipts are internal local-owner mechanisms. They are not a remote login, actor grant, or permission for a channel participant to run commands. The non-local authorization layer remains a later M0 gate.

## Recovery, conflicting edits and receipts

After runtime loss, the encrypted runtime checkpoint is authoritative for an owned execution. Recovery marks incomplete generation/execution interrupted and preserves pending tool identities, counters and evidence. It does not make a model request, rerun a command or infer that an external effect was undone.

A signed projection receipt binds installation key, conversation, epoch, revision and snapshot digest. It proves that a saved display copy came from a particular runtime checkpoint, including the crash window after the copy was saved but before its acknowledgement arrived. It cannot authorize execution or release a newer revision. Imported/foreign conversations and edited content do not match that identity.

If saved user edits differ from both the known projection and the runtime checkpoint, recovery preserves both and exposes a review notice. The local review action backs up the current view in encrypted asset storage before restoring the runtime checkpoint. It runs no model, command or remote action. Missing keys or unreadable checkpoints retain ownership and expose recovery status instead of replacing the data with an empty conversation.

The runtime monitors its broker heartbeat. After approximately 30 seconds without a heartbeat it stops execution and persists interruption. This bounds activity when the desktop broker becomes unavailable, independently of prompt instructions. Explicit quit uses graceful cancellation first, with bounded process termination as a fallback. None of these paths silently resumes work after restart.

## Window-close setting

Coding settings now include **Keep coding tasks running when I close the window**. It is off by default. When explicitly enabled, closing the window during active coding hides that window while the runtime continues. The desktop broker remains alive. Completion or a pause can notify the user, and reopening Inferint restores the window.

Quitting the application still stops execution. Logout/reboot survival, a standalone credential broker, Tailscale access and unattended services are not implemented by this setting. Disabling coding access or changing its approved scope cannot be bypassed by hiding the UI.

## Migration and data

Runtime schema v3 adds execution sessions and encrypted execution archives. A v2 upgrade first creates a checked `runtime.pre-execution-v2-<uuid>.sqlite` backup; v1 upgrade preserves its existing checked backup path. Existing capability preferences, encrypted queues and asset metadata remain. Unknown newer versions are rejected.

Legacy conversation files and workspace configuration are preserved as compatibility views. Their existing plaintext storage behavior has not been converted into whole-profile encryption. The runtime encrypts its own checkpoints/archives under the existing protected key hierarchy. Projection receipts are data-integrity records, not exported command grants.

Before downgrading, stop all writers, preserve the full current profile and reconcile/drain runtime-owned work. Blindly restoring a pre-migration database would discard later accepted queues and checkpoints. Code backups alone are not a data rollback. Automated downgrade and general key/asset recovery remain open qualification work.

Checkpoint transfers use bounded chunks and stable temporary views, rather than accumulating a new asset for every screen refresh. Metadata listing is paginated and excludes ciphertext bodies. Initial input/recovery assets and archives still need the broader retention/export lifecycle planned for M0.

## Evidence and remaining scope

Tests exercise real runtime processes, actual workspace writes and command-based verification, stale host writes, worker loss, supervised-command termination, queue acknowledgement after runtime persistence, conflicting edits with encrypted backups, missing keys, v2 migration, large snapshot transfers, forged/stale receipts, cumulative budgets and broker heartbeat loss.

The actual Electron source-app fixture closes its window during an explicitly enabled background run. A separate runtime PID completes eleven model requests, creates the expected files and passes the real checker. Model responses are simulated; no model-quality or live-provider certification is implied. Separate fixtures retain ordinary chat queue delivery and existing skill/HTTP/MCP workflows.

Still open: ordinary chat execution migration, general typed-message/channel ingress, non-local actor grants and end-user resume contracts, retention/key recovery/export, provider qualification/resource scheduling/containment, long-run qualification and a new packaged-app check. The five capability milestones have not been marked complete.
