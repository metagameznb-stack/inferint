# Private GitHub setup backups

**Current source candidate: 0.43.0. Installed production remains 0.40.0.** The
0.42.0 backup flow is extended with master-prompt portability in 0.43.0. Backend
and actual source-app checks exercise that extension with simulated GitHub
responses. See [its scope](MASTER_PROMPT.md). This feature
saves a small, versioned setup profile to a private GitHub repository and verifies
the uploaded bytes. It is an incremental alternative to moving a full deployment
archive. It does not yet recreate an installed environment on another PC.

## Choose a private repository

After environment approval, Inferint offers **Set up private repository** and
**Not now**. The offer does not block chat. Not now is remembered. Open
**Backup and restore…** in the sidebar to return later.

1. Sign in using Git Credential Manager's browser flow and select your account.
   The account connected in Codex's sidebar is separate from Inferint's connection.
2. Choose **Create a private repository**, normally `inferint-backup`, or select
   **Use an existing private repository** and enter `owner/repository`.
3. Select **Review repository setup** and confirm the exact destination in the
   native confirmation. Cancel makes no creation request.
4. Inferint verifies the repository identity, private visibility, active status
   and GitHub's reported write permission before saving the destination locally.

Creation always requests private visibility in the selected user's account. An
existing organization repository can be used when the account has access. Setup
does not convert, overwrite or delete existing repositories. A selected repository
alone is not a backup: the interface says **No backup has been uploaded yet**.

## What goes into a snapshot

| Data | Saved | Restored behavior |
| --- | --- | --- |
| Resource safety policy | Reserve fraction, RAM/GPU floors, observation age and growth allowance | Applied while Inferint is idle; platform safety floors remain enforced |
| Master prompt | Active standing instructions and checksum, not local version history | Appended as a new active version while idle; existing local history retained |
| Connection references, optional | Endpoint, server kind and model identifiers | New reference JSON file for review; connections are not created automatically |
| Generation presets, optional | Recognized numeric generation overrides, such as temperature and output limit | New JSON file for review; live server settings are not changed |
| Selected registered instruction-only skills | Name, description and instructions | New manifest and readable `SKILL.md` files; inactive until reviewed and imported |
| Snapshot metadata | Name, ID, app version, time and checksums | Records which snapshot was recovered |

Skills are selected individually, with none selected by default. HTTP/MCP
connectors and executable tools are not exported. An unreadable capability is
reported as omitted; a selected skill that changes or disappears invalidates
the review. Endpoint URLs containing embedded credentials or query strings are
rejected rather than exported. Unsupported generation fields are excluded.

Conversations, attachments, memory databases, credentials, native KV state,
permissions, server launch commands, machine approval records, model weights and
installed applications are outside this snapshot type. Text inside a selected
skill or master prompt can contain private information: inspect the full preview before upload.
Private-repository access grants access to this readable JSON; it is not a
separately encrypted personal-state backup.

## Save and verify a backup

1. Open **Backup and restore…** after selecting the destination.
2. Give the backup a name, choose whether to include connection references and
   generation presets, and select any instruction-only skills.
3. Select **Review new backup**. Read the complete JSON and destination shown in
   the preview. Nothing has been sent to GitHub at this point.
4. Select **Upload reviewed backup…** and confirm in the native dialog.
5. Wait for **Uploaded and read back successfully**. Only this result establishes
   a verified upload of the exact reviewed bytes.

Each snapshot is a new file under
`inferint-backups/v1/snapshots/<timestamp>-<uuid>.json` on the repository's default
branch. Inferint never supplies an existing-file SHA to overwrite a snapshot and
does not delete old snapshots. Snapshot files are at most 512 KiB, with at most
32 skills, 128 connection references and 128 generation presets. Each reference
can list at most 256 model identifiers. The current repository limit is 200
snapshots; choose another private repository when full. The list shows the latest
50 and the total count. There is no automatic retention or scheduled backup yet.

Reviews expire after five minutes. Changing the account, destination, captured
settings or selected skill contents requires another review. Changing selection
in the form discards the visible review.

## Handle interrupted or uncertain uploads

Before sending a snapshot, Inferint durably records a pending-upload identity and
checksum. A timeout, app crash or failed response does not trigger an automatic
upload retry. Inferint first attempts a read-only reconciliation of that exact file.

If it cannot establish the result, the upload remains **unverified**, including
after an app restart. Use **Verify pending upload** to read and check the file
without writing it again. An earlier verified backup remains historical evidence;
it does not mean the pending snapshot was saved.

If the file is missing or access cannot be recovered, inspect GitHub, then use
**Clear unverified attempt…**. Confirmation clears only the local warning; it
does not remove remote data. A new backup may then be reviewed. Resolve the pending
attempt before changing repositories. Reconnect its account if account selection
changed. Missing data is never presented as a verified backup.

