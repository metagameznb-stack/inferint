# Other-runner validation — 2026-11-07

Inferint 0.10.0, native Windows, RTX 5070 Ti 16 GB, 128 GB RAM. Existing installations reused; no runner upgrades or application code changes. Models, downloads, scripts and evidence remain on E:.

| Runner | Model | Discovery / dashboard | Streaming chat | Native reload + checkpoint + recall | JSON Schema | Tool call emission | Reasoning output | Vision |
|---|---|---|---|---|---|---|---|---|
| LM Studio llmster 0.0.25+1 / backend 2.41.0 | Qwen3.5-4B Q4_K_M + F16 projector | Pass | Pass | Pass | Pass | Pass | Pass | Failed: 180-second timeout |
| Ollama 0.40.12 | qwen3.5:4b (new download, approximately 3.3 GB) | Existing 0.8B adapter passed; 4B inspected through control service | Pass | Pass on both 0.8B and 4B | Pass | Pass | Pass | Pass: identified a red test image |
| Strata engine 0.1.45 | Existing Qwen3.8-Flash-Next IQ3_S | Pass | Pass | Pass | Not exercised | Not exercised | Not exercised | Disabled / unavailable in lab profile |

## Observations and boundaries

- Qwen3.5 4B was selected for shared vision, tool-use and reasoning coverage. LM Studio's existing downloaded GGUF and projector were reused; Ollama's official 4B artifact was downloaded and SHA256-verified by its pull operation. Ollama storage: E:/agent/runner-lab/ollama-models. Strata uses its specialized existing model/pack rather than claiming arbitrary GGUF compatibility.
- LM Studio rejects response_format.type=json_object. Its documented json_schema format passed. Ollama passed both formats. Tools tests validate structured function names/arguments; they do not execute a real weather tool or validate a full agent loop.
- LM Studio vision reached 47.2% prompt processing and timed out at 180 seconds. Other requests queued behind it. The same generated 64x64 red PNG passed on Ollama. Root cause is not established; do not label LM Studio vision unsupported generally or treat advertised support as successful validation.
- JSON-schema and reasoning tests passed after LM Studio was unloaded/reloaded. Reasoning tests required a correct final arithmetic answer and a nonempty separately returned reasoning field. This is basic protocol coverage, not a reasoning-quality benchmark.
- Strata initially refused loading with 2637 MiB free VRAM versus the lab guard's 12000 MiB requirement. Sequential testing unloaded test models and temporarily stopped the verified, idle llama.cpp process. Strata then passed real inference, reload, checkpoint equality and identifier recall.
- The active llama.cpp launch recipe was archived, restored in a finally block, and checked afterward: exact argument equality and /health status=ok. Original process 20124 was replaced by restored process 30340. Strata ended unloaded with its API available. LM Studio was restored with the configuration captured before sequential testing (8192 context, one slot). Its reload test intentionally changed the earlier 4096 context to 8192. Ollama 4B passed reload/recall and can idle-unload normally.
- API listeners checked: 127.0.0.1 only. No firewall changes, external exposure, drivers, startup registrations or user chat changes.
- Inferint automated regression suite: 106 passed, 0 failed. Linux, other versions, extended context, concurrent-load stability, full tool loops and vision failure diagnosis remain unvalidated.

## Reproduction and evidence

- E:/agent/inferint/test/live-runner-adapters.cjs <runner>
- E:/agent/inferint/test/live-control.cjs <runner> <port> <model> (disruptive opt-in integration test; uses isolated conversation stores)
- E:/agent/runner-lab/feature-validation.py
- E:/agent/runner-lab/extended-features.py
- E:/agent/runner-lab/sequential-strata.cjs (temporarily unloads/pauses test runners and restores captured configurations)
- E:/agent/runner-lab/verify-restoration.cjs
- E:/agent/runner-lab/evidence/feature-validation/*.json
- E:/agent/runner-lab/evidence/{lmstudio,ollama,strata}.json
- E:/agent/runner-lab/control-{lmstudio,ollama,strata}/live-control.json

Official references: https://ollama.com/library/qwen3.5 ; https://lmstudio.ai/docs/developer/openai-compat/structured-output ; https://github.com/Niko1221/Strata . Actual observations above apply to installed versions, not all versions covered by current documentation.
