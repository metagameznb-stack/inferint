# Master prompt: standing instructions

The editable global master prompt introduced in source **0.43.0** is included in
installed **0.50.0**. Backend tests and actual source-app checks cover the editor,
version history, request routing and restore transactions. The model, speech
capture and GitHub responses in those editor/routing checks are simulated; broad
live-model or physical cross-PC qualification is not implied.

## Write standing instructions

1. Open **Master prompt…** in the sidebar.
2. Write the instructions you want the assistant to keep following. Useful
   examples include tone, preferred units, answer format, business context and
   recurring constraints. Do not put passwords or account tokens in this field.
3. Optionally add a short version note, such as “Client support style”.
4. Expand **Effective base prompt** to see the built-in defaults followed by your
   draft instructions. This is a preview: typing alone changes nothing.
5. Select **Save new version**. The saved instructions apply to future requests
   in chat, coding and conversational voice, including requests in existing chats.

The built-in default text remains a separate foundation. The editor changes the
owner's standing instructions, not Inferint's tool/OS permissions. Relevant
hardware observations and workflow-specific instructions can be appended later,
so the preview is the common base rather than every request's complete prompt.
Internal extraction, compression and optimization benchmark workers retain their
specialized prompts. This feature does not provide a per-chat prompt override.

Saves wait until active foreground tasks, inference, native-state operations and
optimization finish. You can keep drafting while work runs; retry Save afterward.
Concurrent edits are rejected instead of overwriting newer instructions. Reload
saved instructions after reviewing the unsaved draft. Closing or loading a version
asks before discarding unsaved edits.

## Read history or roll back

Choose an entry in **Version history**, then **Load selected version into editor**.
This only loads a draft. Inspect the text and select **Save new version** to use it.
Rollback creates a new version referring to the earlier version; it does not erase
the intervening entries. To return to defaults, load **Built-in defaults**, then save.

Each version records an ID, timestamp, text checksum, optional note and rollback
source. The local history is append-only through this editor. It accepts at most
100 versions and 1 MiB of history, with at most 16,000 characters per prompt and
200 characters per version note. A full history blocks further saves/restores
instead of silently deleting old versions. History pruning/import is not included
in this increment; retain a configured deployment export before maintaining a
full history outside the editor.

The settings are stored inside the Inferint data folder's state database. There
is no automatically executed `SOUL.md`, file watcher or model-editable prompt file.

## Saved conversations and native cache

Saved states record the active master prompt text, version identity and checksum
alongside the effective system text. The latest resolved turn also records its
master-prompt identity. These records explain what was in effect without allowing
a restored document to change the global instructions automatically.

Restoring an older conversation keeps the current global prompt. The restore
preview warns when its recorded standing instructions differ. Use Master prompt
history for an explicit rollback. Prompt changes clear saved native-cache routes
and resource/context assessment caches. Native-state compatibility also includes
the current base prompt; an incompatible cache must rebuild from the conversation.
This does not promise identical regenerated output or resumption inside a stream.

## Carry instructions to another PC

**Private GitHub setup backup:** new format-2 snapshots include the active master
prompt text and checksum, not the entire local version history. Inspect it in the
complete upload preview. It is readable to people with repository access.

When you review and confirm restoring such a snapshot, its instructions become a
new local version. Existing local history is retained. Current settings and prompt
are checked again before commit; a failed state save restores their prior in-memory
values and does not mark restore complete. The recovery folder records the previous
prompt history in `before-master-prompt.json`. Older format-1 snapshots do not
contain a master prompt and leave current instructions unchanged. Inferint 0.42
does not support the new format-2 snapshots.

**Configured offline deployment:** the complete validated history and active
selection travel in the setup settings. Prompt text is preserved verbatim when
installation paths and endpoints are rebound on the destination. A compatible
packaged version of Inferint is required to use the editor on that PC.

See [GitHub backups](GITHUB_BACKUP.md), [configured deployment](CONFIGURED_DEPLOYMENT.md)
and [saved states](SESSION_STATES.md).

## How the implementation fits together

- `src/master-prompt.cjs` validates version history and portable profiles, creates
  revisions, checks stale edits and commits changes through the atomic state save.
- `src/master-prompt-desktop.cjs` exposes editor operations through the existing
  sender-checked desktop boundary. It grants no model tools for editing prompts.
- `src/prompts.cjs` joins built-in defaults and active owner instructions.
- `src/main.cjs` supplies that prompt to conversational execution, records its
  identity, and clears affected caches when it changes.
- `src/renderer/master-prompt.js` keeps drafts separate from active settings,
  displays the effective base and loads older versions for explicit saving.
- Session, GitHub backup and deployment modules preserve the prompt with their
  respective restore rules. Ordinary retrieved content remains separate evidence.

See the [source-change record](qualification-0.43.0/REPORT.md) for the exact
verification scope and what remains unverified.
