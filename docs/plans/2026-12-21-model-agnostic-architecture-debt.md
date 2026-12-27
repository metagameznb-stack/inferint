# Model- & Engine-Agnostic Architecture — Debt Record

Date: 2026-12-21
Trigger: Mike's standing directive — Inferint must remain model-family and inference-engine agnostic. Any model capable of tool use must be eligible for agentic workflows regardless of parameter count, architecture, quantization, or inference backend.
Scope of this record: **read-only audit** of product code (`src/`) against the nine architectural requirements below. **No product code was changed.** Qwen3-8B used in the current Windows qualification is a **test fixture, not an architectural dependency** — nothing in the sequence depends on its family or size.

## The nine requirements (Mike, 2026-12-21)

1. Consume standardized structured tool calls wherever the inference engine exposes them.
2. Normalize tool calls and tool responses into a canonical internal representation.
3. Support provider-specific and model-specific adapters where necessary.
4. Discover capabilities dynamically rather than relying on model names, families, or parameter counts.
5. Use capability testing to establish functional compatibility and execution reliability.
6. Remove hard parameter-count restrictions on tool use. Parameter count may inform recommendations but must never independently prohibit execution.
7. Keep permissions, execution safety, and human approval requirements independent of model selection.
8. Allow new models and inference engines to be supported without modifying the core agent orchestration system.
9. Distinguish model failures, inference-engine failures, chat-template failures, parser failures, and harness execution failures in diagnostic logs.

## Audit findings (per requirement)

**R1 — structured tool-call consumption: COMPLIANT.**
`src/core.cjs` `completeRequest`/`consume` reads the engine's structured tool-call deltas (`d.tool_calls`, `t.function.name` / `t.function.arguments`, indexed accumulation into `calls`) — not text scraping. `src/native-request.cjs` routes llama.cpp / LM Studio to `/v1/chat/completions` (OpenAI-style structured tools) and Ollama to `/api/chat` (native tools). The agent path has no text-parse fallback for tool calls.

**R2 — canonical normalization: COMPLIANT.**
`native-request.cjs` `normalizer()` plus `consume`'s `normalizeNative` rewrite engine-native frames into the canonical OpenAI-style `delta.tool_calls`; the executor (`src/tasks/executor.cjs:97-105`) consumes one canonical `result.tool_calls` shape.

**R3 — provider/model adapters: PARTIAL (debt D2).**
The adapter seam is transport-level (`mapping.transport` = ollama vs openai-compatible; SSE vs ollama frame parsing in `src/inference/transport.cjs`). There is no model/template-level adapter or capability negotiation: a model whose chat template does not surface tool calls is not detected or adapted up front — it fails downstream (see D1).

**R4 — dynamic capability discovery: COMPLIANT (no name-based gating).**
Grep across `src/inference/`, `src/capabilities/`, `src/control/` for model-name/family branching (`.model.includes/match/startsWith`, `family===`, architecture regex) returned **nothing**. Discovery probes the engine (`settings-discovery.cjs`, `model-metadata.cjs` `parameters_supported`). There is no `if model==X` tool gating.

**R5 — capability testing: COMPLIANT.**
`test/qualify-real-model.cjs` is a functional capability test (runs the coding corpus, requires `complete` + independent holdout pass). Blocking a model that cannot complete tasks is capability-test output, not a size rule.

**R6 — no hard parameter-count restriction: COMPLIANT.**
No parameter-count/size gate that prohibits tool use was found in product code. Parameter count appears only as metadata / recommendation input, which the directive explicitly permits. (The observed "weak sub-8B models get blocked" behavior is a capability-test outcome on this corpus, not a code restriction.)

**R7 — safety independent of model: COMPLIANT.**
Execution policy (`src/execution/policy.cjs`), workspace confinement, approval gates, and network/isolation settings are keyed to task config and identity, not to model selection.

