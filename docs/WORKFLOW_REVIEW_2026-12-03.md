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

## Remaining work, in priority order

### A. High: make long conversations cheaper to display and transfer

[`renderMessages`](../src/renderer/app.js:38) rebuilds every message node for each
scheduled streaming render. [`render`](../src/renderer/app.js:106) also refreshes
many unrelated panels. In the portal, state and token events become refresh
notifications; the [browser](../src/remote/web/remote-bridge.js:110) fetches another
full bootstrap after a 250 ms coalescing delay. The
[host](../src/remote/full.cjs:418) already coalesces updates, but the payload still
contains the full workspace snapshot.

Costs therefore grow with saved history, not just the current answer. No new
production latency number is claimed. Next: update message nodes by identity,
retain citation/read-aloud bindings, page older history, and separate small
runtime updates from full bootstrap. Benchmark short and long histories while
streaming, scrolling, using citations, reconnecting and changing conversations.

### B. High: bound state and log work without weakening recovery

[`Store.save`](../src/core.cjs:8) synchronously serializes and fsyncs the complete
state. Draft autosave still uses that path even after its receipt-budget fix.
[`Store.logs`](../src/core.cjs:10) reads every daily audit file before slicing the
last 250 rows, and [snapshot](../src/main.cjs:497) calls it repeatedly.

Next: a bounded reverse log reader and separate durable draft/conversation
updates, followed by versioned checkpoints. Do not simply remove fsync or debounce
all writes: interrupted tools, approvals and restore points have stronger
durability requirements. Test a large profile, years of logs, partial records,
storage errors and crash/restart before promoting this refactor.

### C. High for mobile use: connect cross-device browser assistance

The optional [page-sharing helper](../src/web/helper-server.cjs:44) listens on
the Inferint computer's loopback interface and expects a browser extension.
The full portal can open a requested URL remotely, but that does not connect a
phone's page or session back to this local helper. Automatic watch-and-resume is
therefore not a universally connected phone/Funnel workflow.

The [paste/share and explicit resume](../src/renderer/web-panel.js:11) path exists;
this is a partial integration, not a missing research service. Next: show clearly
which device must complete the step and provide an authenticated remote sharing
flow where supported. Preserve same-task/page binding, expiry and explicit user
completion. Do not proxy personal cookies or assume a CAPTCHA page is evidence.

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
| Type → draft → send → reconnect | Draft revision checks retained; receipt exhaustion repaired | Whole-state write and snapshot cost |
| Files/images/voice → same conversation | Shared composer and routed services | Physical devices/browser differences; foreground voice |
| Spec → milestones → coding → checks → resume | Existing host gates and evidence; source-app journey exercised | Broader real-model quality and planning overhead |
| Blocked web page → human help → resume | Local helper and manual shared-page fallback | Cross-device automatic completion |
| Save/restore → uncertain-action review | Portable history and guarded native state | Not arbitrary process snapshots or external-action rollback |
| Backup/export → install elsewhere | Typed setup backup and configured deployment package are distinct | Independent-PC/hardware qualification |
| Startup → crash → related server | Existing opt-in watchdog and review | After-sign-in scope and physical reboot acceptance |

## Validation and scope

The focused and full source results and the actual isolated desktop/portal
restart journey are recorded in `qualification-workflow-review`. The model and
Tailscale endpoints in that journey are controlled fixtures; native fixture
command/evidence checks are real. No public tunnel, production-profile launch,
installed update, boot change or GitHub push occurred.

The review deliberately does not equate a passing keyword scan with a functional
audit. Historical test fixtures and format placeholders were not removed merely
because their names contain “fake”, “fixture” or “placeholder”.
