# Runner settings dashboard — Inferint 0.3.1

The baseline Dashboard now includes grouped cards for context/concurrency, generation defaults, compute/acceleration, KV cache, model/reasoning, input/tool-template capabilities, sampling/repetition and server/access flags. Additional defaults and unmapped flags expand on demand. The live Qwen/llama.cpp installation currently exposes 83 rows across nine cards; counts depend on runner evidence.

Every row identifies its evidence: runtime report, server-reported generation default, observed launch request, or unknown. Requested total context and reported per-slot capacity are separate rows; Inferint never silently divides one to manufacture the other. Unsupported KV precision, CPU threads or GPU offload state stay unknown when not reported. Presence-only flags show Present alongside their exact flag, preserving --no-* semantics. Raw sentinels and false/zero values remain intact. Unmapped CLI flags have no inferred meaning/range.

Server generation defaults are not necessarily what Inferint sends. The explanatory panel describes streaming and reply-budget overrides. Tool availability belongs to Inferint's enabled capabilities. Vision/video capability reports are not evidence that Inferint's UI currently supports those inputs. Launch flags are not independent proof of active backend state. Unknown schema/type/range information remains unknown; the cards add no editing authority.

Cards refresh with the existing 15-second environment observation cycle; the host metrics still refresh every five seconds. Offline observations have a stale banner. Expanded sections persist across refresh. No runner flag, process, profile ownership or model-server configuration is changed by this feature. Existing verified editing remains under advanced Managed runners, for Inferint-owned runners only.

Validation: 42/42 automated tests, including five new provenance/capacity/missing-data/flag/stale cases. Native Electron and packaged checks use the real loaded Qwen3.5-4B server on localhost:8082, plus rendered screenshot review. Evidence is in docs/evidence/runner-dashboard. Linux native validation remains pending.

The 0.3.1 desktop launcher uses E:/agent/inferint/desktop-data, initially copied byte-for-byte from the idle 0.3.0 desktop data directory, with the original retained. Use Start-Inferint.cmd for subsequent launches. The model runner was not restarted or reconfigured.
