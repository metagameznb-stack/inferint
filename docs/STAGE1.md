# Stage 1 — Inferint 0.3.0

Windows implementation, now validated with a real loaded llama.cpp model; native Linux acceptance remains pending.

## Delivered

- Explicit Discover environment action. Only documented loopback ports are inspected; failed discovery exposes “Failed to find model” and a numeric port retry.
- Evidence review and confirmation before connecting baseline chat. Captures endpoint, API model IDs, version/context where reported, socket owner PID, executable, redacted CLI arguments, accessible JSON --config declarations and model-path evidence. Unknowns remain null with source/reason; disk declarations do not prove active settings. API shape classifies a runner but does not attest its binary identity.
- One machine profile at `<data>/environment/approved.json`, also in atomic application state. Approval rechecks process/model identity and review age. Approval grants no process ownership or launch permission. Reconnect queries only that endpoint; changed model IDs require review. Offline observations are marked stale.
- Prompt and Dashboard baseline, independent of LLM-written UI. Existing advanced features remain behind an explicit toggle. Baseline tool use is disabled even when old extension flags persist.
- Independent CPU time-delta utilization, available/total RAM and supported GPU counters. Native NVIDIA readings include VRAM, utilization and driver. Windows display-controller fallback supplies identity/driver with memory unknown. Linux /proc/DRM adapters are fixture-covered; missing providers show unknown rather than zero. Sampling is every five seconds; endpoint refresh every fifteen seconds, without overlapping cycles.
- Versioned environment service separated from Electron, exposed through existing sender-checked preload IPC. Discovery/approval/reconnect/failure events are first-order JSONL audit artifacts. No new network listener or elevated service.
- Fixed the existing small-context chat blocker: reply reserve now scales to one quarter of reported context, capped at 4096; conservative preflight includes system text. This is an estimate, not tokenizer-based accounting.

## Validation

37/37 Node tests pass on Windows: previous runner transaction/rollback coverage plus discovery, explicit approval, persistence, invalid port, access denied, secret redaction, stale/offline/model-change states, CPU/GPU unavailable data, Linux socket/process fixtures and small-context chat budgeting.

Both source Electron and the packaged 0.3.0 executable pass first-run/manual-port/streaming and persisted-profile restart checks with no renderer errors and zero Inferint-owned model processes. The fixture PID remained unchanged across harness restarts and was stopped after testing. The Windows NSIS installer was built successfully; its SHA256 is in dist-0.3.0/SHA256SUMS.txt.

Native Electron tests use an isolated local API fixture on port 18763. This is a deterministic llama.cpp-shaped HTTP/SSE fixture, not a loaded inference model. Native Windows process capture identifies the real fixture PID and command line. The flow tests failure/manual port retry, evidence confirmation, streaming INFERINT_STAGE1_OK, independent CPU/RAM/NVIDIA monitoring, two baseline navigation pages, and restart/reconnect with zero Inferint-owned model processes. Reports and screenshots are retained in `docs/evidence/stage1/`; isolated raw application data stays under the Stage 1 smoke directories on E:.

A read-only check of port 8080 returned no model; the failure UI behaved correctly. No existing model server was modified or restarted. The next validation run installed official llama.cpp b11960 and Qwen3.5-4B Q4_K_M plus its F16 projector on E:. Real chat, JSON, tool-call generation, vision, thinking, two simultaneous requests, and packaged Inferint discovery/manual retry/approval/chat/reconnect passed. Evidence: `docs/evidence/stage1/windows-real-llama-first-run.json`, `windows-real-llama-restart.json`, and `qwen-real-capabilities.json`. The real server remained at PID 11320 across Inferint restarts, with zero Inferint-owned processes. Linux process/GPU code was tested with fixtures only; Linux packaging/native testing remains pending.

## Boundaries and next acceptance

Discovery supports unprotected loopback APIs exposing /v1/models. First-run credentials, custom API subpaths, IPv6-only endpoints and remote endpoints are not part of this wizard; advanced connections retain earlier support. Optional metadata access can fail under OS permissions. No silent process takeover or launch-command reconstruction occurs.

Still required for full cross-platform Stage 1 acceptance: native Linux permission/process/GPU behavior and target Linux packaging. Real loaded llama.cpp discovery and inference are now validated on Windows. Service account hardening, secure daemon transport and OS startup supervision belong to later slices. Real token accounting and robust long-context compaction remain Stage 4 work.

## Revert and isolation

0.3.0 packages into dist-0.3.0; earlier builds and data remain separate. Test runs set INFERINT_DATA_DIR to dedicated directories. Keep a copy of existing application data before upgrading. Returning to an older executable does not remove the approved profile; old versions do not enforce the new baseline approval gate. Source document remains unchanged in docs/reference.
