# Avatar controls and optional local generation — source 0.54.0

Installed production is still 0.50.0. This source change does not update an
installation or the frozen 0.51.0 alpha package.

## Choose how to use an avatar

Open **Avatar** in the default chat. The display is off until you enable it.

1. **Included starter:** choose Relay, Orbit or Scout, then **Use starter avatar**.
   The first starter is already selected on a fresh profile. No generation model,
   network connection, CUDA, Vulkan or additional download is needed for playback.
2. **Static picture:** choose a reference PNG/JPEG, then **Use reference as static
   avatar**. Inferint normalizes it to a bounded PNG and keeps it as a static
   picture. It does not invent animation frames or run an image model.
3. **Your own sheet:** import a PNG/JSON pair matching the
   [published format](SPRITE_SHEET_FORMAT.md). You can create one on a different
   computer and share just the small pair of files.
4. **Local creation:** prepare the optional generator, select its backend/device,
   choose a reference, review the resource plan and click **Generate sprite sheet**.

All paths use the same size, opacity and layout controls. Disabling the
display has no effect on chat. Imported/generated assets and settings survive
restart. The original reference is retained privately in this data profile until
replaced. Starter art is fictional, generated locally without user references;
its prompts and asset notices are included with the small starter pack.

## Display layouts and upscaling

Choose **Display layout** in Avatar controls:

| Layout | Behavior |
| --- | --- |
| Frame beside the prompt | A bounded avatar frame sits beside the composer, leaving the input available. Size controls its footprint. |
| Separate resizable window | A native window can be moved and resized independently. Its saved size is restored next time. Close it to return to the prompt frame. |
| Transparent conversation background | The avatar fits the full message field behind the text. Opacity is capped at 20% for readability. |

All layouts retain the source aspect ratio: unused space stays empty rather than
stretching or cropping the face. **Upscaling** offers sharp nearest-neighbor pixels
or smooth enlargement. It enlarges saved artwork without loading another model.
Static pictures use smooth display automatically. Defaults are a 192-pixel prompt
frame, 90% opacity, and sharp pixels. In-chat size ranges from 64–384 pixels; the
native window ranges from 160×180 to 1920×1920. Legacy corner/side layouts remain
available. A transparent PNG retains its own alpha; an opaque sheet still has its
drawn background, made translucent with the rest of the artwork in background mode.

The detached window has only a read-only avatar bridge, with no general harness
or inference controls. Hidden/minimized displays and reduced-motion preferences
stop frame scheduling. The image never takes clicks away from in-chat controls.

## Optional setup and hardware selection

The included automatic setup currently targets **Windows x64**. It downloads
about **5.18 GB** of pinned native runtime/model files from the specified official
GitHub release and model publishers, or reuses matching local copies after hash
verification. It requires those missing bytes plus 2 GiB disk headroom. Setup is a
separate explicit action; it never unloads inference models. It does not modify
an existing ComfyUI/Python installation or install system GPU drivers.

The native workflow uses FLUX.2 Klein 4B Q4_0, Qwen3-4B Q4_K_M and the FLUX.2 VAE.
Runtime: stable-diffusion.cpp `master-1163-0915ceb`. Model and archive SHA-256 pins
are shipped in `src/sprite/assets.json`. Model components are Apache-2.0; runtime
and bundled dependency notices are retained in the prepared runtime directories.
No model weights are included in the ordinary display pack.

**Image compute is separate from chat.** Choose **Use CPU for images** in
Image Studio or ask chat to generate the image on CPU. This can take tens of
minutes for a full sheet. A chat override applies to one job. Image Studio
saves the selected backend when generation starts. If the GPU is short on
memory and the same image model fits in system RAM, chat offers CPU, GPU
with possible model handoff, or cancellation. CPU-only ComfyUI profiles are
labeled in the selector. Inferint never substitutes a different workflow for
an unsupported compute request.

Chat keeps its configured runner. When a runner previously reported GPU use
and confirms a CPU-only reload, recovery pauses for GPU placement review.
Runners that do not report placement cannot provide this check.

The backend selector offers CPU and each discovered Vulkan or ROCm device that has
adequate observed capacity. It does not require CUDA. The pinned runtime's own
GGML device-memory API supplies Vulkan observations, instead of guessing free
memory from a graphics-card name or Windows AdapterRAM. If probing is denied,
the GPU stays unavailable and CPU remains an option. AMD/Intel Vulkan device
support is implemented through that runtime but has not been hardware-qualified
by this project's current NVIDIA test machine.

Admission requires **8 GiB free system RAM**. GPU generation additionally requires
**5 GiB free device memory**, with a **4 GiB managed generation budget**; driver
and some scratch allocations are outside that managed budget. These conservative
limits are not proof that every device/driver can avoid allocation failures.
Unknown GPU memory is not treated as free. CPU is slower and uses system RAM.
Already-saved/static avatars work even when generation hardware is unavailable.

## What Generate does

```mermaid
flowchart LR
  A[Verify local files and reference] --> B[Wait for current work]
  B --> C[Save affected conversations]
  C --> D[Release authorized models only if needed]
  D --> E[Recheck live memory]
  E --> F[Generate and validate frames]
  F --> G[Stop generation worker]
  G --> H[Restore models and context]
```

The plan lists current requirements and the authorized models that may need to
be released. Inferint pauses background work, blocks new conflicting work and
waits up to five minutes for active requests to reach an idle boundary. It does
not force an unfinished tool action to repeat. Voice capture is stopped; it is
not silently re-enabled after creation.

If memory is already sufficient, no inference model is unloaded. Otherwise,
Inferint checkpoints affected conversations and releases one approved target at
a time, checking actual free memory after each release. It does not assume that
a model's file size equals freed VRAM. Idle auxiliary models can also be released
through the existing runtime idle-resource manager; they reload when needed.

