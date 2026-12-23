# Optional sprite display — source 0.54.0

Start with [Avatar controls and generation](AVATAR_GENERATION.md) for included
avatars, static pictures, CPU/Vulkan generation, model handoff/recovery and the
three display layouts. The current [PNG/JSON contract](SPRITE_SHEET_FORMAT.md)
and [machine-readable schema](../schemas/sprite-sheet.schema.json) are public.
The ComfyUI sections below document the retained advanced alternative.

The **Avatar** button in the main chat opens an optional local display. It is off
by default. A saved sprite atlas supplies every animation frame. Chatting and
playback never call an image model. Disabling it releases the decoded sheet and
stops the frame timer; other chat and tool behavior remains the same.

The display was added in source 0.52.0; source 0.54.0 adds starter/static choices,
native local generation and expanded layouts. Installed production remains 0.50.0.
The earlier 0.51.0 alpha ZIP is a separate frozen artifact and does not contain it.

For a developer source preview, use a separate data home from the repository root:

```powershell
$env:INFERINT_DATA_DIR = Join-Path $PWD '.cache/sprite-preview'
npm start
```

This opens an isolated preview; it does not promote the installed product. Source
dependencies and staged local assets are required, as described in the developer guide.

## Use a sheet you already have

1. Open **Avatar → Import sprite sheet…** and choose its JSON manifest. Keep the
   referenced PNG in the same folder when importing. Import copies both into the
   current Inferint data home and selects the new avatar.
2. Check **Enable avatar display**. Choose a frame beside the prompt, separate
   resizable window or transparent conversation background, then adjust size,
   opacity and sharp/smooth upscaling. The in-chat avatar ignores pointer input.
3. Use the six Preview buttons to inspect transitions. Switch the active avatar
   from the list. Importing another valid sheet hot-swaps it without restarting.
4. Turn the display off whenever desired. Your sheet/settings remain saved for next
   time. **Reload active sheet** reloads the selected stored asset explicitly;
   there is no continuous filesystem watcher or background image generation.

Defaults: prompt frame, 192 pixels, opacity 0.90. Size range is 64–384 pixels;
opacity is 0–1 and conversation backgrounds are capped at 0.20. Images always use
aspect-preserving containment. The separate native window resizes from 160×180 to
1920×1920, saves its dimensions and returns to prompt mode when closed. Enlargement
uses existing pixels; it does not run an AI upscaler. Legacy corner and side modes
remain available. Side mode reserves room on wider windows and
collapses to a corner on narrow screens. Reduced-motion preferences use static
frames. Hidden tabs/views, first-run onboarding and disabled displays stop scheduling
animation frames. Switching conversations does not change their text or settings.

## Advanced alternative: existing local ComfyUI workflows

