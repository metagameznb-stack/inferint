# Inferint 0.43.0 source qualification: editable master prompt

Date: 2026-11-29. **1,003 backend checks passed, zero failed or skipped**, in
226.3 seconds. Both actual source Electron journeys passed using simulated
inference/speech and GitHub services. Production remains 0.40.0; no installer was
built or promoted and no reboot was performed. No production prompt/profile was
edited and no actual GitHub backup was uploaded. This is source qualification,
not packaged-release or live-model acceptance.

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

## Verification

| Check | Result |
| --- | --- |
| Complete Windows backend regression | **1,003 passed, 0 failed, 0 skipped**, 226.3 seconds; `tests-final.log` |
| Focused prompt/session/backup/deployment checks | **74 passed**, 0 failed or skipped; `focused-final.log` |
| New behavioral coverage | Nine direct master-prompt cases, three prompt-backup cases and two deployment cases |
| Actual editor journey | Main/preload/renderer, separate profile; draft preview, explicit save, history loading without activation, rollback, reset, active-work rejection and durable history passed |
| Actual outgoing requests | Six loopback model requests; saved instructions observed in chat, coding and conversational-voice requests; reset removed custom instructions |
| Coding execution | Simulated model supplied tool calls; actual approved local command verified the fixture output |
| Checkpoints | Active prompt text/version recorded; drift warns without changing the global prompt |
| Backup app journey | Simulated GitHub upload/readback/list/restore; cancellation preserved current instructions; completed restore appended a version and retained history |
| Local restore/deployment | Format-1 compatibility, format-2 active-only capture, stale prompt rejection, failed-save rollback, full-history preservation during endpoint rebinding, built-in defaults and five isolated installation fixtures passed |
| Visual review | Editor/effective-prompt screenshot inspected; interface remained within the scrollable dialog |
| Production | Settings hash and launcher unchanged; no promotion or reboot |

The initial implementation skipped tests at the owner's request. Testing was
subsequently authorized and found a real Windows CRLF input bug: control-character
validation ran before normalization. Normalization now precedes that check, with
direct regression coverage. Deployment fixtures still used placeholder prompt
strings; they now exercise the versioned setting and assert actual preserved text.
The backup fixture now checks the new completion wording and prompt restore.

The source-app evidence is local under `.cache/master-prompt-app-*` and
`.cache/master-backup-app-*`, with logs in this qualification folder. Raw evidence
is excluded from source control. Expected busy-save/public-repository rejections
are recorded. Capability/speech-stop messages can report unavailable during app
fixture teardown; these journeys do not qualify the speech hardware lifecycle.

No real model adherence, live native KV reuse, reboot, physical cross-PC installation,
personal-account GitHub/GCM access or packaged 0.43 installer is claimed as verified.

## Limits

16,000 prompt characters, 100 versions and 1 MiB of retained history. A full history
blocks further saves instead of dropping old entries; an archive/pruning UI remains
future work. GitHub snapshots carry only the active text; full offline deployment
carries history. Built-in defaults remain underneath editable owner instructions.
There is no per-chat override, automatic prompt-file watcher or permission grant.

See [Master prompt](../MASTER_PROMPT.md) for user instructions and code boundaries.