Chat and Servers flag missing unload permission as soon as a model is selected
or listed. For an eligible local server, open **Health** and enable scoped
controls. Request tuning alone grants no unload authority.

When an image tool needs more memory, Inferint considers other idle models first.
The requesting chat can release its own model only after the response stream ends
and the saved runtime checkpoint matches the pending tool call. Inferint checks
the checkpoint again before unload. After model restoration the next request uses
the existing conversation and tool result. The application does not restart or
fork the chat. An active stream, conflicting checkpoint or changed grant blocks
that release.

Native selected-model controls cover authorized Ollama, LM Studio and Strata
instances. An explicitly authorized direct llama.cpp process can use its verified
recipe. Other inference families need a tracked Inferint-owned launch process
and an unchanged launch configuration; discovery alone grants no process-control
authority. Uncontrolled memory conflicts stop admission and explain the available
alternatives. Temporary owned-server restarts still pass existing startup
admission, so an unqualified or changed environment can require recovery review.

One reference-conditioned styled anchor and eleven expression variants are
generated sequentially at 512×512. All facial changes are model output. Packing
resizes complete frames into a 1024×768 PNG with 256×256 cells and creates its
matching manifest. There is no facial-painting rig. The generated sheet currently
uses the requested dark background; it does not claim semantic alpha extraction.
Inputs, intermediate pictures and native logs remain in the private generation
job folder. They are not sent to a cloud service or automatically deleted.

Existing optimization, configuration and server-setup jobs must finish first.
During the resource lease, conflicting model/settings/backup-restore actions are
held until completion or recovery. Status and avatar cancellation remain available.

The result must decode and satisfy the manifest/image limits before activation.
Preview all six states: structural validation does not prove good eyes, mouths,
identity or artistic continuity. A failed/cancelled generation retains the old
avatar. A successful avatar may remain saved if subsequent inference restoration
needs attention; the restoration warning remains visible.

## Model and conversation restoration

The generator's owned native process must be confirmed exited before reloading
inference models. The supervisor also cancels its child when the app disconnects.
Inferint restores released targets in reverse order and verifies the saved model
and configuration. Ollama reload preserves the observed context setting. An
owned launch profile, executable or configuration changed during the job is not
silently overwritten. A changed authorization grant requires review.

Conversation messages, summaries, file references and saved tool results stay
durable. Compatible native KV state is restored through the existing verified
session implementation when available. Other context is reconstructed from saved
history on the next request. The app does not promise cross-server KV portability
or exact continuation from the middle of a sampled token stream, and it never
replays tools or discards uncertain side effects to hide an interruption.

Cancellation and generation errors still run restoration. On normal app exit,
the app waits for cancellation/restoration before shutting down its services.
If the app crashes, the durable handoff record survives. **Restore models from
interrupted generation** retries after checking that the generator has stopped.
Failed or uncertain restoration remains visible and blocks conflicting use;
checkpoint files remain available. There is no blind duplicate process launch.

## Custom workflows and storage

Advanced users may still import a local ComfyUI profile. Its own loopback-only
validation and memory checks remain. The server must be running. **Save only**
keeps model unloading disabled. **Save and allow handoff** enables the same
memory checks and temporary release policy for this specific workflow. Importing
a changed workflow requires a new decision. Single-reference workflows can run
from chat with the saved reference. Use Image Studio for multiple references.

The workflow budget should cover peak usage. Inferint adds 1 GiB of RAM and,
for GPU workflows, 512 MiB of VRAM. It checks the server's primary device and
host RAM and rejects an impossible budget before unloading. It cannot force a
shared ComfyUI server to stop or empty its cache. If the queue stays busy or
weights remain resident and block reload, finish the jobs or free the retained
weights in ComfyUI, then select **Restore models from interrupted generation**.

Display data: `<data home>/sprite-display`. Optional model/runtime files:
`<data home>/sprite-generator/<asset version>`. Generated intermediate jobs:
`<data home>/sprite-generator/jobs/<id>`. The durable handoff receipt is
`sprite-display/handoff.json`; it records restoration intent before side effects.
These paths are local user data, not source assets. Existing configured-deployment
and setup-backup formats have not gained a promise to transfer this optional
model cache or avatar library.

## Code reading path

- `sprite/desktop.cjs`: native controls, setup review and reference boundaries.
- `sprite/service.cjs` and `manifest.cjs`: durable library, validation and static mode.
- `sprite/local-assets.cjs`: pinned downloads, bounded extraction and verification.
- `sprite/probe-native.ps1`: read-only Vulkan device/memory discovery.
- `sprite/handoff.cjs`: durable resource lease and restoration state machine.
- `sprite/host.cjs`: existing ownership, native controls and session checkpoints.
- `sprite/generators/klein.cjs`: admission, native job and validated atlas assembly.
- `sprite/generation-worker.cjs`: owned child lifetime, cancellation and cleanup.
- `sprite/workflow.cjs`: fixed expression recipe and matching frame map.
- `sprite/display-window.cjs` / `display-preload.cjs`: isolated native display.
- `renderer/sprite-window.*`: detached player and proportional scaling.

Paths above are relative to `src/`. All downloaded files and process arguments
are controlled by the native component; the renderer chooses IDs, not executables.

For measured acceptance and its limits, see the
[0.54 source report](qualification-0.54.0/AVATAR_ACCEPTANCE.md).
Upstream references: [pinned Klein model card](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B/blob/e7b7dc27f91deacad38e78976d1f2b499d76a294/README.md),
[pinned native runtime release](https://github.com/leejet/stable-diffusion.cpp/releases/tag/master-1163-0915ceb).
