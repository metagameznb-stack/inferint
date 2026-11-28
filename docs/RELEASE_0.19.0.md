# Inferint 0.19.0 — Git task workspaces and optional GitHub setup

Coding setup now offers optional GitHub browser sign-in through installed Git Credential Manager, account selection, paginated repository browsing and cloning into a user-chosen new folder. Existing local projects do not require GitHub. Disconnect removes Inferint's selected account; it does not delete credentials shared with other applications in the OS credential store. A restored connection verifies the credential's GitHub identity before browsing.

Choose **Create separate Git task worktree** to run a task on its own branch from the repository's committed HEAD. Existing uncommitted edits stay in the original checkout and are excluded from that starting point. Command approval is renewed for the task folder. Scoped-account users must also grant access to that folder; Inferint does not silently expand permissions or change execution identity.

After verification, **Review Git task changes** shows the diff, acceptance evidence and conflicts. The user can request revisions, discard the managed task folder or accept and stage the patch in the original checkout. Acceptance requires a clean original checkout on the original branch/commit and verification matching the current task source. It creates no commit, push or pull request. Undo refuses to overwrite subsequent edits. Discard marks the task cancelled rather than reporting successful completion.

Git operations use native Windows process supervision, bounded output, disabled repository hooks and external filters. Patches are prepared from handle-checked changed-file snapshots with a private index, preserving the task's index. Review records, patches and original-byte backups remain local. Uncertain prepare/apply/undo/discard outcomes raise task attention and require user reconciliation; Inferint checks the selected outcome without replaying the operation.

## Qualification and limits

The release evidence is recorded under `qualification-0.19.0`: the full regression log, source/archive integrity, packaged Git review workflow, existing coding setup/composer flow, durable task reply/restart checks and deployment receipt.

GitHub authentication and clone selection are simulated in the packaged UI fixture. Local Git worktree creation, file edits, native verification, dirty-checkout protection, staged acceptance, undo and discard are real. Unit tests cover credential handling, identity matching, disconnect races and clone configuration. No user's GitHub account was connected, no credentials were supplied and no remote repository was modified during qualification. Live browser sign-in requires the user's action in Inferint; it is not certified by the simulated test.

This release supports regular-file Git task repositories with an attached, committed HEAD. Repositories containing symlinks or submodules need local/manual Git review. Ignored files stay in the task folder and are excluded from the patch. Large reviews fail closed at the native output limit (1 MiB); displayed diffs are limited to 200,000 characters, with a visible truncation notice. Review storage is bounded and can require the user to archive retained backups. Changes to branch identity, approved source or original checkout invalidate review.

Git worktrees are not an OS sandbox. The established current-user command default and optional scoped-account/isolation limitations still apply. This focused release does not claim a new multi-hour real-model endurance run or scoped-account lifecycle certification.

Primary references: [Git worktree](https://git-scm.com/docs/git-worktree), [Git apply](https://git-scm.com/docs/git-apply.html), [Git Credential Manager usage](https://github.com/git-ecosystem/git-credential-manager/blob/main/docs/usage.md), [GitHub repository API](https://docs.github.com/en/rest/repos/repos).
