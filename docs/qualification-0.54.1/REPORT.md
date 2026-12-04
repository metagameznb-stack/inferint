# 0.54.1 — complete streams and portable project state

2026-12-02. Follow-up to findings 1 and 2 in the
[functionality audit](../FUNCTIONALITY_AUDIT.md). Parent source: `4906a54`.
See the [deployment record](DEPLOYMENT.md) for installed status and preservation.

## Stream completion

Ordinary OpenAI SSE now requires a nonempty terminal `finish_reason` or `[DONE]`.
The fitted transport uses the same incomplete-response error and accepts the
OpenAI DONE marker. Both retain partial output on premature EOF. Ordinary chat
checkpoints that outcome as interrupted, including its text and reasoning, and
cannot execute its incomplete tool calls. Abort remains an abort. Fragmented
UTF-8, tool arguments and final metadata are retained.

This introduces no idle or short-generation deadline. Protocol completion and
task completion remain different: a token-limit finish is a protocol ending,
and selected token limits still apply. Coding completion still needs its existing
check evidence; this change does not automatically continue generation, retry
uncertain external actions or declare an unfinished task solved.

## Time for complex calls

An approved command can now have a deadline up to **30 minutes**, with the same
native process/resource supervision for ordinary and scoped-account workers.
Existing approved recipes are unchanged. The editor exposes the larger limit;
the total run-budget label makes clear that model responses and commands share
that budget. The existing owner-selected run budget remains 1–480 minutes.

Coding host waits for project checks and complex calls use the remaining approved
run budget instead of cutting off an authorized check at a shorter broker limit.
The overall run cancellation reaches host calls. Broker expiry also sends cancel
before requiring reconciliation. Chat tool broker waits allow ten minutes;
individual providers retain their own limits. No memory/process/network grant
is widened by a longer timeout.

## Project and avatar portability

New configured exports carry the project library, submitted source documents,
historical evidence, static/animated avatars, saved reference and display settings.
Versioned manifests bind each required file by size and SHA-256. The source review
also checks file-backed library currentness, including changes outside state.json.
Disk admission includes staging and restored copies, even when package blobs are
deduplicated. Cancellation reaches large-source hashing. Missing optional native
cache data does not reserve phantom cache copies or block conversation fallback.

Uploaded sources are resolved through their real attachment IDs and verified
against their recorded hashes. Shared project/conversation originals are stored
once in session bundles and use the same restored managed file.

Imports remap project/avatar IDs and conversation references, preserve conflicting
destination documents and preferences, and rebase submitted sources. Original
project/check JSON remains archived and survives re-export. An obsolete milestone
plan after a spec revision stays historical rather than being activated or making
the restored current spec unreadable.

Current spec/plan acceptance, live progress, task bindings and memory grants must
be established on the destination. Maps and vectors are rebuilt. In-flight jobs,
native ownership and generator lifecycle permissions are not copied. A legacy
conversation with no project payload gets a visible missing-project notice and
an archived task rather than a dangling active project reference.

Project-bearing bundles and configured setup data require reader 2. Legacy
reader-1 packages remain readable. The detailed contract, existing size limits,
private-content disclosure and restore steps are in
[portable projects and avatars](../PORTABLE_PROJECTS_AND_AVATARS.md).

## Final source verification

**1,348 passed**, zero failed, cancelled, skipped or TODO; 232.6 seconds.

New coverage includes:

- Missing completion markers in both transports, fragmented UTF-8 and tool JSON,
  valid terminal markers, cancellation and delayed valid tool results.
- A real chat runtime checkpoint after premature EOF: saved partial text remains
  interrupted across restart and its tool is never invoked.
- Real native-worker admission/completion with an approved ten-minute recipe
  deadline; the test command exits promptly, not after ten minutes.
- Deployment and session ZIP64 round trips into different data roots, source
  attachments, archived check/blocker data and repeat export/import.
- PNG/avatar settings, conflicting IDs, destination edits, missing/corrupt files,
  reader downgrade protection, linked storage, stale milestone plans, low-disk admission and cancellation.

The actual archive probe uses product modules from the exact candidate under
Electron, with native PNG decoding, package installation and session import.
Its server responses and executable boundary are model-free fixtures; it is not
an independent-PC installation or actual installed-UI workflow. Separate packaged
planning/milestone/embedding/browser restart and media checks cover the executable.

## Artifact identity and scope

Final ASAR SHA-256:

`7e093d5d41b79032faaf970f2c254ee94680ee881422573ad63b09d575b76b0f`.

It contains **389 source entries / 41 schema entries** matching this working
source. Earlier unqualified archives were retained while stale-plan handling and disk
admission/cancellation were completed; their receipts are not final acceptance
for the final hash.

No coding-quality benchmark was rerun or improved-result claim made. Messaging
providers, broader native-server control, independent-PC/media/Funnel acceptance
and the other audit findings remain outside these two repairs. No new reboot
or full distribution qualification is claimed.
