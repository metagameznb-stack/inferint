# Combined video/audio timeline

Approved after the owner selected this as the next Co-work increment.

- One explicit local-video request selects a 1–60 second interval, 1–12 sampled frames, a question and existing Vision/Speech routes. Frames appear incrementally; the same interval is decoded silently and transcribed afterward. No microphone or extra model is introduced.
- Join exact decoded frame points and an audio-excerpt interval in one source-bound timeline. Label excerpt-level timing, unsampled motion, missing modalities and partial results. Do not invent word timestamps or cross-modal causal conclusions. Retain model/provider and content provenance.
- Preserve existing standalone frame and audio actions, read-aloud by retained IDs, deliberate draft insertion, resident/Gemma/custom routing, headroom and idle policy. Combined drafts preserve ordering, range, status and coverage.
- Bound analysis to five minutes, yield to active speech/vision jobs, and cancel decoding/inference on Stop, source replacement, window hiding, revocation or quit. Late work must not restore cleared evidence. Failure in one modality can leave useful evidence from the other.
- Test interval/coverage ordering, partial failure and cancellation; actual MP4/WebM decoding and fractional intervals; real STT and routed vision with controlled fixtures; packaged playback/draft integration, regression, integrity and profile-preserving deployment.

Physical-device and native Linux qualification remain separate. This increment analyses sampled visual evidence plus one transcript, not continuous motion or word-aligned audiovisual events.
- Completed and installed 0.30.0. Combined timeline, partial evidence, decimal bounds, draft/read-aloud integration and cancellation are implemented. 688 regression tests and final packaged Co-work/Vision/Speech/idle checks passed. Real Gemma/Nemotron combined analysis passed with the saved Qwen resident; fractional MP4/WebM decoding and pinned-source/resource integrity passed. Retry completed the interrupted installation; normal-profile conversation and runner hashes were preserved. See ../RELEASE_0.30.0.md.
