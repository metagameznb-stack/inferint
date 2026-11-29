# Private GitHub backup repository

Repository setup is implemented in the **0.41.0 source candidate**. The installed
production release remains 0.40.0. This increment selects a destination; it does
not upload or restore setup snapshots, conversations, files or model weights.

## Set up the destination

After an environment is approved, Inferint offers **Set up private repository**
and **Not now**. The offer does not block chat. Choosing Not now is remembered;
open **Backup repository…** in the sidebar whenever you want to return.

1. Sign in through the existing Git Credential Manager browser flow and select
   your GitHub account. Signing into the Codex sidebar does not automatically
   connect that account inside Inferint.
2. Choose **Create a private repository**, normally named `inferint-backup`, or
   **Use an existing private repository** and enter `owner/repository`.
3. Select **Review repository setup**, inspect the repository/account in the
   native confirmation, then confirm or cancel.
4. Inferint checks the exact repository identity, private visibility, active
   status and GitHub's reported write permission before saving the destination.

New repositories are created in the selected user's personal account. An existing
organization repository can be selected when the account has access. Creation
always requests private visibility; there is no public-backup option. Existing
repositories are never converted, overwritten or deleted by setup.

## Understand the result

The result says **No backup has been uploaded yet**. A private destination alone
does not establish that any data is protected. Only account/repository metadata
and its verification time are saved locally. GitHub tokens remain outside the
saved setup and renderer status; sign-in uses the existing credential integration.

Repository privacy can change later. The recorded result is a last-checked fact,
not continuous monitoring. The future upload path must recheck repository identity,
visibility and actual upload authorization before sending any snapshot.

If creation times out, inspect GitHub before retrying: the repository might exist
even though Inferint could not confirm the response. Select it through the
existing-repository path. Setup does not automatically repeat creation or invent
a different repository name. If the name already exists, choose the existing
private repository or use a new name.

Public/internal, archived, disabled, mismatched or non-writable repositories are
rejected. Account changes and expired reviews require a fresh review. Cancelling
the native confirmation makes no creation request.

## Next backup increments

The planned online path is a small versioned setup profile, pinned downloads for
reproducible app/server/model components, and optional encrypted personal-state
snapshots with a portable recovery key. Upload, retention, restore and an actual
restore-verification result remain to be implemented. The existing full offline
[configured export](CONFIGURED_DEPLOYMENT.md) remains available.

## Implementation and verification

- [`backup/destination.cjs`](../src/backup/destination.cjs) owns local metadata,
  expiring account-bound reviews, deferral and setup transactions.
- [`backup/desktop.cjs`](../src/backup/desktop.cjs) joins the native confirmation to
  the existing sender-checked IPC boundary.
- [`repositories/github.cjs`](../src/repositories/github.cjs) limits the new write
  operation to private repository creation and performs a separate metadata read.
- [`renderer/backup-panel.js`](../src/renderer/backup-panel.js) owns the optional
  offer, account selection, repository form and explicit No backup yet result.
- [`backup-destination.test.cjs`](../test/backup-destination.test.cjs) checks privacy,
  mutation boundaries, cancellation, account races, ambiguous outcomes and save failures.
- [`backup-app.cjs`](../test/backup-app.cjs) exercises the real main/preload/renderer
  with fixture GitHub responses and native confirmation choices. No actual GitHub
  repository is created by that fixture.

The API follows GitHub's documented authenticated-user repository creation
endpoint, explicitly supplying `private: true` rather than relying on its default.
[GitHub REST documentation](https://docs.github.com/en/rest/repos/repos#create-a-repository-for-the-authenticated-user).
