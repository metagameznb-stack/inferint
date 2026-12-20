# UA-C01 seam notes — discoverable native operations

Date: 2026-12-20 · Depends on: UA-F02 (verified-source)

## Existing surface (verified in source)

- `src/runtime/catalog.cjs` — `FEATURES` (id, label, network, capture) and
  `PROVIDERS` (id, label, feature, network, implemented); `managedPolicy`
  validates environment policy (`disabled`, `localOnly`, `denyCapture`,
  `allowedProviders`). This is the capability-family catalog, NOT per-operation
  descriptors.
- `src/chat/ui-guide.cjs` — static INDEX over panels/controls/fields from
  `renderer/ui-help.js`; bounded `search()` (stop-word filtering, top-8,
  relevance). This is discovery + bounded search (already present).
- `cap_ui_help` tool (`ui-guide.cjs` TOOL) — model-facing UI-help search.
- Executor tool path (`src/tasks/executor.cjs` CODING_TOOLS) already carries an
  effect class per tool (`read`/`write` via `toolState.effects[name] || 'write'`
  in `execution-service.cjs:48-52`); `capabilities.effects[name]` similar.

## Gap (what C01 must add)

Per the ledger row: risk class, permission scope, side-effect class, and
resource requirements are missing as descriptor fields, and dispatch
revalidation is missing.

## Planned Stage 1 (self-contained, no dispatch wiring yet)

New module `src/capabilities/operation-descriptors.cjs`:

- Descriptor schema: `{operation, risk: 'low'|'medium'|'high'|'critical',
  scope: <permission scope id>, effect: 'read'|'write'|'external'|'capture',
  resources: {network: bool, capture: bool, model: bool}}`, frozen + validated.
- Registry over the native operations already dispatched today (CODING_TOOLS +
  capability tools), each annotated with the four fields. Values derived from
  existing effect/policy knowledge, not invented.
- `revalidate(descriptor, {policy, context})` — pure function: given the current
  environment policy (localOnly/denyCapture/disabled features) and call context,
  return allow/deny + reason. No side effects; testable in isolation.
- `test/operation-descriptors.test.cjs`: schema validation, registry coverage
  (every dispatched operation has a descriptor), revalidate matrix (denyCapture
  blocks capture-effect ops; localOnly blocks network; disabled feature blocks;
  low-risk read always allowed).

## Planned Stage 2 (dispatch wiring)

- Executor tool-call dispatch calls `revalidate` before executing; deny surfaces
  as a typed refusal (existing tool-error path), never a silent skip.
- Reuse the existing effect map so descriptors and effects cannot drift (single
  source).
- Tests: dispatch-time deny for a capture op under denyCapture; allow passes
  through unchanged; unknown operation refused.

## Constraints

- Descriptors are guidance metadata, NOT a new permission authority — the
  existing policy/permission checks remain the authority (spec: no parallel
  permission authority).
- Keep `catalog.cjs` FEATURES/PROVIDERS as the persisted-contract source; the
  descriptor registry references feature ids, never redefines them.