# Vision alongside a resident model, Windows and Linux

Status: accepted resource/architecture constraint; [still-image source preview](../specs/2026-11-15-capabilities/vision-increment.md) implemented, 2026-11-18. The owner requested the same resident-GPU-model and Linux requirements as speech, then chose images, screenshots and document OCR first. [Investigation](../specs/2026-11-15-capabilities/vision-investigation.md), [engineering evidence](../qualification-vision/README.md).

## Default resource policy

Vision must not assume a spare GPU, replace the active text model, or load a second large VLM automatically. Use separate OCR and visual-understanding providers. OCR extracts text and coordinates; a VLM describes scenes, layouts and relationships. Return attributed evidence to the resident text model, including the image hash and region references. Do not present the text model as having directly seen an image when it received extracted observations.

The source default lane is on-demand CPU OCR, English initially, with compatible language packs selected explicitly. A general VLM remains a separately selected experimental profile. No VLM has been qualified as the default by the small engineering runs. A lightweight model that misses visible facts is not an acceptable substitute chosen merely to save memory.

For a CPU VLM, pin a CPU-only runtime and explicitly disable **all** GPU paths: text layers, vision/projector, KV cache and operation offload. The shared launch contract in `src/vision/launch.cjs` sets `--device none --gpu-layers 0 --no-mmproj-offload --no-kv-offload --no-op-offload --fit off`, bounded threads/context/image tokens and one parallel request. Setting only GPU layers to zero is insufficient as a resource policy. A runtime/model/projector pair still requires a real image probe; accepting these options is not a quality certificate.

CPU defaults preserve GPU capacity but still compete for CPU, RAM bandwidth, system memory and I/O with speech, embeddings and the chat runner. The source runs one bounded image job, gives authorized dictation/playback priority and unloads optional native vision workers after 30 seconds idle. It does not queue stale images or start warming providers at app startup. These policies do not establish latency under every combination of workloads.

Optional GPU vision requires a distinct, explicitly chosen binding and measured shared-workload headroom. Budget the resident model's weights, context-dependent KV, prompt/decode workspaces, any embedding model, speech allocations, display/driver use, VLM decoder, projector/vision encoder and image tiling. On integrated/UMA hardware, also budget shared system RAM and bandwidth; do not add separate VRAM/RAM totals as independent capacity. File sizes alone cannot establish feasibility.

OOM or slow inference must produce a visible result. Never silently upload private images, change the user's resident model/context/quantization, replace the selected provider, or claim missing image regions were examined. Reuse an existing multimodal chat endpoint only after its exact image path is probed and its owner grants that binding; a Chat Completions endpoint alone proves neither image support nor permission to reconfigure its runner.

## Models and portability

VLM profiles bind model **and compatible projector** hashes, runtime build/target, prompt/template recipe, image-token policy and task/language qualifications. OCR profiles independently bind engine/core build, language data and preprocessing. Imports contain model data, not Python hooks or arbitrary executable launch commands. Architecture compatibility, language declarations and actual language/task quality are separate checks. New architectures need adapters. The source now provides a profile-import UI and compatibility probe, with explicit selection afterward.

Keep the service, profile contracts, evidence records and renderer shared between Windows and Linux. Use portable native/WASM engines and OS-specific process supervision, decoder containment, filesystem permissions, package paths and secret storage. Do not make a Windows COM/WinRT OCR API, Windows GPU stack or .NET Framework host the shared-core dependency.

llama.cpp documents image handling through [libmtmd and llama-server](https://github.com/ggml-org/llama.cpp/blob/master/docs/multimodal.md); its native runtime has Windows and Linux build paths. [Tesseract.js](https://github.com/naptha/tesseract.js) offers a Node/WebAssembly path, with [local model loading](https://github.com/naptha/tesseract.js/blob/master/docs/local-installation.md). These support the design's Linux feasibility. They do not qualify this application's Linux decoder, package or desktop integration. The initial VLM benchmark uses a pinned Windows x64 CPU runtime and rejects other targets; the shared launch contract has target-separation tests.

Linux delivery needs separately pinned native executables and `.so` dependencies; lifecycle/parent-death and process-tree cleanup; `/proc` port-owner checks; a bounded decoder with restricted files and no network; Electron image import/preview; and tests on the supported Linux distribution/architecture. CPU is the baseline; CUDA, Vulkan and AMD/Strix Halo each need explicit separate qualification. No Linux tooling, VM, service or system permissions were changed for this investigation.

## First implementation and release gates

Implemented first source increment: one still image at a time, user-selected crop/rotation preview, explicit OCR or visual description, original/derived hash and transformation records, bounded worker, cancel/revoke, and reviewed evidence supplied to the chat draft. Raster PNG/JPEG only; add other formats only through qualified decoding. OCR receives normalized pixels with region mappings, not arbitrary paths or remote URLs. PDF page rendering is a separate adapter; Tesseract.js does not directly consume PDFs.

Keep original text and confidence/coordinates visible. Names, numbers and small identifiers need user review; do not silently repair `1/I/l` or similar glyphs using a model's guess. Confidence is an engine score, not a calibrated probability of correctness. A literal instruction printed in an image remains untrusted source content and cannot authorize tools, memory import or deletion.

Before claiming a responsive, accurate feature, run held-out real screenshots, documents, charts, photographs, rotation, low contrast, small type and adversarial/corrupt inputs. Measure CER/WER, critical identifiers and amounts, evidence coordinates, grounded VQA, blank-image hallucinations, decode memory/time limits, cancellation and worker cleanup. Run the same workloads with the real main model resident and actively prefilling/decoding, with speech enabled, on Windows and Linux. Report cold/warm latency and resource peaks rather than converting a seven-image smoke run into an accuracy percentage or p95 claim.

Webcam, continuous monitoring, video sampling, remote media acquisition, object tracking/detection models and PDF ingestion are later adapters. The source remains disabled until enabled explicitly; tests used synthetic images and did not enable the feature in the stable installed app. The saved resident-model settings and installed application remain unchanged.
