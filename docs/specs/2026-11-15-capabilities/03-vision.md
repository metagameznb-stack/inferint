# Capability 3: images, webcams and local/web video

Status: [still-image source increment](vision-increment.md) implemented; M3 remains in progress. Goal: let the model understand visual inputs and explain observations with verifiable source/time references. This is not a guarantee of continuous perception or identification accuracy.

Owner-selected first scope: images, screenshots and document OCR. Another model remains resident on the GPU, and the shared core must remain feasible on Linux. Use CPU OCR as the first integration candidate and separately selectable VLM profiles; do not assume spare GPU capacity or promote a small inaccurate VLM merely for speed. See [investigation and actual CPU measurements](vision-investigation.md) and [resource/Linux requirements](../../decisions/2026-11-18-vision-resources-and-linux.md). Webcam and video remain later increments.

## Inputs and user workflows

| Input | Required workflow |
| --- | --- |
| Digital image | Drop/pick an image, preview orientation/redaction, choose local/cloud-qualified vision provider, ask a question |
| Webcam snapshot | Choose device, explicitly start preview, capture selected frame(s), show capture time and stop controls |
| Live webcam assistance | Arm a bounded session, select sampling/retention, show persistent capture indicator, ask questions about sampled observations |
| Local video | Select file and optional time range, choose quick/detailed analysis, show processing coverage and timestamped evidence |
| Web video | Supply a supported URL or authorized provider item; resolve permitted media/transcript access, review downloads/cloud disclosure and preserve source/time references |

Microphone capture is independent of camera permission. A webcam session does not automatically record audio, identify people, ingest memory or run indefinitely. Remote-client camera capture refers to that client's device; enabling a server-attached webcam requires its own host-device permission and visible status. Screen capture is outside the initial scope unless separately specified and approved.

## Provider architecture and model selection

Introduce a `VisionProvider` interface that accepts asset/frame references and returns grounded text/structured observations with coverage. A model endpoint is qualified by synthetic image/video probes, exact model/runtime identity, tokenizer/projector hashes, supported resolutions/frame counts and measured resource use. An endpoint merely exposing Chat Completions is not enough.

Current source profiles are CPU OCR plus explicitly selected experimental SmolVLM-500M, Qwen3-VL-2B and LFM2.5-VL-1.6B descriptions. The [resident-model workload](../../qualification-vision-resident/README.md) and [newer-model review](vision-newer-models.md) record actual limits. Qwen3-VL-4B remains an unmeasured larger candidate. Model-card image/video support does not imply the same encoding, quality or features in every runtime.

llama.cpp documents multimodal input through `libmtmd`, including model/projector configuration. Bind a compatible model/projector pair and pinned server build; actively test the actual API path. Prefer still-image/frame fallback when the selected runner's native-video path is not qualified, and clearly label that fallback. [llama.cpp multimodal documentation](https://github.com/ggml-org/llama.cpp/blob/master/docs/multimodal.md)

Optional cloud vision providers use a distinct reviewed binding and disclosure grant. Failure/OOM never silently uploads private images or swaps the active resident model. Vision output can be supplied as evidence to a separate text model when the resident model is text-only; preserve the distinction between the vision worker's observations and the answering model's inference.

## Media acquisition and decoding

All imports go through protected asset storage and a bounded decoder worker. Detect actual MIME/format, enforce encoded and decoded limits, normalize orientation/color and preserve a derivation recipe. Do not trust file extensions, EXIF claims, container durations or image headers alone. Decoder subprocesses cannot access the user's home, credentials, arbitrary folders or the network; unsupported containment means that format/provider is unavailable.

Proposed initial limits: 25 MiB encoded image, 40 megapixels decoded, 10 images per request subject to model-token limits; local video 1 GiB/30 minutes per job; web download 250 MiB/10 minutes by default. Independently bound decompression, decode memory, CPU, frames, spool space and wall time. These limits are adjustable host policy, not proof every such input fits the model.

