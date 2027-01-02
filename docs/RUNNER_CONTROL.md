# Synchronized runner control — Inferint 0.5.0

Open Dashboard > Runner controls > Enable scoped controls. Discovery does not authorize writes or process control. The desktop confirmation names the endpoint/model and scope. Select settings, review the concrete preview, then confirm the checkpoint/apply operation. Refresh/discard draft rereads current observations. Re-authorize after a process replacement or recovery review.

## Supported controls

| Runner | Editable runner settings | Lifecycle |
|---|---|---|
| llama.cpp, direct Windows process | Total context (1024-65536), slots (1-8), CPU threads (1-256), conservative Inferint policy bounds | Stop and relaunch the specifically authorized process; verify new PID, model ID, context, slots, and launch threads |
| LM Studio / llmster | Instance context (512-65536), concurrent predictions (1-16), mixture-of-experts limit (1-512), evaluation batch (32-4096), Flash Attention, KV GPU offload | Native selected-instance unload/load; API daemon stays running |
| Ollama | Context and other model/server configuration remain read-only in this slice | Native selected-model unload/load; daemon stays running |
| Strata | Engine launch/config settings remain read-only here; existing owned-profile advanced editor remains available | Native selected-engine unload/load; API server stays running |

All four support Inferint-scoped temperature and Top P overrides on subsequent shared OpenAI-compatible chat requests. These are not writes to runner global defaults, and do not change an already-running generation. Blank a selected request-override field to return to the runner default. Other exposed settings remain read-only until a validated writer and verification path exist.

Editable policies live in schemas/control-settings.json and each schemas/runners/*.json control block. Their numeric ranges are conservative editor policy, not runner maxima or hardware guarantees. Observation schemas keep requested/configured/model-metadata/runtime evidence distinct.

## Synchronization and transaction

The 15-second reconciliation cycle updates control observations and records outside changes. Requested values, observed values, request overrides and conflicts stay separate. No silent overwrite resolves a conflict. A preview expires after five minutes and is rejected if its baseline changed. Active Inferint requests and available native activity reports block disruptive operations; where a vendor does not expose other clients' activity, native busy/error behavior remains the boundary.

Apply validates, locks the endpoint, checks conversation fit, writes an atomic conversation checkpoint and transaction archive, performs the native reload or verified process restart, verifies, then commits. Failures trigger restoration and verification of the previous state. Failed restoration enters recovery-required, blocks sends/mutation and exposes the checkpoint. An interrupted transaction never automatically restarts an unverified process; re-authorization requires owner review. Known last-loaded configuration is retained when a vendor unloads a model.

For an unloaded model with unknown active context, the service checkpoints first, loads without sending conversation data, then checks observed capacity before committing. A context reduction that does not fit the conservative chat budget is rejected; the transaction does not compact or truncate history.

## Conversation continuity

Checkpoints include the exact persisted messages, summaries, tool results, model/connection information and interrupted-output metadata. Existing conversation IDs and transcripts are preserved. Subsequent requests replay eligible conversation history using the existing chat client. Failed/interrupted assistant outputs are retained for display but are not silently completed; pending tool calls or generations are never automatically re-executed.

This preserves durable conversation state. It does not preserve binary KV cache or in-flight inference execution. KV is rebuilt from history when the next request runs. A runner/model/tokenizer/context change can invalidate cached state. Existing chat compaction policy still applies to future requests independently; the control transaction itself never performs lossy compaction.

## Authorization and runner-specific limits

Direct llama.cpp management requires an accessible Windows PID, process creation time, executable and full non-secret command line. Model/projector/template paths must be absolute. Redacted credentials or ambiguous process metadata prevent reconstruction. Every stop rechecks identity; a replacement PID/start time requires re-authorization. Relaunched children use file-backed logs and detached background execution so closing the harness is not intended to terminate the runner. This is distinct from the older managed-profile recovery supervisor; general automatic recovery remains later work.

LM Studio reload carries forward the complete reported instance configuration, including parallel count and the mixture-of-experts limit, rather than using defaults. The installed build accepted and echoed parallel even though the public request documentation omitted it; num_experts is documented in the public load request and instance configuration. Concurrent predictions and the expert limit are explicit editable controls since the 2027-01-02 control-surface increment; both are verified against the reported instance configuration after reload. Preserved fields and explicit changes are verified; another build that drops a field can reject/require recovery rather than being declared compatible. KV cache quantization, GPU split and speculative decoding remain outside this control surface: they are load-config fields of the native SDK configuration (written through the SDK-aware optimization bridge with full-config hash verification), not documented fields of the public REST load request, and the public instance configuration does not report them back for verification. Device placement is not independently verified by its public API. A vendor-assigned instance identifier is remapped to the existing conversation, retaining the same authorized model key and checking architecture/quantization/size metadata. This does not attest exact weight-file contents.

Ollama reload checks model manifest digest and active context. This slice does not mutate Modelfiles/tags to change context. Strata reload respects its configured free-VRAM guard and can fail with 503; it does not disable that guard or edit the original run config. Unsupported launch settings can still be edited only through the pre-existing explicitly owned runner profile workflow.

Process metadata, API response/model IDs and file paths are evidence, not cryptographic identity attestation. Native Linux control is not validated. No service, firewall, driver or network-sharing changes were made.

## Validation and evidence

68 automated tests pass: checkpoint integrity including summaries/tool records, live overrides, stale previews, external conflicts, context refusal, busy requests, failed apply/rollback, serialized transactions, interrupted recovery, creation-time changes and redacted recipes. Existing adapter/transaction tests remain passing.

Real live tests passed for all four runners: checkpoint a conversation with INFERINT_MEMORY_7391, reload the model/process, then obtain that identifier from replayed history. llama.cpp additionally changed context 4096 to 8192 and threads to 4 on an isolated CPU process. LM Studio changed configured context 4096 to 8192, preserving reported settings. Native model reloads passed on Ollama and Strata. Strata was tested serially with GPU memory freed; the normal small-model services were restored afterward.

The source desktop control preview/apply flow passed with enabled fields and no renderer errors. Packaged verification reports and screenshots, real transactions and context checkpoints are retained in docs/evidence/runner-control. Tests use isolated profiles and synthetic conversation data, not the owner's conversation.

An initial LM Studio reload that omitted concurrency correctly failed verification when parallel changed, and its native rollback could not preserve the omitted field. The retained checkpoint and recovery state exposed that failure. The corrected driver carries the full configuration; the subsequent real reload/recall test passed. An initially unloaded Ollama model also exposed the need for the post-load capacity check, now tested.

## Sources

- https://lmstudio.ai/docs/developer/rest/load and https://lmstudio.ai/docs/developer/rest/unload
- https://docs.ollama.com/api/generate and https://docs.ollama.com/api/ps
- https://github.com/ggml-org/llama.cpp/blob/b11960/tools/server/README.md
- Installed Strata serve/server.py / serve/runconfig.py, engine 0.1.45; https://github.com/Niko1221/Strata/blob/main/docs/DETAILS.md . Newer online versions are not assumed equivalent to the installed build.
