# Modular dashboard — Inferint 0.6.0

The dashboard composes Generation, Context & concurrency, Compute and KV cache modules from supported runner settings. Per-setting ui.group and ui.step metadata select shared widgets. Rendering is deterministic application code; it uses no model, skill or MCP.

Numbers use bounded sliders plus exact-value inputs. Booleans use toggles. Unknown values remain unknown until explicitly selected; numeric sliders do not invent an observed midpoint. Request overrides include a Use runner default toggle. Reset draft removes an unapplied change. Invalid numeric input blocks review.

Moving controls stages changes only. Existing scoped authorization, preview, checkpoint, verification and rollback remain in force. Telemetry refresh preserves drafts. Unsupported settings remain read-only; display widgets do not grant write capabilities.

73 tests pass. Native Electron checks used real slider input through preview/apply and boolean toggle/reset. LM Studio rendered four modules, four sliders and two toggles without renderer errors. These widget checks applied only isolated-profile request overrides, with no model reload or global runner-setting writes. Packaged results are retained in docs/evidence/modular-dashboard.

The reusable widget library is src/renderer/control-widgets.js. app.js coordinates state and IPC; schemas define grouping/ranges; backend control drivers own validation and execution. Slider increments are presentation granularity; exact input remains available.
