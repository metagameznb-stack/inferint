# Layer 1: private Windows workspace permissions

Status: **prepared; production ACL repair has not been applied**. Updated 2026-11-20 (Halifax).

The existing normal Inferint 0.35.0 process is still open. The active-app guard refused to proceed. The desktop automation runtime failed before initialization with `failed to write kernel assets: The system cannot find the path specified. (os error 3)`, including after reset. Close the app normally before continuing; do not force-stop it or replace the profile.

## Scope and receipts

The fixed permission boundary is `E:\agent\inferint`. Parent directories, external projects and external/shared models are excluded. The initial read-only inventory found 17,908 directories, 57,433 files and no reparse points. Many existing objects have protected, explicit broad permissions; changing the root alone is insufficient.

`original-dacls.txt` is the initial icacls snapshot: 75,346 records, UTF-16LE without a BOM. It remains a preliminary snapshot because the app was running. A final native snapshot must be taken after normal exit and immediately before applying.

The tool preserves owner/group and specific non-broad grants, removes broad Allow rules for Everyone, Authenticated Users and Users, and grants the existing owner, SYSTEM and Administrators full access. It never changes owners, groups, SACLs or file contents. It rejects reparse points, multiply-linked files, unexpected owners, changed file identities and unsupported ACE types. Repair operates through inspected handles; implicit child propagation is disabled and children are processed individually. Production qualification must still confirm worker grants and inheritance behavior.

`scripts/security/workspace-acl.ps1` has a fixed workspace scope, an app-exit guard, a SHA256-bound snapshot, parent delete-child checks, automatic rollback on application/verification failure, and separate structural and Windows Authz access checks. The unrelated-user Authz context uses a synthetic SID with Everyone, Authenticated Users, Users and Interactive groups; it does not create a user account. This is effective-permission evaluation, not a separate-account login test.

## Fixture verification completed

Repeated disposable fixtures under `.cache/security-acl-fixtures` passed:

- Broad permissions reproduced, then removed; independent Authz positive/negative controls passed.
- Normal-owner full access and actual read/write remained available.
- Specific Chromium capability grant remained present; file bytes were unchanged.
- Rollback restored every original ACE, owner, group and protection flag.
- Hardlinks and junctions were refused without changing their targets.

Latest receipt: `.cache/security-acl-fixtures/latest.json`. Per-file original and applied descriptors are retained beside the fixture.

Windows can normalize the AI/AR inheritance bookkeeping bits during restoration. Rollback comparison ignores only those documented bookkeeping bits and still requires original ACE order/content, owner, group and DACL protection to match. See [Microsoft's inheritance documentation](https://learn.microsoft.com/en-us/windows/win32/secauthz/automatic-propagation-of-inheritable-aces) and [SetSecurityInfo](https://learn.microsoft.com/en-us/windows/win32/api/aclapi/nf-aclapi-setsecurityinfo).

## Remaining execution gates

1. Close Inferint normally and confirm no active work. Capture `profile-proof.cjs before` again and run `check-profile-key.ps1 -Phase before`; the latter reads existing protected keys without generating or printing keys.
2. Run Windows PowerShell 5.1 `workspace-acl.ps1 -Action Snapshot`. Review owner counts, specific grants, parent descriptors and link/identity checks. Do not create additional workspace files between the final snapshot and Apply; receipt paths are pre-created by the script.
3. Run `workspace-acl.ps1 -Action Apply -SnapshotHash <reviewed digest>`. Its first gate compares the live tree to the snapshot. On any application or verification failure it restores original ACLs and verifies the saved access rules.
4. Repeat `workspace-acl.ps1 -Action Verify` in a fresh process. Confirm zero broad grants and unrelated-user access, full normal-owner access, preserved specific worker grants, unchanged owners/groups and unchanged parent descriptors.
5. Run the native security/AppContainer checks, full regression suite, packaged vision/speech, Co-work, visual voice, motion, long-video and isolated real-model coexistence qualifications. Verify normal-owner protected-key access and unchanged history, runner, key-envelope and installed executable/ASAR hashes. Physical-device and Linux qualification remain separate.
6. Reopen the normal app and inspect readiness. Do not begin Layer 2 before the production permission and functional gates pass.

Manual rollback, if needed after later functional qualification, uses Windows PowerShell 5.1 `workspace-acl.ps1 -Action Restore -SnapshotHash <original reviewed digest>` with Inferint closed. Keep the snapshot and digest receipt intact.
