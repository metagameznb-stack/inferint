# Inferint 0.43.0 source change: editable master prompt

Date: 2026-11-29. Tests, live-model requests and application walkthroughs were
**not run**, at the owner's request. This source change is not a qualified release.
Production remains 0.40.0; no installer was built or promoted and no reboot was
performed. No production prompt/profile was edited and no backup was uploaded.

## Implemented scope

Global standing-instruction editor, optional version notes, effective-base preview,
explicit save, append-only revision history, reviewed rollback through a new
version, and return to built-in defaults. Draft edits and history selection do not
activate themselves. Stale saves, expired requests and active work block changes.

The central conversational prompt builder includes the active instructions for
chat, coding and conversational voice. Specialized internal workers keep their
workload prompts. Saved states record prompt provenance and warn about changes;
native-cache compatibility includes the current base prompt. Prompt changes clear
native routes and context/resource assessment caches.

GitHub snapshot format 2 includes the active instructions. Restore appends a local
version alongside the policy transaction and retains previous settings on a failed
save. Legacy format 1 leaves the prompt unchanged. Offline configured deployment
carries validated history and preserves prompt prose during endpoint/path rebinding.

## Review and verification scope

Source integration and schema/backward-compatibility paths were reviewed. Syntax
checks and Git whitespace validation are the only automated checks intended for
this increment. No behavior, UI layout, real model adherence, cache reuse,
restart, cross-PC installation or live GitHub transfer is claimed as verified.

The previous 989-test result belongs to 0.42.0, not this candidate. The existing
backup UI fixture's expected snapshot schema was updated to format 2 but was not
executed. No new test suite was added or run.

## Limits

16,000 prompt characters, 100 versions and 1 MiB of retained history. A full history
blocks further saves instead of dropping old entries; an archive/pruning UI remains
future work. GitHub snapshots carry only the active text; full offline deployment
carries history. Built-in defaults remain underneath editable owner instructions.
There is no per-chat override, automatic prompt-file watcher or permission grant.

See [Master prompt](../MASTER_PROMPT.md) for user instructions and code boundaries.
