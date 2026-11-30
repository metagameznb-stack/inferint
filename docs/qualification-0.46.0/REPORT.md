# Inferint 0.46.0 source qualification: apply native settings

Date: 2026-11-30. **1,033 backend checks passed, zero failed or skipped**, in
203.9 seconds. The final focused run passed **129 checks**, zero failed/skipped,
including the final request-budget, protected-field and preset-preservation
refinements. An actual Electron main/preload/renderer native-settings journey
passed against simulated Ollama HTTP endpoints. A real, model-free managed child
process proved Strata configuration restart and failed-startup rollback.

Production remains 0.40.0. No real inference engine/model was loaded, no user
configuration was changed, no installer was built/promoted, and no reboot occurred.

## Delivered scope

- A distinct, expiring native apply preview consumes a saved draft and pins its
  values, catalog, model/runner identity, version, context and control authority.
- Explicit native desktop confirmation precedes mutation. Cancellation preserves
  both the draft and current configuration. Shared endpoint locks, benchmark and
  optimization exclusion, busy checks and fresh resource checks remain enforced.
- Request presets persist locally, can be replaced or cleared, and dispatch native
  fields through guarded OpenAI bodies or Ollama `/api/chat` options. Native stream
  normalization preserves text, reasoning, tools and token usage; summary calls
  retain the native options. Host identity, transport and budgets stay protected.
- Mapped startup/environment settings use the existing owned-process transaction.
  Strata private JSON and CLI arguments preserve unrelated fields; lifecycle
  permission on a foreign server does not grant process ownership.
- Ollama model parameters create/load a distinct native profile and switch the
  conversation's selected target. The source tag is preserved. Only that authorized
  alias is reconciled into the approved environment.
- Halogen/vLLM/SGLang can grant request-only control without acquiring lifecycle
  rights. Unsupported startup/model syntax remains stageable only.

See [usage, syntax and coverage](../NATIVE_SETTINGS_APPLY.md).

## Evidence

| Check | Result |
| --- | --- |
| Full Windows backend regression | 1,033 passed, zero failed/skipped; `tests-final.log` |
| Final focused regression | 129 passed, zero failed/skipped; `focused-final.log` |
| New behavior coverage | 14 native apply/transport cases and one owned-process restart/rollback case |
| Real owned process | Model-free Strata fixture changed private config and PID; deliberate candidate exit restored prior bytes and a working process |
| Desktop IPC/UI | Actual review → stage → review apply → cancel → review/apply journey passed |
| Applied request dispatch | Simulated `/api/chat` received the configured nested options and correct model |
| Model profile dispatch | Simulated create/unload/load succeeded; following chat selected the new alias; environment remained connected |
| Persistence | Applied request values remained in reopened local state; reauthorizing controls preserves the request preset |
| Safety boundaries | Stale drafts/version/authority, expired previews, busy targets, revoked approval, guarded fields, unbounded budgets and unsupported mappings rejected |
| Resource/conversation checks | Context proposals checked at review and fresh apply; oversized saved history rejected before shrinking |
| Privacy/recovery | Native apply audit events omit values; interrupted native operations do not replay and block affected model requests |
| Visual inspection | Native settings component screenshot reviewed; editor/actions/status legible with scrollable details |
| Production | `desktop-data/state.json` SHA-256 remained `9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`; launchers/startup unchanged |

Final desktop result: `actualMainPreloadRenderer`, `uiReviewStageApply`,
`cancellationPreservedSettings`, `nativeRequestOptionsObserved`,
`derivedModelSelected`, `environmentStayedApproved` and `persisted` were all true.
Four fixture dialog responses and two simulated model requests were exercised;
actual models loaded: zero. Local result/screenshot live under
`.cache/native-apply-app-*`; logs/profiles/screenshots are not committed. Electron
safeStorage deprecation notices were present without feature failure.

## Remaining limits

This completes the mapped draft-to-apply paths, not universal native effects
verification. Startup/API success can leave individual effects unverified.
Setting-specific readback, ignored-value detection, quality/performance evidence,
additional native mappings and upstream catalogs remain separate work. Unknown
request extras remain labeled unverified; Ollama options require reviewed names.
Raw request/startup/credential identity changes cannot bypass host controls.

Request, model and startup/environment groups must be applied separately; mixed
groups are rejected before mutation. Native model creation is not retried after an
uncertain result and can leave an unused local profile. Existing rollback/recovery
mechanisms are reused, not claimed as comprehensive reconciliation of every effect.
Native Linux, actual Strata/Ollama server builds and installed-package acceptance
remain unqualified by these fixtures. No production promotion is implied.
