# Short-clip motion analysis

In Co-work, choose a local MP4/WebM, select a 1–30 second interval, then **Analyse motion**. Choose 2 or 4 samples per second. Sequence interpretation is optional and uses the same resident-first/Gemma/custom Vision route as image analysis. Audio is separate; this mode does not start a microphone or camera.

The CPU detector uses TensorFlow.js 4.22 WASM (one thread) and COCO-SSD 2.2.3 with Lite MobileNet V2. Model weights and WASM files ship locally, with SHA-256 checks before serving them through a private, network-restricted worker origin. No runtime download is required. Its roughly 22 MB asset bundle adds no GPU model. The separate worker window is destroyed to release detector memory, leaving the selected video and retained numeric evidence available.

Objects receive heuristic track IDs, confirmed after three samples. IDs can change after occlusion, misclassification, or scene changes; they do not establish identity. The detector covers 80 common object classes and can miss or misclassify objects. Labels and confidence are estimates.

Movement and stopping candidates use normalized image coordinates after estimated background translation. Robust gray-patch matching excludes detected boxes and requires background support across the image. Scene/lighting change candidates reset association. Unreliable background registration suppresses object movement claims. Camera rotation, zoom, parallax, moving backgrounds, cuts and occlusions can still defeat these estimates. No physical speed, world-space trajectory, verified action recognition, or activity between samples is claimed.

The timeline separates measured candidates from **Model interpretation (unverified)**. The vision model receives a chronological contact sheet of at most eight annotated samples and bounded measured context. Model prose never creates verified movement events or control actions. Events identify supporting frame IDs. Evidence frame hashes cover decoded, resized RGBA pixels; the interpretation hash covers its annotated PNG sheet.

Search, timestamp previews with object boxes, read aloud, and add-to-draft reuse the existing video evidence flow. Yellow boxes indicate unconfirmed tracks. Preview boxes are shown only for matching analysed timestamps. Drafts remain editable and are not automatically sent.

Limits: 121 samples, 20 detections per sample, 64 track candidates, 200 events, a five-minute job deadline. Skipped track/event counts and uncertain registration intervals remain visible. Stop closes the decoder and detector, rejects late results, and removes session evidence. Disabling Vision cancels the job. Idle detector residency follows the shared 30-second prompt and further 60-second unanswered timeout; another function may reclaim an idle detector sooner. The resident LLM is never part of this unload lease.

The tracker and WASM detector use shared JavaScript/Chromium interfaces suitable for Windows and Linux. Qualification recorded here is Windows execution; Linux packaging and native adapter support still need platform qualification.

Sources: [COCO-SSD implementation](https://github.com/tensorflow/tfjs-models/tree/master/coco-ssd), [TensorFlow.js WASM backend](https://github.com/tensorflow/tfjs/tree/master/tfjs-backend-wasm). Fixture inputs are the TensorFlow model demo dog photograph and the OpenCV `samples/data/vtest.avi` pedestrian clip. The translated photo fixture tests image-space movement and stopping, not animal locomotion. These bounded checks are not a broad accuracy benchmark.