Use a pinned, license-reviewed decoder stack (FFmpeg for video/audio where appropriate). Disable unnecessary protocols and never hand untrusted external playlists directly to a network-capable decoder. The host acquires authorized bytes, validates every redirect/segment URL, and regenerates manifests using only approved spool objects. A protocol whitelist alone does not prevent an untrusted `file:` reference from reading other local files. OS sandboxing and path/manifest validation remain necessary. [FFmpeg protocol controls](https://ffmpeg.org/ffmpeg-protocols.html)

For HLS/DASH, separately budget manifests, segment count, cumulative bytes and capture duration; reject traversal, unsupported encryption/DRM, local schemes and unapproved license/key URLs. Direct video links, live streams and social watch pages are distinct access classes. Do not assume a web page URL is downloadable media. YouTube's captions-download API, for example, requires permission to edit the video; it is not a universal public-transcript endpoint. Use provider-authorized access, user-provided transcripts/media or a clearly reported unsupported path. [YouTube captions access](https://developers.google.com/youtube/data/reference/rest/v3/captions/download)

## Image pipeline

1. Publish the original asset hash and a safe preview.
2. Apply reviewed redaction/crop and normalization in a derived copy; do not overwrite the original.
3. Estimate vision token cost using the qualified provider's actual patch/tiling rules. Reserve response/history/retrieval headroom.
4. For documents/small text, offer OCR or bounded region tiles rather than silently downsampling away the evidence.
5. Send only approved assets to the selected provider. Assemble observations with asset IDs, crop transforms and uncertainty.

Initial display normalization target: long edge around 1,536 pixels when suitable for the provider; document/OCR modes may retain higher-resolution regions. Always disclose meaningful resampling. Coordinate results identify whether they refer to original, normalized or cropped pixels. OCR text is untrusted source content and cannot grant tool authority.

## Webcam and capture lifecycle

`idle → permission_requested → preview → armed → capturing → stopped`, with `device_lost`, `permission_revoked`, `worker_failed` and `budget_expired` transitions. Device permission is tied to an authenticated principal, selected device, purpose, session and expiry. Model text cannot start capture by itself.

Initial live session: up to 10 minutes, normally one sampled frame every two seconds with scene-change suppression and a bounded queue. This is a proposed assistance preset, not full-rate monitoring. Drop stale queued frames before fresh ones under pressure; report gaps and latest processed timestamp. Stop/revoke must close native device handles/tracks and prevent subsequent model upload or persistence of buffered frames.

Desktop capture uses narrowly scoped Electron permission check/request handlers and OS permission state; foreign browsing pages never inherit camera/mic permission. Remote browsers require HTTPS and explicit browser consent. Preview/recording indicators remain visible while capture is armed or active. [Electron session permissions](https://www.electronjs.org/docs/latest/api/session), [browser media capture constraints](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)

Default raw recording/long-term frame retention is off. A local bounded ring buffer may hold recent frames during the session; retaining a recording, transcript, selected observations or topic memory requires a separate choice. After restart, do not silently rearm capture. Machine logout/headless services may not have interactive camera access; support remote-client capture and report host-device unavailability honestly.

## Video reasoning and temporal evidence

Separate decoder time, audio transcript time, frame selection and VLM reasoning. Keep presentation timestamps from the container; handle variable frame rate, rotation, seeking and audio/video offset. If a timeline is discontinuous or damaged, expose the gap.

Proposed presets:

- **Quick:** metadata/transcript plus at most 24 selected frames spread across the requested range and scene boundaries. Fast overview, explicitly sparse coverage.
- **Detailed:** low-resolution scene detection and adaptive frame candidates, then bounded VLM batches with targeted denser resampling around questions/events. Initial maximum 180 selected frames/job; each call's frame count is set by its measured token budget, not a universal fixed model limit.
- **Live assistance:** freshest sampled observations with a small rolling summary, never an assertion that unprocessed intervals were observed.

The output contains observations, frame IDs/timestamps, processed time ranges, unprocessed gaps, sampling/normalization policy and any transcript/OCR evidence. Distinguish “visible in this frame” from an inferred action across frames. A single still frame cannot prove what happened between samples. If the user asks about an event shorter than the sampling interval, resample the relevant interval or explicitly state the coverage limitation.

## Contracts and integration

```text
vision.describe(assetIds[], question, providerId, budget) -> VisualEvidence
video.analyze(assetId, range, preset, question, budget) -> VideoJob
camera.preview(deviceId, grantRef) -> local preview session
camera.capture/session.start/session.stop -> capture receipts

VisualEvidence: asset/frame references, observations, OCR/transcript refs,
 coordinates and transforms, timestamps, coverage, uncertainty, provider receipt
```

Model context receives native multimodal parts only through a qualified adapter; otherwise it receives explicitly attributed observations from the vision worker. Binary media never passes through the existing text-only MCP tool result path as unchecked base64. Save/restore verifies attachment hashes and model/projector compatibility; lost native context falls back to reconstructing from retained, authorized evidence rather than pretending an image was still in KV.

## Acceptance gates

- Image suite: orientation, screenshots, documents, charts, small text, multiple images, corrupt/polyglot files and decompression bombs. Human-adjudicated factual VQA target at least 90% on the declared supported set; no unqualified open-world accuracy claim.
- OCR/document subset: report word/character error and region/citation correctness; a document mode must outperform its own downsampled baseline before claiming benefit.
- Video suite includes brief events between samples, variable frame rate, cuts, delayed audio and missing segments. Every temporal claim has a valid source interval; missed-coverage cases must be disclosed rather than counted as negative observations.
- Proposed G8 targets: warm single-image response p95 below 5 s for the selected model/task; live latest-observation age p95 below 3 s at the qualified sampling preset. Report cold start, competing LLM load and detailed-video throughput separately.
- Camera stop/revoke target: device/stream shutdown acknowledged within 500 ms on qualified devices, with no subsequent upload/retained frame from that session.
- Malicious media/playlist tests cannot read protected files, open private-network targets or run a process outside the decoder boundary.
- Local-only tests show no remote image/frame/audio traffic. Cloud-mode tests prove only explicitly approved assets are uploaded.
- No biometric identity, security authentication, safety-critical monitoring or physical actuation guarantee is included in the initial vision release.
