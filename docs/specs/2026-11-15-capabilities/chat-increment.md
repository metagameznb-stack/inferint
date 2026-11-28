# M0: runtime-owned chat and compression

Status: source increment. M0 remains in progress; the five capability families are not implemented by this change. The installed 0.22.0 build, launchers and existing user profile are unchanged. See `chat-qualification.json` for the qualified source and evidence.

## Behavior

Ordinary chat now uses the same runtime process, execution repository, bounded IPC and recovery bridge as autonomous coding. The separate generation loop in Electron has been removed. The runtime owns generation, streaming checkpoints, automatic/manual compression, tracked-task counters and tool-reply persistence while an execution is active. A chat requires no coding workspace or coding permission. Explicit Chat routing still leaves coding-task tracking unchanged.

The desktop remains the credential and approval broker. It checks the current connection, environment, runner controls and offered tools, and preserves the existing native-slot/cache-reuse reporting. Tool availability is refreshed between rounds and checked again at invocation. An unoffered tool is rejected. Credentials are ephemeral broker replies and are excluded from checkpoint configuration.

The assistant message is durably projected before streaming starts, so the first tokens have a display target. Cancellation retains partial output. A worker crash retains an interrupted checkpoint without starting another model request or repeating a tool. Conflicting saved edits require the existing review action, which preserves an encrypted backup.

Feature-bound tool replies are persisted in the runtime before delivery acknowledgement. Tracked chat uses the existing run journal and user-reconciliation workflow for unresolved operations, retaining cumulative budgets. It does not infer an operation's outcome from a missing acknowledgement. Plain chat without a tracked task retains the existing capability queue's uncertainty handling.

Manual and automatic compression run in the runtime and preserve the current turn. Their full pre-compression snapshot is encrypted in the existing execution archive. Archive retention, export and end-user recovery remain foundation work.

## Migration and limits

Runtime schema 4 permits execution records without a coding task. Upgrading an existing schema 3 database first creates and checks a `runtime.pre-chat-v3-<uuid>.sqlite` backup. Existing v1/v2 upgrade backups remain supported. Older source builds reject schema 4 instead of misinterpreting chat records. Downgrade requires stopping writers, preserving the full current profile, and reconciling later accepted work; restoring the old database alone would lose newer records.

This is one execution engine with two workflows, not yet permanent runtime ownership of every application record. Idle edits and legacy conversation files remain desktop compatibility state, with revision-checked handoff after execution. The desktop broker must stay alive; application quit stops execution. The existing opt-in background setting continues to apply to coding, without silently enabling background chat. No unattended service, remote gateway or channel authentication is added.

No memory reduction or live-model quality improvement is claimed. New regression tests use a real runtime and local simulated inference/provider responses. Electron checks use the actual main/preload/renderer, utility process and OS-protected key with fresh isolated profiles. The coding app fixture also performs real workspace writes and command verification. A newly packaged release remains unqualified.

## Next feature increment

Deliver a bounded public-web slice: explicit provider setup, search, page reads, source snapshots/citations, budgets, cancellation and saved progress. Use the existing runtime and capability controls. Keep browser login/challenge handoff and social-provider coverage as separately qualified follow-ups.

Per the architecture review, standalone services, multiple remote actors and channel provisioning are prerequisites for their respective features, rather than universal prerequisites for starting public web research. Each shipped slice must still satisfy its applicable authority, persistence, network and recovery gates. The broader M0 lifecycle, key/export/rollback and packaged-release gates stay open.
