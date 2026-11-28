# Local still-image vision

The packaged **Inferint 0.27.0** app includes this feature. Launch `Start-Inferint.cmd` (or `Start-Inferint.ps1`), open **Vision**, enable local vision and choose a PNG/JPEG. The development launcher remains available separately.

The app provides:

- A sandboxed image preview with EXIF orientation, explicit rotation and crop. The original file is preserved.
- English CPU OCR with word-region overlays and a separate slower English OCR profile.
- Automatic resident-first image descriptions, with Gemma 4 E2B as the on-demand secondary model when the running resident endpoint reports no image support.
- Explicit choices to use the resident, use Gemma separately, or use an imported/other compatible model.
- Stop, clear, capability revocation, native worker shutdown and compatible model-profile import.
- **Add evidence to chat draft**, which adds attributed text for review. It does not send a message or import anything into topic memory automatically.

Descriptions can omit or invent details. OCR also misreads small names and numbers; inspect important text against the preview. OCR region scores are engine scores, not calibrated accuracy probabilities.

## Choosing the vision source

**Automatic · resident first** uses the current conversation's running model when its endpoint confirms image support. A model name alone is insufficient: a vision-capable model launched without its projector may report no image support. Capability is checked again immediately before analysis. The resident is used as-is; Inferint does not restart it, attach a different projector or unload it. No secondary worker is created on this route.

When the resident explicitly reports no image input, Automatic uses **Gemma 4 E2B**. Gemma loads only when you ask about an image. After 30 seconds idle, a non-blocking prompt offers Unload now or Keep until needed. With no response, it unloads after another minute, or sooner when another function needs its resources. Reuse cancels the prompt; Keep retains the worker until resource demand, reuse or an explicit stop. Selecting a resident route, changing the selected secondary profile, Stop, Clear, disable or quitting closes the owned secondary worker. Merely opening Vision or checking the route does not load a model. Model/runtime files staged on disk are distinct from GPU/CPU residency.

Choose **Use Gemma 4 E2B separately** to override a vision-capable resident. Choose **Use my own / another model** and select a compatible profile to use your own model instead. Existing explicit profile selections migrate to this custom route. OCR remains a separate CPU text-extraction operation.

Unknown, offline, sleeping or mismatched endpoints do not cause automatic secondary-model loading. Select the resident conversation or explicitly choose Gemma/your model. If a reachable model is listed but image capability is unknown, **Use resident model** explicitly attempts the image request; the receipt marks capability as unknown and any error is shown without trying a secondary model. If resident image inference fails, its error is shown; the image is not retried against a different model automatically. Only configured loopback endpoints are eligible.

For a secondary model, **Automatic compute** uses the staged CUDA runtime when measured headroom covers model/projector bytes, a 2 GiB working allowance and a further 2 GiB GPU reserve. Otherwise it uses CPU and records the reason. Explicit GPU mode reports insufficient headroom rather than switching to CPU. GPU use is monitored during inference. Both modes retain context/image/output limits; GPU offload still uses CPU memory. CPU Gemma takes roughly nine seconds for the median synthetic task in this machine's [benchmark](qualification-vision-ranking/README.md); GPU timings and resident text contention depend on workload.

The route, chosen model, CPU/GPU mode and compute-selection reason appear in the UI/result receipt. Native resident results are attributed to the reported resident identity/capability source, without inventing a local model-file hash.

## Image handling

Initial limits are 5 MiB encoded PNG/JPEG, 16 megapixels, 12000 pixels per source edge, and a normalized image up to 3072 pixels per edge / 2 MiB PNG. Unsupported formats and oversized results are rejected. Original decode and OCR run in a separate Chromium OS sandbox without a preload or Node API. That session can load only pinned local worker/model assets and denies other filesystem/network requests.

Preview/OCR coordinates refer to normalized pixels. Crop coordinates refer to the original after EXIF orientation and the selected rotation. The result receipt retains the original and normalized hashes, crop, rotation and scale. Normalization can reduce fine detail; use a tighter crop of the original when needed. It does not recover text that is illegible in the source.

Image assets are encrypted under the existing runtime asset key, scoped to this session, and logically removed on clear, feature revocation or normal quit. A restarted runtime removes abandoned vision-session assets. Text explicitly added to a draft follows ordinary conversation retention. There is no automatic camera capture, background recording or cloud upload.

One image analysis runs at a time. Active speech prevents a new vision job; an authorized dictation/read-aloud action cancels current vision processing. Native description workers follow the shared idle prompt and grace policy. Models do not warm automatically when the application opens.

## Bring a compatible model

