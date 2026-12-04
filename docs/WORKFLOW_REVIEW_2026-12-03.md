# Workflow connections, unfinished coverage and performance review

Reviewed 2026-12-03. This is an inventory across the 29 source areas, targeted
end-to-end tracing, focused reproductions and isolated app tests. It is not a
line-by-line certification of every file or a physical hardware/public-network
acceptance run. Installed production is 0.54.3; the fixes below are source work.

## Findings fixed during this review

### 1. Desktop history could disagree with the portal's model

Opening an older desktop conversation changed the model shown in its picker,
but `session-restore` did not update the shared primary selection. Startup also
opened the newest conversation even if another model had been selected. The
portal could consequently use a different model from the one visible locally.

The desktop restore path now follows the restored conversation's available
model. Desktop startup selects a matching conversation, or a draft for the
selected model. Missing models do not silently change history or replace the
primary. Remote restore does **not** change the primary. The actual app journey
tests both local alignment and the remote restriction.

See [host restore](../src/main.cjs:3938), [primary selection](../src/remote/primary.cjs)
and [startup selection](../src/renderer/app.js:220).

### 2. Typing could exhaust the portal's action-history budget

The renderer autosaves drafts after a short pause, but the remote catalog marked
the unused `compose-draft` name as a streaming update rather than the real
`prompt-draft` handler. Every draft update consumed a durable action receipt.
The 2,048-record budget could therefore block later submitted work during a long
session. The exact time depends on typing and other actions; this was not a
measured claim about minutes of normal use.

Draft updates now use their existing host revision checks without adding an
action receipt per autosave. A test fills the receipt budget, saves a real host
draft, rejects a stale revision, and confirms ordinary submitted actions still
respect the budget. Draft persistence and permission checks remain in place.

See [RPC classification](../src/remote/actions.cjs) and
[host draft revisions](../src/tasks/prompt-router.cjs:39).

### 3. Nine RPC names advertised nonexistent operations

`compose-draft`, `chat-open`, `session-list`, `session-load-native`,
`session-delete`, `session-status`, `chat-history`, `chat-visual-status` and the
bare `capabilities` operation had no shipped bridge/host implementation. They
were unused by the real workflows, which use bootstrap, session preview/restore
and the concrete capability handlers.

These stale entries are removed. A contract test now checks remote action names
against the shipped bridge, with only the two implemented remote download
endpoints exempted. This removes misleading scaffolding without inventing an
alias that might bypass restore or review steps.

### 4. Help did duplicate work during dynamic screen updates

The observer queued both a new panel and its child controls, then rescanned the
same controls. A synthetic update with 100 controls performed 200 description
range reads. Keeping only the outer queued roots reduces this to 100. Native
label associations also replace repeated document-wide label searches where the
browser provides them.

This is a measured reduction in description work, **not** a claim of a 50% faster
application. Help coverage, dynamic updates and disabled-control behavior remain
tested. See [help observer](../src/renderer/ui-tooltips.js).

### 5. A failed save could leave a different model selected in memory

Primary/model selection changed in-memory fields before `store.save()` and did
not roll them back if saving failed. A disk/write error could appear to reject
the switch while later requests used the new in-memory model.

The primary selection, conversation binding and native-restore description now
roll back together on save failure. Tests cover both an existing restore record
and absent optional fields. This does not turn unrelated stores into a general
transaction system.

### 6. Help for a modal control could paint behind its dialog

A high document z-index does not put an element above an HTML modal's top layer.
Both ordinary and detailed setting tooltips were appended to the document body.
They now use the active dialog as their container when explaining a dialog
control, and move back to the main document for ordinary controls. Tests cover
this transition and the actual desktop/portal dialog path.

## High-priority follow-up completed in source

### A. Long conversations: incremental display and bounded portal history

The shared message renderer now retains unchanged nodes and limits its initial
DOM to 80 messages, with an explicit earlier-history button. The portal starts
with a recent window of only the selected conversation, syncs changed messages
by revision, and receives metadata patches rather than full-bootstrap notices
for every token. Reconnection and history-head changes are handled explicitly.
The 1,000-message actual app check covers desktop/browser pagination, node
identity while updating, and a bounded reconnect.

Host snapshots and metadata hashing still have costs. Desktop bootstrap still
contains full history internally. No production latency claim is made.

### B. Durability: separate update files and bounded log reads

Drafts now use atomic fsynced per-chat files. Runtime conversation projections
use a versioned per-conversation checkpoint before the existing runtime mirror
acknowledgement. Full checkpoints advance their storage revision; startup loads
only compatible updates, preserves unreadable files and exposes a review notice.
Audit display reads backwards, stopping at 250 records or a 4 MiB byte budget.
Fsync, runtime authority and uncertain-action review remain in place.

