# Vision engineering evidence

The [still-image source preview](../VISION_MODELS.md) now has real desktop/native evidence. [Current summary](source-result.json) links the latest app receipt. These checks establish a source increment, not release-quality image accuracy or a packaged update. The installed app is unchanged.

The original isolated investigation below used seven trusted synthetic PNGs on Windows x64, a Ryzen 7 5800X, four VLM threads, 4096 context and an `image-max-tokens` setting of 1024. The resident chat model was not exercised under load in that initial run; the separate [resident-model workload](../qualification-vision-resident/README.md) subsequently tested both models and a newer LFM challenger under real concurrent text generation. No private images, camera, video or PDF were read by these tests.

| Evidence | Scope |
| --- | --- |
| [Resident-first adoption](routing-adoption.md) | Automatic resident vision, conditional Gemma CPU/CUDA, explicit Gemma/import overrides, real Qwen/Phi routing and lifecycle checks |
| [Routing regression](regression-routing.log) | 634 passed / 0 failed before the final explicit unknown-capability opt-in; 24 final targeted checks passed |
| [Current desktop source receipt](source-result.json) | Actual UI/IPC/runtime, sandbox normalization/OCR, crop, native descriptions, compatible model import, reviewed draft, cancel/revoke and crash cleanup |
| [Native regression](regression-native.log) | 623 passed / 0 failed; full suite before the final narrow authorization/import-budget guards |
| [Final targeted checks](targeted-final.log) | 35 passed / 0 failed, including those final guards |
| [Initial native receipt](result.json) | Tesseract.js 7 + integer English data on five text/blank fixtures; two VLMs on all seven generated images; raw answers and timings |
| [OCR compatibility comparison](ocr-comparison.json) | Explicit v7/v6 and integer/float data comparison, plus a 2x small-text variant; unsupported profile recorded separately |
| [Observed v7 float crash](ocr-tesseract.js-best-failure.log) | Actual WASM failure retained; it is not counted as a successful OCR profile |
| [Fixture manifest](fixtures/manifest.json) | Expected text/answers, dimensions and image hashes; SVG recipes and actual PNGs alongside |
| [Initial toolchain lock](benchmark-package-lock.json) | Exact dependencies used by the initial native run |
| [Comparison toolchain lock](ocr-comparison-package-lock.json) | Exact dependencies for the additional v6/v7 comparison |
| [Launch-contract tests](launch-tests.log) | CPU offload settings, budgets, no automatic unqualified/CUDA default, OS target separation |

The receipt's `success` means the initial inference batches executed and native workers exited, not that their answers passed a quality gate. First-token times include the image request/encoding/prefill path but exclude initial worker startup; startup is reported separately. Empty SmolVLM output has a null first-token time. Completed times include generation. These single observations are neither p95 nor a warm-cache guarantee.

Observed results:

- Fast CPU OCR extracted the generated screenshot, invoice and instruction text without character edits after whitespace normalization. Original small text had two edits, including `1` → `I`; blank input returned no text. OCR confidence is not calibrated correctness.
- SmolVLM-500M first visible text took 2.8–5.1 seconds where nonempty. It returned `O blue` for the red-circle/blue-square image, omitted requested fields and added a contradictory chart statement.
- Qwen3-VL-2B first visible text took 5.2–21.9 seconds. It answered the shape/chart/blank tasks more faithfully, but still read the tiny identifier incorrectly. It is a slower analysis candidate, not a qualified responsive default.
- The float English OCR model crashed under Tesseract.js 7.0.0 on this Node 24.14.0 environment with the same missing-function symptom documented upstream. Version 6.0.1 ran it. Upscaling and the float model did not reliably recover the exact identifier. Each comparison candidate ran in a separate child process, and the controller completed despite the v7 failure.

All processing was explicitly CPU in the spike: the VLM runtime inventory contained CPU libraries, and the launch contract disabled text/projector/KV/operation offload. The models used 545,590,272 bytes and 1,552,463,168 bytes of combined model/projector files respectively. These are **disk asset sizes**, not peak RAM, VRAM or image-encoding working sets. Process-memory peaks, shared main-model load and Linux execution remain unmeasured.

To reproduce using the already pinned Windows CPU runtime:

```powershell
node scripts/prepare-vision.cjs --all-candidates
Copy-Item resources/vision/benchmark-toolchain/package.json .cache/vision/ocr/package.json
Copy-Item resources/vision/benchmark-toolchain/package-lock.json .cache/vision/ocr/package-lock.json
npm.cmd ci --prefix .cache/vision/ocr --cache .cache/npm --ignore-scripts --no-audit --no-fund
node scripts/create-vision-fixtures.cjs
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/run-vision-qualification.ps1
node scripts/qualify-vision-ocr.cjs
node --test test/vision-launch.test.cjs
```

Preparation places about 2.1 GB of VLM weights/projectors and separate OCR data under the E: workspace. It does not provision the llama.cpp runtime, enable the application feature or run model-provided code. Fixture rasterization uses platform fonts; retain the emitted PNG hashes when comparing runs. The recorded benchmark runner currently selects a Windows runtime, while the shared launch contract has Linux target tests. Do not relabel those unit tests as native Linux qualification.

The source increment now supplies bounded still-image import/preview, normalized crop coordinates, encrypted asset-backed OCR evidence, compatible profile import and worker cancellation/revocation/idle lifecycle. Next qualify real screenshot/document/photo inputs, critical text fields, sustained memory limits, maximum-context resident-model/speech contention, native Linux and packaging. [Design decision](../decisions/2026-11-18-vision-resources-and-linux.md).