Choose **Import compatible model profile…**, select a JSON manifest beside the assets, wait for its compatibility probe, then explicitly select the imported profile. Importing model data does not install an engine, execute hooks or replace the resident LLM. The probe establishes execution compatibility, not accuracy or language quality.

OCR example:

```json
{
  "schema": "inferint.vision-profile/1",
  "label": "My French OCR",
  "engine": "ocr",
  "language": "fra",
  "model": "fra.traineddata"
}
```

This uses the installed Tesseract.js 6.0.1 / core 6.1.2 adapter. Choose compatible language data, up to 64 MiB. The initial English profiles pin `tessdata_fast` and `tessdata_best` independently. Different scripts/languages need their own quality checks.

VLM example:

```json
{
  "schema": "inferint.vision-profile/1",
  "label": "My compatible visual model",
  "engine": "mtmd",
  "language": "en",
  "model": "model.gguf",
  "projector": "mmproj.gguf",
  "threads": 4,
  "context": 4096,
  "imageTokens": 1024
}
```

The model and projector must be a compatible pair supported by the pinned llama.cpp build. They are hashed separately. Model weights are limited to 8 GiB; thread/context/image-token settings are bounded. Imported native profiles are probed on CPU and remain unselected until explicitly chosen. Once selected, they can use the supported CPU or staged CUDA lane with the same memory checks as Gemma. New architectures require runtime support and separate quality qualification. A model extension, language declaration or server compatibility claim alone is insufficient.

The `imageTokens` setting is interpreted by the selected runtime/model and is not a universal total-image token cap. Tiled models can produce more prompt tokens than that number; the receipt records actual prompt timing/token counts. The server context and request deadline remain bounded. Large images or long questions can exceed a selected profile's context; use a reviewed crop instead of assuming every accepted image fits every model.

Paths must be relative to the manifest and remain inside its directory. Links, executable hooks, arbitrary launch commands and unsupported manifest fields are rejected. Runtime binaries come from the installed/staged engine inventory, not the model manifest.

## Development setup

The current E: workspace is staged. To reproduce its Windows source setup:

```powershell
node scripts/prepare-vision.cjs
Copy-Item resources/vision/benchmark-toolchain/package.json .cache/vision/ocr/package.json
Copy-Item resources/vision/benchmark-toolchain/package-lock.json .cache/vision/ocr/package-lock.json
npm.cmd ci --prefix .cache/vision/ocr --cache .cache/npm --ignore-scripts --no-audit --no-fund
node scripts/create-vision-fixtures.cjs
node scripts/build-vision.cjs
node scripts/stage-vision.cjs
```

CPU descriptions reuse the already pinned CPU llama.cpp runtime in `.cache/qwen-memory/bundle/cpu`; preparation does not provision that runtime. Staging optionally copies the separately pinned, previously benchmarked Windows CUDA 13.4 runtime from `INFERINT_VISION_CUDA_SOURCE` (or the local E: llama.cpp b11960 directory) into the private vision runtime folder. That copies files without loading a model. `prepare-vision.cjs` stages Gemma and OCR data by default; `--all-candidates` additionally downloads the historical benchmark candidates. Run setup only when a secondary model is needed or explicitly requested. Rebuild/restage after changing pinned sandbox sources or the native supervisor. Models and dependencies are under `.cache/vision`, not the system Python or global package environment. The benchmark toolchain contains comparison tools; the application sandbox exposes only the selected v6 OCR/core files and language data.

The service and Chromium/WASM image path are shared with Linux. Windows native description binaries/supervision are a separate adapter; native Linux VLM staging, lifecycle, desktop acceptance and packaging remain open. No Linux installation or support certification is implied by the Windows tests.

## Evidence and remaining work

See [source implementation](specs/2026-11-15-capabilities/vision-increment.md), [desktop and regression evidence](qualification-vision/README.md), [resident LLM comparison](qualification-vision-resident/README.md) and [newer model review](specs/2026-11-15-capabilities/vision-newer-models.md).

The engineering images are synthetic. Real photographs, document layouts, rotation/low-contrast corpora, multilingual accuracy, maximum-context/concurrency pressure, sustained memory limits and native Linux still require qualification. Packaged model/runtime provisioning and complete redistribution notices are also open. Native model parsers and trusted runtime code do not gain a general filesystem/network containment certificate from the sandboxed original-image decoder.

Co-work now supplies selected browser/PC observations, sampled live assistance and local video/audio evidence; see [Co-work](COWORK.md). PDF page rendering, camera capture, full-motion video reasoning, object tracking, automatic ingestion and cloud vision remain outside this increment.