The recommended built-in path is documented in [Avatar generation](AVATAR_GENERATION.md).
The following setup, resource and cancellation behavior applies to custom ComfyUI
profiles. Choose **Save and allow handoff** at import to permit temporary
release of authorized models when the workflow needs more memory. **Save only**
leaves automatic release off. See [model recovery](AVATAR_GENERATION.md#custom-workflows-and-storage).

For a ready workflow, follow [Small local sprite workflow](TINY_SPRITE_WORKFLOW.md).
It uses pinned BK-SDM-Tiny weights to stylize one reference anchor and an offline
rig to create the six animation states. Setup/start/stop scripts keep its ComfyUI
instance separate. One- and two-reference real-model requests were qualified;
the guide explains face guides, background limits and the remaining quality scope.

The repository had local image **analysis**, but no active image-generation
provider. This feature adds a separate generation adapter boundary, initially for
an already installed/running local **ComfyUI** instance. It does not claim the vision
description model can generate images.

Choose **Import advanced ComfyUI workflow…** and select a configured reference-image workflow
profile. Review its local server, reference count and declared RAM/VRAM budget.
Then choose **Choose references and create…**, select 1–4 PNG/JPEG images matching
that workflow's reference count, and optionally enter style hints. The result is
validated, stored and selected; visibility still follows your explicit display switch.

A compatible reference-conditioned workflow, its model weights and any supported
local nodes must exist before creation. The Avatar controls do not install/start
ComfyUI or download models; the ready workflow has separate explicit setup scripts.
Only literal loopback servers
are accepted. Unsupported/API/cloud workflow nodes are rejected. Reference images
are copied to ComfyUI's local `input/inferint-sprites` folder as part of your request;
ComfyUI retains its own inputs/outputs under its normal storage policy.

Generation is a separate, bounded operation: one image, one batch, at most 40
sampling steps and a ten-minute wait budget. Admission checks free host RAM and
the server's reported free VRAM against the profile's declared budget plus headroom.
A CPU budget requires a CPU-configured server. Budgets are conservative admission
checks, not a proof that any chosen model/workflow can never exhaust memory.

Cancel stops waiting and prevents a late image from replacing the current avatar.
It removes only the identified queued prompt, never clears the whole queue or calls
a global interrupt. An already-running external job may still finish. Interrupted
creation is reported after restart and is never automatically resubmitted. Check
the local server queue before retrying an unknown submission outcome.

The direct-atlas prompt requests fixed identity, limited-palette 16-bit-style pixels, transparent
cells and the state layout below. Identity and temporal consistency depend on the
reference-conditioned model/workflow. Review the result visually; correct dimensions
and a passing API fixture do not establish artistic quality or character fidelity.

## Atlas and manifest

The legacy direct-atlas ComfyUI target is **one 1024×512 PNG**, with 8 columns × 4 rows of
128×128 cells. Number cells from zero, left to right, then top to bottom.

| Sequence | Frames | FPS | Loop |
| --- | --- | --- | --- |
| idle | 0–7 | 8 | yes |
| talk | 8–13 | 12 | yes |
| blink | 14–17 | 12 | no |
| thinking | 18–23 | 8 | yes |
| success | 24–27 | 10 | no |
| error | 28–31 | 8 | no |

Example complete manifest, placed beside `sheet.png`:

```json
{
  "schema": "inferint.sprite-sheet/1",
  "name": "My avatar",
  "image": "sheet.png",
  "frameWidth": 128,
  "frameHeight": 128,
  "columns": 8,
  "rows": 4,
  "sequences": {
    "idle": {"frames": [0,1,2,3,4,5,6,7], "fps": 8, "loop": true},
    "talk": {"frames": [8,9,10,11,12,13], "fps": 12, "loop": true},
    "blink": {"frames": [14,15,16,17], "fps": 12, "loop": false},
    "thinking": {"frames": [18,19,20,21,22,23], "fps": 8, "loop": true},
    "success": {"frames": [24,25,26,27], "fps": 10, "loop": false},
    "error": {"frames": [28,29,30,31], "fps": 8, "loop": false}
  }
}
```

Imports may use different grids, up to 128 cells, 512 pixels per cell edge, 4096
pixels per sheet edge, a 5 MiB PNG and a 64 KiB manifest. Frame indexes and actual
PNG dimensions must match. All six sequences are required. FPS is 1–24; additional
named sequences may be imported within the bounded manifest. No SVG, URL, script,
cross-folder image reference or arbitrary executable is accepted.

## Events and runtime interface

The renderer maps selected-chat work to `thinking`, streamed replies to a bounded
`talk` cycle, completed output to `success`, and errors/attention to `error`.
Existing audio-playback events provide a talking hint; this is mouth cycling,
not phoneme-level lip sync. `working` aliases `thinking`; `warning` aliases `error`.
One-shots and cancelled actions fall back to idle. Priority prevents a routine
busy event from immediately overwriting an error/preview animation.

An assistant can optionally include a presentation-only marker such as
`[[sprite:blink]]` in a completed answer. Only the named animation is selected;
the marker cannot access files, invoke tools, start generation or alter permissions.
It remains part of the original saved answer. No master prompt is changed automatically.

The native desktop component exposes `play_sequence(name)`, `stop()` and
`set_sheet(manifestPath)`. Native sheet selection uses the validated import boundary.
The renderer's player uses a decoded `{image, manifest}` sheet; its public wrapper
reloads the active stored asset rather than granting arbitrary filesystem access.

## Local generation-adapter contract

`SpriteService` receives a registry of adapters. An adapter implements:

- `validate(profile)` → canonical local profile.
- `generate(profile, {references, style, prompt, manifest, signal, progress})` → PNG bytes
  for the legacy target, or `{image: PNG bytes, manifest}` for a provider-owned layout.
- Optional `prepare(profile, {references, signal, progress})` → validate inputs and
  verify assets before acquiring inference resources.
- Optional `describe(profile)` → plain-text configuration summary for native review.

Display code never imports a generator. Adding another local adapter does not change
the player, atlas contract or input controls. A provider must enforce local-only
operation, admission, request bounds, cancellation/ownership and output validation.

The initial direct-atlas ComfyUI profile uses schema `inferint.sprite-generator/1`, adapter
`comfyui`, a loopback `endpoint`, the API-format `workflow` node map,
`referenceNodes` (1–4 LoadImage node IDs), `promptNode` (CLIPTextEncode), `sizeNode`
(numeric width/height), one `outputNode` (SaveImage), and
`budget: {compute: "cpu"|"gpu", ramMiB: integer, vramMiB: integer}`.
Reference, prompt and canvas nodes must actually feed the selected output.
It is not an arbitrary front-end workflow JSON import: bindings and a conservative
memory budget are part of the configured profile. Supported local node classes
are declared in the adapter. An engineer must qualify a real identity-preserving
workflow before distributing its profile to other users.

Profiles may explicitly use `strategy: "anchor-rig"` for the supplied
`InferintTinySpriteSheet` node. That strategy binds prompt and dimensions to the
authored node and requires every reference image/mask to feed it directly. The
ready profiles and their measured acceptance are documented in the small-workflow
guide above. Omitting `strategy` preserves the earlier `direct-atlas` behavior.

Transport follows ComfyUI's documented upload, prompt, history, view and queue
routes. See the [official server API routes](https://docs.comfy.org/development/comfyui-server/comms_routes).
No paid API key or cloud service is involved.

## Storage, recovery and limits

Assets/settings live below the current data home in `sprite-display`:
`settings.json`, `generator.json`, `generation.json`, and
`avatars/<id>/{manifest.json,sheet.png}`. New assets receive new IDs. The previous
active asset remains if decoding, generation, validation or cancellation fails.
The library is bounded to 32 sheets. Reference bytes are temporary in Inferint's
generation call; the external local generator has its own retained copies.

Avatar data is profile-local. Existing configured deployment/private setup backup
formats have not been extended to promise avatar portability in this change.
This feature does not resume an external generation mid-job or reconcile another
application's queue automatically. Library archiving is currently through the data
folder while the display/app is disabled/closed; there is no new automatic cleanup.

## Code and verification

- `src/sprite/manifest.cjs`: data-only validation, limits and default generation target.
- `src/sprite/service.cjs`: atomic settings, immutable imports, operation receipts and adapters.
- `src/sprite/desktop.cjs`: native choices and narrow IPC/runtime interface.
- `src/sprite/generators/comfyui.cjs`: bounded local provider and owned-job cancellation.
- `src/renderer/sprite-player.js`: timer/frame selection with no model or network dependency.
- `src/renderer/sprite-display.js` / `.css`: chat layer, controls and cosmetic event routing.

Focused tests cover malformed manifests, persistence, corrupt optional configuration,
cancelled/late generation, interruption reporting, frame timing/priority, stale
callbacks, hidden/off/reduced-motion behavior, local-only workflow validation,
resource admission and owned cancellation. Actual source-app checks exercise native
PNG decoding, canvas rendering, the controls, streamed-output markers, audio hints,
generator-protocol transport and restart persistence in a disposable profile.
The HTTP generator is a fixture, not a generative image model. Real character
quality and a user's actual ComfyUI workflow remain unqualified until exercised.
