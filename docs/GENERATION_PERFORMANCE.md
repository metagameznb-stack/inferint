# Generation and performance controls

## Request settings

Inferint exposes output token limit, temperature, Top P, Top K, Min P, repetition penalty/lookback, presence/frequency penalties and random seed. New sampling extensions are enabled for validated llama.cpp b11960; unmapped adapters show disabled fields with reasons. Temperature/Top P retain existing mappings. An explicit output limit is supported for adapters with known active context; clearing it restores Inferint automatic budgeting rather than copying an unlimited server default.

The selected output limit is the same value used by context display, preflight fit checking, compression final-fit validation and the actual max_tokens request. It is never silently clamped to the old 4096 budget. A context/slot shrink that would strand a persisted output override is rejected. Prompt fit is checked before inference; allowing a large output limit does not guarantee that the remaining input fits.

Top K is bounded by reported vocabulary size, repetition lookback by active/staged context, and output by active/staged context minus input room. Explicit runner capability limits further restrict these bounds. Other unreported ranges remain labelled editor policy. Request serialization uses an allowlist and cannot replace model, messages, streaming or transport fields. Request overrides do not mutate global runner defaults.

## Restart settings

GPU placement has automatic, all-layers and custom modes. Custom layer maximum uses observed GGUF block count plus the output layer. Hardware accelerator evidence and the installed runner's --list-devices probe are both required. A launch flag is not independent proof of actual GPU placement. Legacy launch values such as 99 remain visible as observed; Inferint never silently rewrites them to its normalized layer selector bound.

Logical batch size, physical micro-batch size and prompt-processing CPU threads are separate controls. Missing flags remain unknown instead of copying documented defaults. When either batch value is unknown, both values must be selected together. Physical micro-batch cannot exceed logical batch. Batch/thread ranges without explicit runner limits remain labelled policy; logical CPU inventory is advisory.

All restart changes pass review, configuration/history checkpoint, verified process restart, model health verification and rollback on failure. Flag readback verifies the launch request; runtime allocation/thread behavior remains unverified where the runner exposes no corresponding attributes. No dashboard view or request override automatically changes the user's current runner flags.

## Verification

Automated tests cover reservation/transport equality, context shrink, sampler mapping, explicit runner caps, model layer/vocabulary bounds, unsupported controls, batch dependencies and alias-safe flag rewriting. A separate local server validated custom GPU count, all-layer mode, batch 256/micro-batch 128, prompt threads 4, checkpoint retention and subsequent inference. Desktop tests stage every new sampling field, persist a 64-token limit and verify a 64-token context reservation, then stage performance flags without restarting the user's server.

The live output-limit test requested a 300-word story with a 32-token budget and reported exactly 32 completion tokens. The full automated suite passed 99 tests.
