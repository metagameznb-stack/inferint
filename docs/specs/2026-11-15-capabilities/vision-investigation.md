# Local machine vision investigation

Research and native engineering spike: 2026-11-18. Scope selected by the owner: **images, screenshots and document OCR first**, alongside another GPU-resident model, with a shared Windows/Linux core. [Resource decision](../../decisions/2026-11-18-vision-resources-and-linux.md), [measured receipts](../../qualification-vision/README.md).

Status: historical investigation/isolated spike, followed by the [implemented still-image source increment](vision-increment.md), [resident-model tests](../../qualification-vision-resident/README.md) and [newer-model review](vision-newer-models.md). The findings below retain the original pre-integration measurements. The installed 0.23.0 application and resident chat-model settings are unchanged.

## Recommendation from the measurements

Build the first product increment around **CPU OCR**, with independent optional VLM profiles. Keep exact text/regions separate from generated visual descriptions and let the resident model reason over attributed evidence. This avoids allocating a second VLM on the GPU for screenshots whose useful content is mainly text.

Use **Tesseract.js 6.0.1 with pinned integer English `tessdata_fast`** as the first OCR integration candidate, retaining float data as a separately selected option after probing. The Node/WASM wrapper is portable and small enough to probe without provisioning Python. Benchmark the exact core/model combination: Tesseract.js 7.0.0 worked with integer `tessdata_fast` here, but crashed with float `tessdata_best`. Tesseract.js 6.0.1 ran both. A major-version label or `.traineddata` extension is not compatibility evidence. The reproduced v7 problem matches [upstream issue 1080](https://github.com/naptha/tesseract.js/issues/1080); no third-party runtime was patched or silently substituted in the comparison. This is a candidate for integration, not a production compatibility/security/accuracy certificate.

The fast OCR sample read the clean generated screenshot/invoice correctly in approximately 0.12–0.16 seconds after initialization; startup was measured separately. Small text confused an identifier character and punctuation. The slower float model and 2x upscaling still did not recover the exact identifier. Keep region review and explicit uncertainty; do not claim the issue is fixed by upscaling or by asking a VLM.

**Qwen3-VL-2B-Instruct Q4_K_M with its Q8 projector through llama.cpp** is the stronger of the two measured general VLM candidates. It handled chart relationships, simple shapes and blank-image behavior better, but required roughly **5.2–21.9 seconds to first visible text** on CPU at the tested 1024-image-token cap. It also read `A1B2-C3D4` as `AIB2-C3D4`. Treat it as an explicit slower analysis candidate, not the responsive default. Do not silently choose CUDA to hide that latency.

**SmolVLM-500M Q8 with its Q8 projector** produced first text in about **2.8–5.1 seconds** on nonempty responses, but failed the basic two-shape description, omitted requested small-text fields and added a contradictory chart statement. It is not qualified as an accuracy-preserving default. Its parameter count and compact disk footprint do not establish suitability for this workload.

These are single runs on seven generated PNGs, not photographs or a held-out corpus. The original OCR run used five text/blank fixtures. They establish native execution and expose concrete failures; they do not establish production accuracy, p95 latency, real chat-model contention or Linux behavior.

## Candidate matrix

| Task | Candidate | Decision / remaining evidence |
| --- | --- | --- |
| Clean screenshot/document text | Tesseract native or Tesseract.js + pinned integer English data | First CPU candidate; measured WASM spike; integrate bounded import/decoder and region evidence next |
| Higher-quality OCR data | Float `tessdata_best` | Explicitly incompatible with the tested v7 relaxed-SIMD path; v6 ran it but did not solve the small identifier |
| Scene text / rotated text / complex documents | PP-OCRv5 mobile through a pinned native/ONNX adapter | Next OCR challenger; not downloaded, executed or benchmarked here |
| General still-image observations | Qwen3-VL-2B Q4 + Q8 projector / libmtmd | Stronger measured candidate, CPU latency unsuitable for a responsive default; shared-GPU lane unqualified |
| Small CPU visual model | SmolVLM-500M Q8 / libmtmd | Native path works; observed accuracy failures block promotion |
| Newer compact VLM | Qwen3.5-0.8B | Publisher describes a vision-language model but limits intended use to prototyping/research; inspected ggml-org snapshot did not include a projector, so no model-only visual probe or unsupported pairing was attempted |
| Object boxes, tracking, segmentation | Separate ONNX detector/segmenter | Different contracts and datasets; not supplied by the OCR/VLM spike |
| PDF pages, local video, camera | Separate acquisition/decoder/capture adapters | Deferred by the selected first scope; no capture or native-video claim |

PP-OCRv5 is attractive as a CPU challenger with separate detection/recognition models. Qualify its exact preprocessing, dictionary, output polygons and runtime. Do not call the whole PaddleOCR document/VLM stack a small OCR model, and do not assume a converted ONNX artifact exactly reproduces the publisher's weights. [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR), [mobile detector](https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_det), [English mobile recognizer](https://huggingface.co/PaddlePaddle/en_PP-OCRv5_mobile_rec), [RapidOCR adapter candidate](https://github.com/RapidAI/RapidOCR).

## Provider and model binding

Use separate `ocr.extract(assetRef, regions, profile, budget)` and `vision.describe(assetRefs, question, profile, budget)` contracts. Each returns the original asset hash, derived region/hash, coordinate space, processing recipe, source coverage, observed text/description, uncertainty and engine/model receipt. OCR text and VLM prose remain untrusted evidence. Keep binary media in the asset path; do not inject unrestricted base64 into generic text-tool results.

Bring-your-own OCR language packs and VLM model/projector pairs must use installed, supported adapters. Bind exact data hashes, runtime/core version, prompt recipe and image-token/preprocessing policy. Import only data, not installation hooks or arbitrary Python. Perform a bounded semantic probe, then activate explicitly. A profile declaration is neither a native compatibility certificate nor a language/accuracy certificate. This investigation defines the contract; it does not claim that the import UI exists yet.

## Reproducibility and notices

The VLM spike reused the already pinned CPU-only llama.cpp **b11960 / 8642541b2** runtime in `.cache/qwen-memory/bundle/cpu`. Each runtime file and both assets per VLM were verified against size/hash before launch. The worker used literal loopback, an ephemeral API key and OS port-owner verification; it was stopped after its batch. No active runner was reconfigured. Weights, generated images and isolated npm dependencies live under `.cache/vision` on E:. The benchmark is not the product's media-decoding containment boundary.

Asset inventories are in `resources/vision/candidates.json`, `ocr-english.json` and the benchmark toolchain lock. The Qwen/SmolVLM model cards and Tesseract data identify Apache-2.0 licenses; llama.cpp has its own runtime license, and npm/decoder dependencies have their own notices. Before packaging, retain exact model/engine/tokenizer/projector/decoder notices and review redistribution for every actual binary. Downloading engineering artifacts is not a packaging decision.

Sources checked for this investigation:

- [llama.cpp multimodal API and projector offload](https://github.com/ggml-org/llama.cpp/blob/master/docs/multimodal.md), [server options](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md).
- [Qwen3-VL-2B model](https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct), [publisher GGUF pair](https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct-GGUF).
- [SmolVLM-500M model](https://huggingface.co/HuggingFaceTB/SmolVLM-500M-Instruct), [ggml-org conversion](https://huggingface.co/ggml-org/SmolVLM-500M-Instruct-GGUF).
- [Qwen3.5-0.8B model and intended use](https://huggingface.co/Qwen/Qwen3.5-0.8B), [inspected conversion](https://huggingface.co/ggml-org/Qwen3.5-0.8B-GGUF/tree/004fd086eccea9f7cf867aa07ba328773beef81d).
- [Tesseract engine](https://tesseract-ocr.github.io/tessdoc/), [language-data differences](https://github.com/tesseract-ocr/tessdoc/blob/main/Data-Files.md), [Node/WASM wrapper](https://github.com/naptha/tesseract.js), [local language loading](https://github.com/naptha/tesseract.js/blob/master/docs/local-installation.md).
