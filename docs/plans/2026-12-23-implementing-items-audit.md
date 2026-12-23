# Audit — "implementing · audit needed" items vs HEAD (2026-12-23)

**Scope:** master-doc items 4, 8, 9, 14, 19 — the items flagged *audit needed* ("not fully re-verified against HEAD; must be before work starts").
**Method:** module inventory at HEAD + test-coverage inventory + the qualified gate (2108 pass / 0 fail / 18 skip at `00d7f71`) as execution evidence. Source-level verification only — no live/provider claims made or implied.

## Findings per item

### Item 4 — Capability understanding
- `src/capabilities/`: base-service, http, inspect, kinds, manifest, mcp-client, operation-descriptors, registry, schema, service — all present.
- `src/backend-compatibility.cjs`, `src/runner-adapters.cjs` + `src/runner-adapters/` — present.
- Tests: backend-compatibility, capabilities, capability-kinds, capability-runtime, capability-transport, capability-controls-ui, capability-expanded-ui, capability-ui-smoke, live-capabilities-0220 — all in the green gate.
- **Verdict:** built at source level; D1/D2 architecture-debt tracking remains. Status stands: implementing.

### Item 8 — Tool use
- Doc claim "chat-tool.cjs" is imprecise: the module is `src/sprite/chat-tool.cjs` (sprite-scoped), tested by `test/sprite-chat-tool.test.cjs`.
- Tool surfaces present: `src/mcp.cjs`, `src/skills/tool-catalog.cjs`, `src/projects/code/tools.cjs`, `src/projects/checks/tools.cjs`, `src/web/tools.cjs`, `src/chat/`.
- **Verdict:** partial unified typed tool layer, as the doc says. Status stands: implementing.

### Item 9 — Memory & adaptability
- `src/memory/`: bridge, desktop, embedding-provider, recall, retrieval, semantic, service (+ qwen embedding provider assets) — present.
- Tests: memory, memory-app, memory-budget, memory-entries, memory-grounding, memory-grounding-links, memory-pipe, memory-semantic, memory-semantic-app, memory-structure — all in the green gate.
- **Verdict:** retrieval wiring is present and tested (the doc's open question). Deletion-marker/exclusion verification depth not re-audited here. Status stands: implementing.

### Item 14 — Coding
- `src/projects/`: coordinator, planner, plan, spec, service, desktop, proposal-recovery, checks/, code/, memory/ — present (more than "stage 1 partial" implies).
- Tests: 17 project-*/coding-*/plan-hardening/task-projection suites, all in the green gate.
- **Verdict:** coordinator + diagnostics seams are built and tested at source level; full long-running segmented execution not re-verified. Status stands: implementing.

### Item 19 — Two-layer UX
- `src/renderer/`: app.js + panels (capability, backend, backup, capture, availability…), `settings-runtime.cjs`, `native-settings-{apply,mappings,validation}.cjs`, `setting-tooltips.js`, `ui-tooltips.js`.
- Tests: native-settings-apply/-process/-staging, setting-help, settings-discovery, project-settings, composer-renderer — all in the green gate.
- **Verdict:** settings surface + tooltip primitives exist; the formal simple/advanced split is not yet a distinct layer. Status stands: implementing.

## Conclusion
No item's status changes as a result of this audit — all five remain **implementing** (source-verified level). The audit removes the *audit needed* flag: the claims in the master doc were verified against HEAD (one path correction: item 8's chat tool is `src/sprite/chat-tool.cjs`). Live-verification and integration claims remain outstanding where the doc says so.