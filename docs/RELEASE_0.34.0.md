# Inferint 0.34.0

Adds short-clip motion analysis in Co-work: 1–30 seconds at 2 or 4 FPS, CPU object detection, heuristic track IDs, timestamped movement/stopping/entry/loss and scene-change candidates. Object boxes appear on matching timestamp previews. Search, read aloud and add-to-draft retain source binding.

Optional sequence interpretation follows the existing resident-first/Gemma/custom Vision selection and is labeled separately from measured candidates. The detector uses a local CPU/WASM worker, preserving GPU capacity for the resident and secondary vision models. Its idle prompt and unloading follow the existing 30-second plus 60-second policy; Stop and capability changes cancel owned work.

Qualification includes 726 regression tests, actual WASM detection/tracking on a translated photograph and a pedestrian clip, packaged motion/idle/cancel checks, and actual Qwen resident/Gemma GPU sequence interpretation while the resident continues responding. Shared video/audio, speech and Co-work checks retain their own receipts. See [motion validation](qualification-0.34.0/motion-validation.json) and [usage and limits](MOTION_VIDEO.md).

Tracks and event times are estimates. Supported-class detection can miss or misclassify objects; camera rotation, zoom, parallax and occlusions can defeat association and compensation. This release does not establish physical speed, identity or verified complex actions. Linux execution remains unqualified. Keep the 0.33.0 executable for rollback; deployment preserves the normal conversation and runner profile.
