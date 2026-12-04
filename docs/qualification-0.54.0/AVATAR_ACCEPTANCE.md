# Avatar acceptance — source 0.54.0

Date: 2026-12-01. Windows x64, Ryzen 7 5800X, 128 GB RAM, NVIDIA RTX 5070 Ti
16 GB. This is a source qualification, not a promoted installer. Production stays
at 0.50.0; its `desktop-data/state.json` SHA-256 stayed
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.

## Automated checks

- Full source regression: **1,144 passed**, zero failures/skips/cancellations,
  248.84 seconds, normal Windows helper access and concurrency four.
- Final targeted avatar checks: **30 passed**, including the subsequently added
  optimization/configuration concurrency guard. These overlap the full suite.
- Coverage includes bounded settings/manifests, static persistence and zero timers,
  starter deduplication, pinned setup and runtime tampering, cancellation, parent
  disconnect, durable release intent, live remeasurement, restoration ordering,
  changed authority/ownership/configuration, and interrupted/failed restoration.
- Existing native-control regression passed with Ollama's context-preserving load.

The first restricted-environment full run hit existing PDF/native Windows helper
failures. It was stopped; the normal-access full run passed. The earlier failed
logs were retained in the private test cache rather than relabeled as success.

## Real desktop controls and restart

Disposable profile: `.cache/avatar-054-ui-complete` (not published). Real Electron
PNG decoding, canvas, native pickers and IPC passed for:

- Starter library and imported animation sheets.
- Reference selection and a non-square 128×64 static picture, with no frame timer.
- JSON-format help and valid complete example.
- Frame beside the composer and background sized to the message field, capped
  opacity and `object-fit: contain`.
- Native detached window, smooth enlargement, 512×580 persisted resize, closing
  back to prompt mode, and reopening in window mode after restart.
- Isolated detached preload: no general `window.inferint` bridge.
- Detached state changes still arrive while the main chat view is hidden; the
  hidden main player schedules no frames. The companion closes with the main app.
- Six states, model signals, voice hint, hidden/disabled timer suspension,
  custom local ComfyUI protocol fixture and saved active avatar after restart.

The desktop fixture uses a local HTTP generator fixture, not artistic-quality
evidence. Shutdown logs include late speech/vision status calls after capability
runtime closure; the acceptance checks recorded no renderer errors.

## Real local generation

An isolated service used the actual pinned quantized Klein provider, native
supervisor and Vulkan0. Twelve 512×512 reference-conditioned expressions were
generated and packed into a validated 1024×768 PNG with 256×256 cells. The photo
and resulting private images are not included in source or this report.

Elapsed generation/service time: **151.86 seconds**, including integrity checks,
admission, generation and packing. The supervisor confirmed cleanup. Observed GPU
free memory returned to its starting value, 15,966,666,752 bytes. This is an
observation on one warmed machine, not a universal latency or peak-memory promise.
Visual inspection found closed/half-closed eyes, distinct speaking mouths and
smile/concern variants with stable framing. Style and identity remain subjective.

This run had sufficient resources, so it correctly released no inference model.
The prior separate 512×512 CPU benchmark passed; a full twelve-frame CPU job was
not repeated. AMD/Intel Vulkan and non-Windows generator setup remain unqualified.

## Actual inference-server restoration

A separate disposable qualification ran **llama.cpp b11960, Qwen3.5 0.8B**, CPU
offload configuration with 2,048 context tokens. The same handoff/host and session
services verified endpoint ownership, saved the conversation and native state,
stopped the owned process, validated an already generated atlas while it was
stopped, then launched the unchanged recipe and restored native KV state.

The snapshot contained **37 tokens / 40,859,796 bytes**. Conversation messages
remained identical, desired startup state was preserved, and a subsequent request
included the previously supplied code in its answer. Both temporary server
processes were stopped after the check.

Memory pressure was simulated to trigger release without exhausting RAM. The
atlas was reused for this check; generation and physical server restoration were
qualified separately. The full desktop startup-admission wrapper, every native
server family, and all hardware configurations were not physically retested.
Native-control fixtures additionally cover the captured-settings restoration path.

## Shipping and remaining limits

- Three original fictional starter packs total approximately 1.2 MB. Their local
  generation provenance and CC0 notice are bundled; user images are excluded.
- Generator files are optional, explicit downloads, roughly 5.18 GB. No model
  weights, caches, credentials, private conversations or screenshots ship in Git.
- Automatic generation setup currently supports Windows x64. Playback/imports
  do not require CUDA, Vulkan, Python or any generation model.
- Unknown memory or uncontrolled conflicts prevent admission. Only authorized
  native controls or verified owned processes may be released.
- Changed configuration, failed startup admission or uncertain cleanup requires
  recovery review. Compatible KV restores where already supported; other context
  rebuilds from saved conversation. Tools are never replayed.
- Structural validation does not guarantee artistic quality. Window scaling
  enlarges saved pixels and adds no generative runtime cost.
- No production update, installer promotion, startup-policy change or reboot.

See [controls and workflow](../AVATAR_GENERATION.md),
[published format](../SPRITE_SHEET_FORMAT.md), and
[architecture](../plans/2026-12-01-avatar-generation-handoff.md).
The [compact results receipt](results.json) excludes private artifacts.
