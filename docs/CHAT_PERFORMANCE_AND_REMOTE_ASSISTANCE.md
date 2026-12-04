# Chat history, durable updates and remote web assistance

These changes are implemented in source. They do not update the installed
0.54.3 application. Packaging and promotion still require release qualification.

## Reading a long conversation

Chat initially displays the latest 80 messages. Choose **Load earlier messages**
above the transcript to display another page. This does not delete, summarize or
change model context. Saved history, exports and restore points retain their
existing contents. Model context management is a separate operation.

The browser portal downloads the selected conversation's recent window; other
conversations initially carry metadata only. Changing conversations loads their
messages. Reconnecting starts with a recent window again; earlier messages remain
available through the same button. The desktop still receives the full host
snapshot internally, but renders a limited window.

Unchanged message elements keep their identity, open reasoning sections and
read-aloud/citation controls. Streaming text updates its current element. A
completed answer receives its final citation and speech controls. Older history
loads preserve the scroll position; automatic scrolling follows the answer only
when the reader is already near the bottom.

Portal token notifications request a per-conversation revision update, coalesced
at 200 ms. The response includes message order and changed messages, rather than
the whole transcript. Workspace changes use top-level metadata patches. Audio,
camera, confirmations and downloads retain their separate event paths. Sequence
checks reject responses superseded by newer workspace events.

History pages have an 80-message default, up to 200 when requested explicitly,
and a target of 2 MiB of message content. A single message can exceed the target
up to 8 MiB; a larger message produces an explicit display error. Nothing is
silently truncated. These are display budgets, not new model-context limits.

This reduces DOM rebuilding and transfer volume. It does not eliminate host
snapshot construction, full metadata hashing, or full-state saves for settings
and other infrequent changes. Requesting many earlier pages intentionally grows
the loaded history. Conversation lists and metadata are not paginated yet.

## How saved updates survive a restart

The data folder contains three kinds of JSON checkpoints:

| Location | Contents | When written |
| --- | --- | --- |
| `state.json` | Complete workspace, with `inferint.state/1` and a revision | Existing full-save operations |
| `drafts/<chat-id>.json` | Latest composer text/options/revision, `inferint.draft/1` and checksum | Draft autosave |
| `conversation-checkpoints/<chat-id>.json` | One conversation, runtime proof and its workspace, `inferint.conversation/1` and checksum | Runtime projection before mirror acknowledgement |

All three use the existing atomic temporary-file, fsync and rename writer.
Draft saving no longer rewrites the whole workspace. Runtime projections no
longer rewrite unrelated conversations. The authoritative encrypted runtime
checkpoint and its ownership/acknowledgement protocol remain in place.

At startup, valid conversation updates matching the full checkpoint's revision
are applied first, then newer drafts. A newer full checkpoint takes precedence
over old conversation updates. An unsupported state revision stops loading;
corrupt individual updates are preserved and shown as a recovery notice. Saved
writing replies are still marked interrupted and uncertain actions still need
review. This is not permission to replay a tool operation.

Draft records are limited to 3 MiB; conversation records to 64 MiB. A conversation
write still scales with that conversation's size. Deployment upgrades merge the
durable updates before advancing their full-checkpoint revision; offline
maintenance/proof tools read them without opening a live Store. One latest file
per conversation is retained; stale files are not automatically deleted. These
files can contain
private conversation/draft data and belong inside the same protected data-folder
backup as `state.json` and the existing runtime stores.

Do not copy only `state.json` to transfer the newest unsent draft or in-flight
projection. Preserve the complete data folder, or use the supported backup/export
workflow after completing work. An older Inferint version can read the main JSON
but ignores these update files: rolling back may show an older draft/projection.
Keep the original profile and use a separate rollback copy. Do not delete updates
to force a recovery result.

The Activity log reads newest daily files backwards, stopping at 250 records or
4 MiB of bytes read. Older audit files stay on disk. Partial/invalid records and
an exhausted display budget produce explanatory entries rather than deleting
evidence. The display limit does not change append-only auditing or its fsync.

## Helping a blocked page from a phone or another browser

1. Sign in to the existing full-chat portal using its password.
2. When research needs help, open **Web research** and choose **Help from this
   device** beside the waiting page.
3. Choose **Open the requested page**. Complete sign-in or verification yourself.
4. Return to Inferint and paste the page text, use **Paste from clipboard**, or
   load a plain-text file under 2 MiB. Give the source a useful title.
5. Optionally enable **Keep this source after Inferint restarts**, then choose
   **Share and continue research**.

Readable text is saved as **user-provided evidence**, not independently verified
page content. An empty page, recognized login or verification screen does not
complete the request. The same-page URL is checked by the host. A busy original
conversation keeps the source and offers **Continue original research** when it
can proceed, without uploading the page again.

The continuation is bound to the waiting job, original turn and model/connection
selected when assistance began. A changed conversation or unavailable original
task requires review. A share-only request can save evidence without restarting
an unrelated task. Tickets belong to one authenticated browser, expire within
15 minutes or earlier with the page request, and are revoked by closing the
dialog, sign-out or remote-access revocation. A submitted continuation cannot be
replayed. After a restart or uncertain failure, inspect saved evidence and the
original conversation before resuming explicitly.

The remote flow needs no extension on the phone. It cannot automatically read a
different browser tab or reuse that tab's cookies. Page-text sharing is the
explicit completion signal. The optional desktop extension still offers its
existing watch-and-resume flow on the Inferint computer. Cookies, passwords and
CAPTCHA solutions are not transported by this feature. Clipboard permissions,
website access and physical mobile behavior still depend on the browser/site.

## Verification

Run `node scripts/check-remote-full.cjs` for the isolated source app, portal,
1,000-message pagination/stream/reconnect checks, files, coding and restart.
Run `node scripts/check-web-assistance.cjs` for authenticated portal assistance;
use `--manual` and `--automatic` for the existing desktop helper paths. These
launch real Electron renderers and the actual host/runtime, with simulated model,
page and tunnel responses; they do not publish a public tunnel.

Run `node scripts/benchmark-chat-profile.cjs` for reproducible serialized byte and
work counts. The [recorded measurements](qualification-high-priority-2026-12-03/REPORT.md)
show a 10,000-message fixture's initial portal data at 95,590 bytes, its one-message
update at 2,188 bytes, and a draft write at 303 bytes without rewriting the
11,544,338-byte full checkpoint. These are fixture sizes, not production latency,
memory-use or mobile-network guarantees.
