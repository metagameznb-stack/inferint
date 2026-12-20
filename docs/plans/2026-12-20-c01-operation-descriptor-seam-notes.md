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

## Planned Stage 2 (dispatch wiring) — fully mapped

Policy sources (verified):
- `execution/policy.cjs` `executionPolicy(config)` → per-task execution policy
  (identity/isolation/network/env allowlist), already asserted every iteration
  (`assertLocalPolicy`, executor.cjs:42,105,178). This is NOT the environment
  policy.
- `RuntimeStore.managed` = `managedPolicy(policy)` (store.cjs:22) — the
  environment policy (disabled/localOnly/denyCapture/allowedProviders). The
  store already enforces it with typed reasons in `reason()` (store.cjs:73-84:
  disabled_by_environment / capture_denied_by_environment /
  provider_denied_by_environment / network_denied_by_environment). Descriptor
  `revalidate` mirrors these rules; reuse the same vocabulary.

Wiring plan:
- `execution-service.cjs` runObserved constructs TaskExecutor with access to
  `this.runtime` (RuntimeStore). Thread `environmentPolicy: this.runtime.managed`
  into the TaskExecutor constructor (new option, default `{}`).
- Insert the descriptor pre-check in the dispatch loop before `beforeTool`
  (executor.cjs:113): look up `BY_OPERATION.get(name)`, fall back to
  `cap_connector` for `cap_*`; call `revalidate(desc, {policy: environmentPolicy})`
  — **do NOT pass `context.network`**. Task-level network denial stays with the
  executor's capability-aware gate (executor.cjs:129, `capabilities.local(name)`),
  because instruction-only skills are local capabilities that must remain
  available offline under deny-network. The descriptor layer enforces environment
  POLICY only (disabled / denyCapture / localOnly / allowedProviders); folding
  task-network into it (as this note originally planned) wrongly denies local
  skills and broke the win32 "instruction-only skills remain available to
  isolated deny-network coding tasks" test (CI run 50673432096). Fixed by
  dropping context.network.
- On deny: surface a typed refusal through the EXISTING error path (executor.cjs:
  134 catch → `value={error, permissionDenied}`) rather than a new block path,
  so journalling/settlement semantics stay intact. Decide whether a pre-dispatch
  policy refusal should journal as an attempted operation (current loop journals
  at :114 before the try) — prefer refusing BEFORE journal so a policy-denied
  operation is never recorded as attempted; if that requires moving the journal
  call, do it carefully with the UNRESOLVED_TOOL/aborted contract in mind.
- Do NOT consolidate the ad-hoc `config.execution?.network==='deny'` cap check
  (executor.cjs:129) into the descriptor layer. That gate is capability-aware
  (`capabilities.local(name)` — instruction-only skills stay available offline);
  the descriptor layer is policy-only. Keeping them separate is deliberate.

Tests required (heavy — executor fixtures):
- dispatch-time deny for a cap_* op under denyCapture/localOnly/disabled feature;
- allow passes through unchanged; unknown op refused;
- coding tools (no feature/network/capture) unaffected by environment policy;
- existing runtime-execution suite stays green (no behavior change for allowed ops).

## Constraints

- Descriptors are guidance metadata, NOT a new permission authority — the
  existing policy/permission checks remain the authority (spec: no parallel
  permission authority).
- Keep `catalog.cjs` FEATURES/PROVIDERS as the persisted-contract source; the
  descriptor registry references feature ids, never redefines them.