# Interface usability and help: source qualification

Completed 2026-12-03. **1,417 source regressions passed**, zero failures,
cancellations, skips or todo. The focused help/settings/speech/model-picker run
passed **24 tests**. Source SHA-256: `6292e49c5a5f9603d605ab51c78c9921b07e422395e32c7dca51a876400b3cdf`.

## Implemented

A shared local preference controls the new interface tooltips and existing
server-setting help. The on/off button is visible during setup and above New
conversation. Keyboard focus and hover show explanations; panel question buttons
open a scrollable control guide usable by keyboard or touch. Escape dismisses
help. Existing descriptions are preserved, native duplicate titles are suppressed,
and dynamically rebuilt controls are observed without a self-triggering timer.

The copy review covers navigation, connection setup, speech, conversation memory,
server controls, tools, saved knowledge, search indexing and recovery headings.
Common controls use plainer names; exact server flags, IDs, syntax and diagnostic
evidence remain intact. The primary model remains desktop-only.

## Actual UI coverage

The real source-app desktop and authenticated full portal passed their existing
file, chat, coding approval, actual fixture-command verification and restart
journeys with the help system enabled/disabled as tested.

- Desktop initial audit: **355/355 controls**, 37 panel help buttons.
- Portal initial audit: **298/298 controls**, 34 panel help buttons.
- All **12 views** had zero missing help entries. Those view snapshots also had
  zero last-resort context-only descriptions; label/type/action guidance and
  existing setting definitions cover controls beyond the named catalog.
- Focus-event tooltips, accessible descriptions, Escape dismissal, panel guides,
  disabled/dynamic fields, numeric ranges, cloned panels and blocked storage passed.
- Desktop preference survived app restart. Portal preference survived reload.
  A fresh private test-browser partition correctly started with the default on.
- Desktop model selection preserved the conversation and draft. The portal
  reflected it and rejected a remote model-selection request.

The panel-guide image was visually inspected for readable text and layout.
Captured images are diagnostic artifacts, not physical-device acceptance. Hidden
Electron windows do not reliably emit native focusin on programmatic focus, so
the driver delivers that event while checking the real delay, popup and ARIA
state. The tests do not establish complete accessibility compliance or real
phone touch behavior. The model and Tailscale endpoints were local fixtures.

Earlier attempts exposed and corrected an observer feedback loop and inert help
buttons after cloning. Qualification setup was adjusted to close a preceding
dialog, target approval buttons independently of added help buttons, and respect
fresh private-browser storage. These earlier logs remain local; final receipts
above record the accepted run.

## Deployment and maintenance

Installed production remains **0.54.3**. This source follow-up and the prior
model-switching follow-up await a separately qualified app update. No production
profile launch, release promotion, reboot, startup-policy change, public tunnel
or GitHub push occurred.

Descriptions use the fixed UI catalog, known server-setting definitions, existing
help and typed/labelled fallbacks. Native operating-system dialogs keep their own
help. New server-specific meanings still need documented definitions; help does
not infer supported features or bypass permission checks.

[User guide](../INTERFACE_HELP.md).
