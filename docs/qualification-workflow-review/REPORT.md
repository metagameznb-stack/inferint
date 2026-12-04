# Workflow review: source qualification

Completed 2026-12-03. **1,426 source tests passed**, zero failures, cancellations,
skips or todo. Focused model-selection/help/remote tests passed **37 cases**,
including save-failure rollback, a full receipt budget, stale draft rejection,
RPC contract coverage, native label lookup and modal help placement.

Source SHA-256: `51aef35763b489cc7a07c5cdfd1ff8ce2556d21c8c64d0cb57d8398efffa0c37`.

The actual isolated source app passed its desktop and authenticated full-portal
journey and restart. Desktop restore synchronized the primary; remote restore
could not change it. Both interfaces placed modal-control help inside the modal.
Existing chat, uploaded/downloaded files, real fixture command checks, coding
approval and saved-help preference workflows also passed.

The model and tunnel were controlled fixtures. The UI driver explicitly delivers
focusin to hidden test windows. These checks are not real model-loading, physical
phone, public Funnel, independent-PC or production acceptance.

The help observer experiment reduced range-description reads from 200 to 100 for
100 synthetic controls. It does not measure a whole-application speedup. See
help-work.json.

Installed 0.54.3 remains unchanged. No production-profile launch, package/launcher
promotion, reboot, startup-policy change, public tunnel or GitHub push occurred.

[Findings, repairs and prioritized remaining work](../WORKFLOW_REVIEW_2026-12-03.md).