**R8 — orchestration model-agnostic: COMPLIANT (with caveat).**
`TaskExecutor` takes injectable `complete` / `resolve` / `capabilities`; the agent loop hardcodes no model. Caveat: adding a genuinely new engine/transport still touches the adapter layer (`native-request.cjs` / `transport.cjs`) — acceptable, but that layer is the extension point and must stay additive.

**R9 — failure taxonomy: GAP (debt D1).**
Diagnostics distinguish some classes (`OUTPUT_LOOP`, `UNRESOLVED_TOOL`, command `classify` in `diagnostic-recovery.cjs`), but not the five the directive names. Most concretely, `src/tasks/executor.cjs:98-101` counts any response with no `tool_calls` as "plain" and, after 3, blocks with *"Repeated plain responses produced no tool evidence."* This conflates chat-template failure, parser failure, and inference-engine failure with genuine model reluctance/weakness.

## Debt register

### D1 — Failure taxonomy conflates template / parser / engine / model failures (R9)
- **Evidence:** Qwen2.5-Coder-7B-Instruct-Q4_K_M on llama.cpp b13368 `--jinja` returned **zero** structured tool calls across both corpus tasks (harness: `actions:0`, "plain responses"), while Qwen3-4B-Instruct-2507 — same harness, same engine — produced tool calls in the same corpus. The signature is consistent with a **chat-template gap** (template not surfacing structured `tool_calls`), but the current diagnostic attributes it to the model and cannot prove that.
- **Impact:** misattribution sends "fix the model" work when the real fix is a template/adapter; blocks honest "this model+template cannot do tools" reporting.
- **Direction (recorded, not implemented):** emit a distinct diagnostic when tools are offered but the engine never returns `tool_calls` across N rounds, separating "template/parser did not surface tools" from "model chose text."

### D2 — No model/template capability negotiation (R3)
- **Evidence:** the adapter layer branches on transport, not on model/template tool support; there is no pre-flight or runtime probe that establishes "this model+template surfaces structured tool calls."
- **Impact:** template-incompatible models fail silently/downstream instead of being flagged at discovery.
- **Direction (recorded, not implemented):** a capability probe (offer a trivial tool, verify a structured `tool_call` returns) feeding discovery/recommendations — **advisory only, never prohibitive** (per R6).

## Explicit non-changes
- No product code was modified for this record.
- The Windows qualification sequence continues with Qwen3-8B strictly as a test fixture.
- Remediation of D1/D2 is a separate, owner-approved change; this document records debt only.

## Remediation record (2026-12-27)
Owner approval: "address all of the gaps based on best practices" (2026-12-27). Both debts are now implemented:
- **D1** — `src/tasks/failure-taxonomy.cjs` (deterministic, dependency-free classifier: `tools_not_offered` / `tool_surface_suspect` / `model_text_choice`) wired into `src/tasks/executor.cjs`: the stall diagnostic journals a `tool_stall_classified` event and carries the class in the recovery reason instead of the old undifferentiated "Repeated plain responses produced no tool evidence." The original R9 evidence (Qwen2.5-Coder-7B on llama.cpp b13368 `--jinja` returning zero structured tool calls) is now diagnosable as a template gap rather than attributed to the model.
- **D2** — `src/inference/tool-probe.cjs`: advisory tool-surface probe (trivial tool offered; structured `tool_call` verified). Advisory only, never prohibitive (R6): transport problems stay unknown (C1 evidence model), results convert to first-hand harness evidence facts (`verified` / `unsupported` / `unknown` via `inference/evidence.cjs`), and the executor consumes the probe best-effort exactly when the D1 template-gap class fires. Discovery-UI surfacing (cached per-source fact with TTL) is the remaining integration step; the module and evidence seam are ready.
- Tests: `test/failure-taxonomy.test.cjs`, `test/tool-probe.test.cjs`, and two executor stall tests in `test/executor.test.cjs`.
The audit text above is preserved as the historical record.