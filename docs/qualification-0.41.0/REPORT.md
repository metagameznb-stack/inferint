# Inferint 0.41.0 source candidate: private backup repository setup

Date: 2026-11-29. Production remains 0.40.0. No new installer was built or promoted,
no production profile was changed, and no reboot was performed for this increment.

## Delivered

An optional offer appears after environment setup, with **Set up private
repository** and **Not now**. Deferral is remembered; **Backup repository…** in
the sidebar reopens setup. The form reuses browser-based GitHub account selection
and offers new-private or existing-private repository selection.

The creation request is fixed to private visibility. A separate metadata read
checks the repository's exact name/ID, privacy, active state and reported write
permission. A native confirmation precedes creation or destination selection.
Expiring reviews are bound to account/connection generation and local state.
The application stores destination metadata only and reports **No backup yet**.

## Verification

| Check | Result |
| --- | --- |
| Complete Windows backend regression | **973 passed, 0 failed, 0 skipped**, 231.6 seconds |
| Focused GitHub/destination checks | **15 passed**; includes nine new tests for the offer/deferral, forced privacy/fresh verification, rejected repository types, stale reviews, mutation boundaries, ambiguous outcomes, account races, native cancellation and local save failure |
| Real Electron source fixture | Actual main process, preload and renderer: visible offer after environment approval, persisted deferral, manual reopening, cancelled confirmation, public-repository rejection, private creation/verification and explicit No backup yet result |
| Completed form behavior | Subsequent review uses the existing destination; no second creation request |
| Visual/layout check | Finished dialog captured and reviewed; sidebar entry remains inside the visible viewport, with scrolling navigation and wrapped footer |
| Remote mutations during qualification | **Zero actual repositories created**; GitHub transport, credentials and native confirmation responses are simulated |
| Production | Launchers still target 0.40.0; existing release/data/backup remain unchanged |

Final renderer layout and completed-form refinements were rechecked in the actual
source app after the full backend run. Expected public-repository rejection is
retained in the fixture log. Capability-status requests can report unavailable
during fixture teardown; this test does not qualify speech/vision lifecycle.

## Limits and next work

This is repository setup, not a remote backup/restore implementation. No setup
snapshot, skills, conversations, private files, credentials or model weights are
uploaded by it. Privacy/write permission is a last-checked metadata observation,
not evidence of a successful content upload, continuous monitoring or a restore.

New repository creation targets the selected user's personal account. Existing
organization repositories can be selected with the required access. Actual
personal-account/GCM sign-in and live repository creation still need acceptance;
fixture results must not be presented as those operations having occurred.

Next: versioned configuration/skill snapshots, pinned component/model downloads,
optional encrypted personal state, retention and verified remote restore. Future
uploads must freshly verify the destination and actual upload authorization.
The existing offline configured-setup package is unchanged.

Raw logs, screenshots and isolated profiles remain local and are excluded from
GitHub. See [the setup guide](../GITHUB_BACKUP.md) and
[source tests](../../test/backup-destination.test.cjs).
