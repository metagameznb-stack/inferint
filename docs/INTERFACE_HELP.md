# Easier labels and interface help

This source update adds shared help across Inferint's desktop and full browser
workspace. Installed production remains 0.54.3 until a qualified app update is
promoted.

## Turn tooltips on or off

Use **Tooltips: on/off**, above **New conversation**. The same choice is available
during first-time setup. Help starts on by default.

Your choice is saved on this desktop or in this browser. Desktop restart and
browser page reload retain it. A new private browsing session, cleared browser
data or blocked storage may reset the preference. Each remote browser has its
own choice; changing it does not change another person's browser.

Turning help off hides both the new panel help and the existing server-setting
help. Warnings, validation errors and permission reviews remain visible.

## Get help with a control or screen

- Hover over a control, or focus it with the keyboard, to see an explanation.
- Use the **?** beside a panel heading for a scrollable guide to that panel's
  controls. This also works on touch screens and explains unavailable controls.
- **F1** opens the panel guide for a focused control where a panel is available.
- **Escape** dismisses a tooltip. Panel guides also have **Close help**. Existing
  Escape behavior, such as stopping voice, still applies.
- Sliders and number fields include their allowed range and step when reported.
  Supported server settings retain their more detailed setting-specific help.

Help does not change a value, approve an action, start a model or send information
to an AI service. Browser/operating-system dialogs retain their own native help.

## Clearer words in familiar places

The main navigation and common labels use simpler wording:

| Earlier wording | Current wording |
| --- | --- |
| Prompt | Chat |
| Managed runners | Model servers |
| Capabilities | Tools & features |
| Co-work | Visual help |
| Vision | Images & reading |
| Speech | Voice & audio |
| Compact context | Summarize chat |
| Warm speech models | Prepare speech |
| API base URL | Server address |
| Native startup environment | Additional startup variables (advanced) |
| Concurrent inference slots | Requests handled at once |
| Context allocation | Conversation space |

Technical identifiers, model names, startup syntax and diagnostic evidence keep
their exact meaning. Advanced instructions explain required formats rather than
silently changing what a server expects. The desktop-only model-selection rule
and existing permission checks are retained.

## How coverage is maintained

`renderer/ui-help.js` contains the interface descriptions and plain-language
setting names. `renderer/ui-tooltips.js` attaches help to existing controls and
observes newly created cards, dialogs and widgets. It uses existing server-setting
definitions where available, followed by named control descriptions, existing
help, action descriptions and label/type/range guidance. Unknown server behavior
is not inferred from a slider or model listing.

`renderer/setting-tooltips.js` shares the same on/off preference. Help popups use
`aria-describedby`, keep focus on the control and support Escape. Panel guides
use a separate dialog with a close button. The accessibility design follows the
[W3C tooltip guidance](https://www.w3.org/WAI/ARIA/apg/patterns/tooltip/); this is
not a claim of complete accessibility certification.

When adding a custom widget, give it a clear label and meaningful help through
the catalog or `data-help`. Keep warnings in the normal interface, not only in a
tooltip. Use the existing setting definitions for server-specific limits.

The source qualification report records coverage across all twelve views,
dynamic and disabled controls, saved preferences, desktop/portal workflows and
the remaining physical-device acceptance limits.
