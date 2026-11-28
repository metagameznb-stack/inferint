# Inferint 0.33.0

Adds segmented local-video analysis beyond the prior 60-second combined limit,
with intervals up to two hours, bounded overlapping audio chunks and up to 120
sampled frames. Results appear incrementally; pause/resume retains completed
evidence within the session. Failed chunks and codec-tail gaps remain explicit.

Adds literal timeline search, pagination and source-bound timestamp frame previews.
Earlier completed transcripts remain available to read aloud. Existing resident,
Gemma/custom, CPU/GPU reserve, idle policy and private diagnostic logging apply.
See [LONG_VIDEO.md](LONG_VIDEO.md) for usage and limits.
