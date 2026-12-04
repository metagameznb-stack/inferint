# Desktop-only model switching source qualification

Completed 2026-12-03. **1,410 source tests passed**, zero failures, cancellations,
skips or todo. The focused model/portal/voice renderer run passed 26 tests.
Source SHA-256: `ceacc4e8d7261a94e5ae73d8539cf778b3c0d89cebe5f4ded0bd651bf50fe1d6`.

The desktop model selector now updates the selected conversation instead of
clearing it. Messages, drafts, attachments and project identity are retained.
Voice is stopped before a change; it requires an explicit restart. Selection
shows progress and completion, prevents duplicate sends/choices during the
change, and reports errors. Runtime/project/native-state ownership is checked
before changing and again after voice shutdown. The changed chat's native slot
route is cleared and its context is marked for rebuilding.

The portal retains disabled model/server controls. Its authenticated RPC catalog
rejects primary-select, including forged requests. It continues to follow the
primary model chosen on the desktop. Speech/vision/embedding defaults are separate.

## Actual source-app journey

The real desktop renderer selected another model on a conversation that already
contained a tool-enabled exchange and an uploaded source. The chat ID, message
count and unsent draft were preserved. The authenticated browser reflected the
desktop selection, and an attempted browser RPC swap was rejected. Restart passed
without replaying model calls. Other existing portal file/coding checks passed
in the same journey. See source-browser.json for receipt hashes and scope.

The model and Tailscale endpoints were controlled local fixtures. This proves UI,
persistence and transport behavior; it does not benchmark real model weight
loading, resource pressure, a public Funnel or physical phones. No new model
loader or universal CLI weight-swap operation was added. Cold load latency and
backend compatibility remain properties of the connected server.

The initial browser-driver attempt targeted the picker before runtime cleanup
finished and was blocked; the corrected journey waits for the enabled desktop
picker. A portal-editable draft was superseded when the user clarified that
selection must remain desktop-only. Earlier logs remain local and are not final
qualification evidence.

## Deployment

Installed production remains **0.54.3**. No packaged release, launcher promotion,
production-profile launch, reboot, startup-policy change, public tunnel or
GitHub push occurred in this follow-up. This source change needs a separately
qualified application update before it is available in that installation.

[Usage and loading limits](../MODEL_SWITCHING.md).
