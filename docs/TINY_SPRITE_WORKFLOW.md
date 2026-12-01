# Small local sprite workflow — source 0.53.0

This workflow creates an avatar from reference pictures using **BK-SDM-Tiny**,
then assembles its animation frames with an offline pixel-art rig. The saved PNG
plays through the [optional chat display](SPRITE_DISPLAY.md). Playback needs no
model, server or network connection. This source feature has not replaced the
installed 0.50.0 product or the frozen 0.51.0 alpha package.

## Why this model and approach

[Nota AI's BK-SDM-Tiny](https://huggingface.co/nota-ai/bk-sdm-tiny) is a compressed
Stable Diffusion model. We use Diffusers' documented
[image-to-image pipeline](https://huggingface.co/docs/diffusers/api/pipelines/stable_diffusion/img2img)
to condition one portrait on the reference. A modest editing strength preserves
more of the source appearance. This is the smallest credible trained candidate
we selected and actually tested for this recipe; it is not proof of the smallest
model possible, or a guarantee of identity fidelity for arbitrary pictures.

Measured tensor elements in the pinned files are 323,384,964 for the denoiser,
83,653,863 for the image encoder/decoder and 123,060,557 for the text encoder:
approximately **0.53 billion** in the generation core. The retained supplied safety
checker adds 303,981,845, making approximately **0.834 billion** across those
components. The complete 16-file download is **1,669,918,123 bytes** (1.67 GB,
about 1.56 GiB), including tokenizer/configuration files and the model card.
Weights use fp16 safetensors; there are no pickle weights or downloaded Python
model scripts. The model's [CreativeML Open RAIL-M license](../resources/sprite/BK-SDM-LICENSE.txt)
applies to its use and redistribution.

The recipe generates one 512×512 anchor, reduces its palette and resolution,
then makes a 1024×512 RGBA atlas containing 32 frames. Idle, talking, blinking,
thinking, success and warning use bounded body motion, mouth/eye overlays and
small effects. These are simple rigged animations, not 32 independently generated
poses. This choice avoids an animation model, an extra identity encoder and
generation during chat.

## Set up once

These instructions assume the source dependencies and an existing Windows
ComfyUI installation with its Python environment. The qualified machine used
`E:\ComfyUI`, Python with torch 2.13.0+cu132, Diffusers 0.39.0, Transformers 5.15.0,
Pillow, NumPy and safetensors. There is no automatic installation of those
dependencies. A missing dependency is reported in the generator's startup log.

From the Inferint repository in PowerShell:

```powershell
node scripts/prepare-tiny-sprite.cjs
& ./scripts/Start-TinySpriteGenerator.ps1 -ComfyRoot 'E:\ComfyUI'
```

The first command explicitly downloads and verifies the pinned files. It requires
their missing bytes plus 2 GiB of free disk headroom. Later runs verify existing
files and refresh the authored local node. A modified/mismatched file fails
verification rather than being silently accepted. Revision:
`0364108e53b7f7f4d2585e817a0b7a83dc261cfa`.

The second command starts a hidden, separate loopback-only ComfyUI instance on
port 8190. Its base directory is `.cache/sprite-generator/comfy`, its only allowed
custom node is Inferint's node, and ComfyUI API/cloud nodes are disabled. The
original ComfyUI installation, its model paths, custom nodes and configuration
are not edited. An occupied port is rejected. The model loads only when creating
an avatar; generation reads local files and never downloads a model.

The supplied GPU profiles require at least **7 GiB free host RAM** and
**4.5 GiB free VRAM** before a request. These include admission headroom, not an
exact memory forecast or a guarantee against exhaustion. CPU execution exists
in the node but has not been qualified; no ready CPU profile is supplied.

## Create and use an avatar

1. Open the source app using an isolated data home, as described in
   [Sprite display](SPRITE_DISPLAY.md).
2. In the main chat, choose **Avatar → Set up local generator…**.
3. Select `resources/sprite/workflows/bk-sdm-tiny-1ref.json`, or the matching
   `2ref`, `3ref` or `4ref` profile for that many reference pictures. Review the
   server and memory budget.
4. Choose **Choose references and create…**, select that number of PNG/JPEG files,
   and optionally enter a short style hint. The result is validated and becomes
   the selected sheet. Enable **Show avatar in chat** to display it.
5. Preview all six states and check the character, eyes, mouth and transparency.
   Reopen the app to reuse the saved sheet without generating it again.

For multiple references, the workflow scores their cleaned foregrounds and
chooses one anchor. It does **not** blend identities or fuse all references into
an embedding. The receipt records the chosen zero-based reference index.

Use a clear, centered, front-facing upper-body picture with a plain background
or supplied transparency. The workflow preserves input alpha or removes a
border-connected flat background. Complex backgrounds use a portrait-window
fallback; no semantic segmentation model is included. Complex scenes, side
views and unusual characters may need a cleaned reference or a different recipe.

The ready profiles contain normalized face guides in node `10`: `eyes_y: 0.36`,
`mouth_y: 0.61`, `eye_spacing: 0.18`. Coordinates are relative to the extracted
foreground. Edit a copy of the profile and select it again to adjust them for
your character. Guides must lie on visible foreground, but this check does not
recognize facial anatomy or prove correct placement. Strength defaults to 0.38,
seed to 271828 and the sampling schedule to 24 steps; strength makes the effective
denoising pass shorter. Only the first 24 style-hint words are used by this recipe.

## Stop, cancel and troubleshoot

```powershell
& ./scripts/Stop-TinySpriteGenerator.ps1
```

This checks the recorded process identity and refuses to stop it while jobs are
queued/running. It never stops another inference server. The saved avatar keeps
playing after the generator exits. Successful jobs unload model weights; a small
CUDA workspace can remain while the generator is open. Stopping it frees that
process and its CUDA context.

Cancel in Inferint prevents a late result from becoming active and deletes only
the identified queued prompt. An already-running external job may finish; no
global queue clear or interruption is sent. A failed creation leaves the previous
avatar selected. Check the generator queue before retrying an uncertain outcome.

Setup, logs and process ownership are under `.cache/sprite-generator`. ComfyUI
keeps uploaded inputs and generated outputs there; those pictures are not
automatically removed. Per-job receipts under `receipts` record revision, resource
measurements, selected reference and completion status without prompt/reference
contents. Model hashes are checked before each generation. Failure, a supplied
safety-checker rejection or invalid image output prevents importing the result.

## What was verified

On this RTX 5070 Ti 16 GB machine, actual Inferint service requests completed in
7.13 seconds with one reference and 5.03 seconds with two. Peak CUDA allocation
was 2.34 GB (2.18 GiB), with 2.5 GiB peak reservation in the first final run.
These are two bounded pilot measurements, not a benchmark across hardware or
reference types. A simple authored robot was visually inspected; real-person
identity fidelity, arbitrary photographs and three/four-reference live runs have
not been qualified. See the [acceptance record](qualification-0.53.0/TINY_WORKFLOW_ACCEPTANCE.md).

To run the same service-level check with your own reference, start the generator
and choose a new disposable output directory:

```powershell
node scripts/qualify-tiny-sprite.cjs .cache/my-sprite-check C:\Pictures\reference.png
```

Quote paths containing spaces. Supply up to four reference paths. The command
selects the corresponding ready profile and writes its sheet, manifest and
qualification result into the new directory. It does not use production data.

## Code reading path

- `resources/sprite/bk-sdm-tiny.lock.json`: immutable component sizes and hashes.
- `scripts/prepare-tiny-sprite.cjs`: explicit download, verification and node setup.
- `scripts/Start-TinySpriteGenerator.ps1` and `Stop-TinySpriteGenerator.ps1`:
  separate local process lifecycle and ownership checks.
- `resources/sprite/workflows`: bounded one-to-four-reference profiles.
- `resources/sprite/comfy-node/__init__.py`: model loading, reference choice,
  generation, checker, measurements and unloading.
- `resources/sprite/comfy-node/rig.py`: matte, pixel palette and offline frames.
- `src/sprite/generators/comfyui.cjs`: shared harness transport and graph validation.
- `scripts/qualify-tiny-sprite.cjs`: disposable real-model service acceptance.

The shared adapter still accepts the earlier `direct-atlas` strategy. The new
`anchor-rig` strategy explicitly binds the authored node and every reference to
the selected output. It cannot add arbitrary custom nodes or hidden references.