A single conversation write still scales with that conversation. Existing full
saves remain for other operations. Older releases ignore these update files;
rollback must retain the complete profile. See the storage/rollback instructions
in the [follow-up guide](CHAT_PERFORMANCE_AND_REMOTE_ASSISTANCE.md).

### C. Cross-device assistance: authenticated page sharing and continuation

The full portal now offers **Help from this device** for waiting pages. A user
opens the page locally, completes verification themselves and shares readable
text. A session-bound expiring ticket preserves the original job/turn/route,
then continues it once. Cancellation, expiry, revocation and changed originals
block continuation; uncertain claims cannot be replayed. Challenge text is not
accepted as evidence. Existing desktop helper flows remain supported.

This is explicit text sharing followed by continuation, not automatic access to
a phone's separate tabs, cookies or authenticated session. Physical mobile and
live public-site acceptance remain outstanding. The real-app portal journey uses
simulated page/model responses and a loopback stand-in for HTTPS termination.

## Remaining work, in priority order

### D. Medium: replace implicit action exposure with a reviewed contract

The [RPC catalog](../src/remote/actions.cjs:43) still derives whole families by
prefix from source text in the desktop bridge. The new contract test catches
stale names; it does not make every future method a suitable remote permission.
Current server-control methods retain their host review/resource checks, so this
review does not label them an unguarded privilege escalation.

Next: explicit descriptors for actions, availability, review requirements and
remote scope, checked against the registered handlers. Keep model selection and
host administration local unless explicitly granted by product policy.

### E. Medium: distinguish planned catalog entries from complete workflows

The [runtime catalog](../src/runtime/catalog.cjs) declares six messaging families
with no shipped providers. The UI disables unavailable providers; these are
planned entries, not working Telegram/Slack/email delivery. The browser portal is
the implemented alternative. Likewise, arbitrary native server control, native
KV restore and automatic tuning have narrower per-server/build qualification
than generic connection or staging support. Keep those coverage levels separate.

Windows watchdog startup is after sign-in, not a pre-sign-in system service.
Independent-PC deployment, physical mobile media, real public Funnel access and
cross-hardware optimization remain acceptance work. These are known product
boundaries, not TODOs that can safely be replaced by success responses.

### F. Medium: reduce structural coupling and update storage overhead

The desktop host is about 220 KB and the renderer app about 56 KB, with dense
multi-responsibility functions. This increases change/review risk; file size alone
does not prove slow execution. Extract action registration, view rendering and
snapshot construction at their existing service boundaries rather than rewrite
the application wholesale.

Each unpacked release also includes pinned model/runtime resources: the installed
0.54.3 [resource receipt](qualification-0.54.3/resource-integrity.json) records
about 7.18 GB before user models. Repeated releases and full backups multiply
disk use. A hash-addressed shared asset store is a useful future direction, but
offline installation, rollback and package integrity must keep working. No model,
backup or prior release was deleted during this review.

### G. Release gate: qualify the accumulated source follow-ups

Desktop model switching, shared help and this review's repairs are not installed
just because they are committed. Package and qualify them together, preserve the
complete profile and rollback release, then promote the exact tested candidate.
Installed production remains 0.54.3.

## Workflow connection map

| User workflow | Current connection | Remaining boundary |
| --- | --- | --- |
| Discover → attach → choose model | Existing discovery/adapters and desktop picker | Native control/effect verification varies by server |
| Reopen → continue → remote primary | Alignment repaired; remote restore cannot select the primary | Missing models still need reconnection |
| Type → draft → send → reconnect | Draft revision checks retained; receipt exhaustion repaired | Infrequent full saves and host snapshot construction |
| Files/images/voice → same conversation | Shared composer and routed services | Physical devices/browser differences; foreground voice |
| Spec → milestones → coding → checks → resume | Existing host gates and evidence; source-app journey exercised | Broader real-model quality and planning overhead |
| Blocked web page → human help → resume | Local helper plus authenticated remote text-sharing/continuation | Automatic detection in separate phone tabs and physical acceptance |
| Save/restore → uncertain-action review | Portable history and guarded native state | Not arbitrary process snapshots or external-action rollback |
| Backup/export → install elsewhere | Typed setup backup and configured deployment package are distinct | Independent-PC/hardware qualification |
| Startup → crash → related server | Existing opt-in watchdog and review | After-sign-in scope and physical reboot acceptance |

## Validation and scope

The high-priority follow-up has its own [source qualification report](qualification-high-priority-2026-12-03/REPORT.md), including byte counts and actual app acceptance.

The focused and full source results and the actual isolated desktop/portal
restart journey are recorded in `qualification-workflow-review`. The model and
Tailscale endpoints in that journey are controlled fixtures; native fixture
command/evidence checks are real. No public tunnel, production-profile launch,
installed update, boot change or GitHub push occurred.

The review deliberately does not equate a passing keyword scan with a functional
audit. Historical test fixtures and format placeholders were not removed merely
because their names contain “fake”, “fixture” or “placeholder”.
