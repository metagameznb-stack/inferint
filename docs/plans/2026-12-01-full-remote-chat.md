# Full remote chat client

User correction: the portal must follow the harness's primary model and expose
the same chat workflows, not maintain a separate text-only product.

Implementation contract:

1. Serve the existing chat renderer through a browser bridge. Reuse the same
   host action handlers, runtime, routing, capability checks, planning and tools.
2. Persist primary model selection and share it across desktop/browser clients.
3. A locally reviewed full-chat grant covers conversations, files, voice, vision,
   browsing, co-work and coding. Existing text-only grants remain restricted;
   upgrading requires a new password and explicit exposure review.
4. Native chat confirmations/file pickers become session-bound browser prompts.
   Uploads stream to bounded host staging; downloads use authorized opaque IDs.
5. Use browser microphone/camera permissions. Screen sharing requires a fresh
   browser chooser; native host co-work remains separately labelled and reviewed.
6. Forward runtime events and audio to the controlling browser. One full browser
   controls interactive devices at a time; reconnects do not replay actions.
7. Typed remote action allowlist excludes tunnel/startup/backup/installer
   administration. Reuse existing chat approval paths instead of forwarding IPC
   or exposing arbitrary filesystem/network/shell endpoints.
8. Test the real browser bridge, uploads/downloads, approvals, request deduplication,
   model routing and workflow contracts. Distinguish fixtures from live hardware
   and real Internet Funnel qualification. Keep M4 and production unchanged.
