# Avatar controls and temporary model handoff

Scope: optional chat-avatar selection, static pictures, documented PNG/JSON
imports, and an optional local Klein generator. Installed production is not
updated by this source change.

The player has three primary layouts: a frame beside the prompt, a separate
resizable native window, and an aspect-preserving background inside the message
field. Sharp/smooth scaling reuses existing pixels. The detached renderer has an
avatar-only read bridge, denies navigation and general harness actions, persists
window dimensions and follows the main app's lifecycle. Named state updates are
forwarded even when the main chat is hidden; each player stops its own hidden
frame timer.

The display library is independent of all inference dependencies. Bundle original
starter assets, retain imported sheets, and normalize an ordinary PNG/JPEG into a
single-frame static asset. A static asset schedules no animation timer. Publish
the structural JSON schema, a complete example and the additional image/grid
constraints enforced at import.

The optional generator owns a pinned native stable-diffusion.cpp installation
and pinned Klein Q4_0, Qwen3-4B Q4_K_M and VAE files. Downloads are an explicit
setup action. CPU and individually discovered Vulkan devices are choices; live
RAM/GPU budgets determine admission. Missing or unknown observations remain
visible. Existing configured ComfyUI workflows remain available separately.

Generation uses one styled reference anchor and model-generated facial variants.
It assembles accepted-size decoded frames without painting eyes or mouths.
Technical validation establishes image/manifest validity; artistic review remains
visible in the preview. No generated sheet replaces an existing avatar on failure.

A durable handoff coordinator blocks new conflicting requests, waits for current
work to reach an idle boundary, checkpoints affected conversations and optional
verified native cache, then releases only approved native instances or owned
managed processes when resource headroom is insufficient. Recheck resources
after every release; do not assume a file size equals freed VRAM. No authority is
inferred from discovery. Uncontrollable conflicts require a different backend or
manual release.

Record intent before every release and restore. Always stop/wait for the owned
generation child before restoring inference models, including cancellation and
errors. Restore exact captured configuration, verify readiness, then restore
compatible native context or mark context for reconstruction from saved history.
Never replay tools, discard partial messages or silently substitute models.
Interrupted handoffs survive restart and expose an explicit retry/recovery action;
changed ownership, uncertain generation-process exit or failed restore stays
visible and blocks affected model use until reconciled.

Existing optimization, configuration, session and server-setup work must settle
before handoff. New conflicting inference, settings, lifecycle and restore actions
are blocked during the resource lease; cancellation and read-only status remain
available. This prevents an unrelated restore or background optimizer from changing
the captured model/configuration while avatar creation owns the resources.

Validation: library/static/schema tests; backend selection, admission, ownership,
race/cancellation/rollback/restart tests; native PNG/atlas checks; real source-app
controls and a bounded real Vulkan generation; full existing regression suite.
