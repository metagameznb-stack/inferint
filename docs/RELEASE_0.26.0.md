# Inferint 0.26.0

Installed locally on 2026-11-18 through the normal E: launchers. This release replaces immediate idle unloading for owned speech and vision models with a non-blocking prompt.

- After 30 seconds inactive, ask whether to unload the model. Prompts are visible from any workspace view and offer Unload now or Keep until needed.
- Unload now closes that idle worker immediately.
- With no answer, retain the worker for another 60 seconds, then unload it. Another function's resource demand can reclaim idle workers sooner.
- Keep until needed retains the worker beyond the timeout, while allowing resource handoff. Reuse dismisses any old prompt and starts a new idle period after the work finishes.
- Active capture, playback, setup and vision analysis are protected. A stale response cannot unload a reused worker. The resident LLM remains outside this idle manager.
- Chat execution, memory/embedding requests and cross-function speech/vision requests reclaim idle secondary workers. Stop, Clear, source changes, disable, shutdown and GPU-reserve protection retain their immediate behavior.

The policy and timers live in the shared runtime; expiration does not depend on a renderer countdown or a user response. Prompt state comes from the runtime after a reload. The countdown updates without rebuilding focused buttons. No microphone audio, image or user message is needed to render or answer an idle prompt.

Validation and deployment receipts are under qualification-0.26.0. The [650-test regression suite](qualification-0.26.0/tests.log) passed with zero failures/skips/cancellations, including deterministic tests of exact 30/60-second deadlines, keep/unload choices, reactivation, stale responses, active-work protection, resource handoff and timer cleanup. Focused idle/vision tests also passed after adding resource handoff to compatible-model import. Source and packaged resource integrity checks remain mandatory before promotion.

See [speech usage](SPEECH_MODELS.md) and [vision usage](VISION_MODELS.md). The previous deployment and its profile backup are retained when updating. Windows x64 packaging is qualified; native Linux integration remains pending.

Final [packaged acceptance](qualification-0.26.0/packaged-c3db965e/vision-release.json) passed with real CPU/GPU workers, painted prompts, immediate unload choice, keep choice, an unanswered 60-second grace period, resource-driven reclamation through a vision request, and no renderer errors or surviving owned workers. [Prompt screenshot](qualification-0.26.0/packaged-c3db965e/idle-model-prompts.png). [170 source files match the app archive](qualification-0.26.0/package-integrity.json); [495 pinned resources match](qualification-0.26.0/resource-integrity.json).

[Deployment receipt](qualification-0.26.0/deployment.json) confirms the conversation-history and runner-setting hashes are unchanged. Profile backup: .change-backups/before-0.26.0-495fdd42/desktop-data. The previous 0.25.0 directory is retained. The installed Speech page was visually verified; speech stayed disabled and no message, microphone recording or normal-profile inference was requested during installation.
