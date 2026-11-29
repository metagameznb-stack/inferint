# Inferint 0.42.0 source candidate: private setup snapshots

Date: 2026-11-29. Production remains 0.40.0. No installer was built or promoted,
production profile changed, reboot initiated, or actual GitHub snapshot uploaded
by qualification. This is a bounded setup-profile increment, not complete remote
environment installation or personal-state backup.

## Delivered behavior

The **Backup and restore…** sidebar entry retains optional private repository
onboarding and adds setup capture, selected registered instruction-only skills,
full previews, native confirmation, append-only upload, exact remote readback,
snapshot listing and reviewed restore. Resource policy is applied while idle;
skills, generation presets and connection references become review files without
activation or server launch. Credentials, model weights and personal-state data
are excluded by typed construction rather than serializing the state database.

Unconfirmed writes leave a durable pending record. Read-only reconciliation can
prove the upload after a timeout/restart, without a second PUT. Explicitly clearing
the warning does not remove remote data. Account, repository and local-review
changes invalidate stale operations. Pending attempts block repository changes.

Restores use new generated folders, reject linked ancestors, verify every output
file, retain the previous resource policy, and atomically save policy/completion
metadata. Failed local persistence retains the previous policy and does not claim
a completed restore. Resource assessment caches are invalidated after success.

## Verification

| Check | Result |
| --- | --- |
| Final complete Windows backend regression | 989 passed, 0 failed, 0 skipped; 232.9 seconds |
| Final backup-specific regression | 25 passed, 0 failed, 0 skipped; includes 16 new snapshot tests and nine destination tests |
| Actual source Electron journey | Real main/preload/renderer; separate test profile; GitHub transport, credentials and native choices simulated |
| UI path | Environment offer, Not now, reopen, native cancellation, public rejection, private creation, complete preview, upload cancellation, verified upload, list, restore preview, restore cancellation and successful policy restore |
| Durability | New Store reads verified backup and restore records; interrupted-upload record survives restart and verifies without another PUT |
| Negative cases | Unknown/executable fields, credentials in endpoints, unsafe resource floors, corrupt payload/blob checksums, invalid IDs, oversized input/response, changed skills, stale tickets, account/privacy/identity changes, full repository and overlapping operations rejected |
| Local restore failure | Active work, changed policy, linked recovery folder and persistence failure blocked without claiming completion |
| Visual review | Final upload preview and completed dialog captured and inspected; full preview, actions and sidebar entry fit the scrollable interface |
| Actual remote mutations during tests | Zero actual repositories created and zero actual user snapshots uploaded |

Final complete regression result is recorded in `tests-final.log`; focused results
are in `backup-final.log`. Final UI logs use `ui-final.log` and `ui-final-error.log`.
Raw evidence/test profiles are local and excluded from source control. The app
fixture intentionally triggers public-repository rejection. Capability/speech
stop requests can report unavailable during teardown; this does not qualify
speech/vision lifecycle.

## Scope limits and follow-up

Snapshots are readable JSON in a private repository, at most 512 KiB, 32 skills
and 200 snapshots per repository. The list shows the newest 50 and total count.
There is no retention deletion, scheduling, encrypted personal-state transfer,
component/model download or automatic installation/activation. Privacy is
last-checked, not continuously guaranteed. Checksums establish integrity rather
than trust in repository contributors.

Live personal-account GCM/Contents access, protected-branch behavior and physical
cross-PC qualification remain acceptance work. This source fixture does not
represent live GitHub acceptance or a packaged 0.42 installer. Full offline
configured deployment remains available. See [the guide](../GITHUB_BACKUP.md).