If repository creation itself times out, inspect GitHub before creating again:
the repository might exist. Select it through the existing-repository option.

## Restore a saved setup

1. On the destination PC, run Inferint and connect the GitHub account that can
   access the same private repository. Select it as the backup destination.
2. Select **Refresh saved backups**, then **Review restore** beside a snapshot.
3. Inspect the complete snapshot, current resource policy and exact effects.
   The snapshot is fetched and validated now; this preview changes no settings.
4. Finish active chats, tool tasks and optimization. Select **Restore reviewed
   setup…**, then confirm. Cancel leaves resource settings unchanged.
5. Inferint verifies and writes the recovered files into a new local folder,
   applies the reviewed resource policy and master prompt when present, saves the completion record and clears
   cached resource assessments. Use **Open recovered files** to inspect the result.

Recovery folders live under the Inferint data folder at
`backup-restores/<restore-id>/`. They contain the original snapshot, previous
resource policy, connection references, generation presets, selected skill
manifests and `SKILL.md` files, a README, and a restore report. Every recovered
file has a recorded SHA-256 checksum. Paths are generated locally; snapshot text
cannot choose paths or overwrite existing files. Linked recovery folders are
rejected. No server is launched and no conversation or tool action is replayed.

New format-2 snapshots include the active master prompt. This reader also accepts
older format-1 snapshots, leaving current instructions unchanged. Version 0.42
cannot read format 2. GitHub restore appends a prompt version; the full local
history travels only in configured offline deployment. Recovery folders include
`before-master-prompt.json` when restoring instructions.

The interface distinguishes **settings applied** from **files saved for
review**. It does not claim that inactive skills or reference files were activated.
Reinspect hardware resources before using a recovered tuning preset on another PC.

If local persistence fails, the previous in-memory policy and master prompt are retained and the
restore is not marked complete. Recovered files may remain for inspection, along
with `before-resource-policy.json`. A `.pending` folder indicates incomplete local
file staging. A folder alone does not prove that resource settings were applied;
check the recorded last-restore status.

## Privacy, integrity and access

Repository identity, account and private visibility are rechecked before each
snapshot data request and after readback. Public/internal, archived, disabled,
recreated or non-writable repositories are rejected. Actual Contents API access
is required in addition to reported write permission. A protected branch or
insufficient token permission can still prevent upload.

Repository owners can change visibility concurrently or later. Privacy checks
and verified-upload timestamps describe what was checked then, not continuous
protection. Anyone able to write to the repository can supply new instructions;
checksums establish integrity, not trust in their author. Review recovered content
before using it. Credentials stay in the existing credential integration and are
not included in snapshot previews or status.

The client uses fixed GitHub API routes, does not follow redirects or download
URLs, bounds response sizes, validates the snapshot schema, checks its SHA-256
payload checksum and Git blob identity, and compares upload readback with the
exact reviewed byte checksum. Malformed, oversized and incompatible data fail
without applying resource settings.

## What remains on the roadmap

Pinned component/model downloads, automatic installation, applying reviewed
server profiles, activating reviewed skills, encrypted personal-state backups,
portable recovery keys, scheduled backups and retention remain separate work.
For a full current deployment package, use the existing
[configured offline export](CONFIGURED_DEPLOYMENT.md).

## Implementation and evidence

- `src/backup/destination.cjs`: optional onboarding, repository identity and local destination metadata.
- `src/backup/profile.cjs`: typed capture, bounded validation and snapshot checksums.
- `src/backup/github-transport.cjs`: fixed-namespace append-only writes and immutable blob reads.
- `src/backup/snapshots.cjs`: account-bound reviews, pending-write reconciliation and local restore transaction.
- `src/backup/desktop.cjs`: sender-checked actions and native confirmations.
- `src/renderer/backup-panel.js` and `backup-snapshots.js`: setup, selection, complete previews and honest status.
- `test/backup-snapshots.test.cjs`: transfer/restore, negative cases, interrupted writes and persistence failures.
- `test/backup-app.cjs`: actual source main/preload/renderer journey with simulated GitHub transport and native choices; no actual repository or user upload.

See [0.42 qualification](qualification-0.42.0/REPORT.md). The implementation follows
GitHub's [repository creation](https://docs.github.com/en/rest/repos/repos#create-a-repository-for-the-authenticated-user),
[file contents](https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents)
and [Git blob](https://docs.github.com/en/rest/git/blobs#get-a-blob) APIs. The
512-KiB and 200-snapshot budgets are Inferint's limits, below GitHub's documented
file/directory limits.
