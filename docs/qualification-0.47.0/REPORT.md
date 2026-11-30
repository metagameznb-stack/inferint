# Inferint 0.47.0 source qualification: expanded server coverage

Date: **2026-11-30**. Full Windows regression: **1,054 passed, zero failed or
skipped**, 204.0 seconds. The final focused run passed **77 checks**, zero failed
or skipped, including the final model/port/credential alias guards. Two actual
source desktop journeys passed with isolated, simulated server responses. Real
Windows child processes proved owned configuration/argument restart and rollback.

Production remains **0.40.0**. No real engine/model was installed or loaded, no
installer was built/promoted, and no reboot occurred.

## Delivered scope

- Research across 16 inference-server families and 52 pinned public source files.
  See [the findings and controller matrix](../INFERENCE_SERVER_COVERAGE.md).
- Twelve registered families, of which ten have passive native fingerprints.
  MLX-LM/LMDeploy are declared launch adapters, not inferred runtime identities.
  Generic compatible connections remain separate.
- Expanded CLI, environment, request and model catalogs, supported nested
  constraints, aliases/argument shapes and selected cross-field rules. Catalogs
  describe documented declarations; they do not establish installed compatibility
  or verified effects.
- Twenty-six catalog artifacts reproduce byte-for-byte through the offline,
  hash-pinned manifest builder. Runtime has no new source downloads or Python
  requirement; Python AST parsing is developer-time only.
- A reviewed full launch-array fallback, concrete launch preview and copy-current
  action support startup syntax beyond individual catalog mappings.
- Shared Windows/Linux/macOS listener-ownership and termination providers. Only
  already-tracked live child ownership permits lifecycle mutation. Duplicate-port
  launch is refused; an unrelated listener is never killed by port.

## Evidence

| Check | Result / local evidence |
| --- | --- |
| Complete regression | 1,054/1,054 passed; `tests-final.log` |
| Final affected checks | 77/77 passed after final launch-identity guard refinements; `focused-final.log` |
| Added source cases | 16 adapter/import/constraint/metadata cases, four OS-provider cases, one additional actual generic-process case |
| Static source handling | Python/Go/Commander/Zod declaration fixtures; source execution marker absent; Unicode retained; custom parser/refinement cases unresolved |
| Complex constraints | Nested object/array/union and exclusive bounds, alias conflicts, grammar conflicts, LM Studio GPU/fit/order rules, native output budget limits |
| Ownership | Windows native endpoint/child ancestry; Linux/macOS simulated ancestry and inaccessible/foreign listeners refused |
| Strata restart | Real model-free child changed private config and PID; failed candidate restored prior bytes and a working process |
| Generic restart | Real model-free generic server declared as MLX-LM copied its current arguments, previewed the exact candidate, changed PID/arguments and retained observed generic identity |
| Source desktop native apply | Actual main/preload/renderer review → stage → preview → cancel → preview/apply; nested native request options observed; derived alias selected; environment remained approved; values persisted |
| Launch UI | Copy-current action present; absent ownership refused; late copy/review responses cannot overwrite edited text; concrete launch included in apply preview |
| Source desktop catalog staging | Strata 84 and Ollama 55 merged definitions including `$argv`; version drift refused; drafts survived reload; 102 metadata requests and zero generation/mutation requests |
| Catalog reproduction | All 26 matched; [artifact hashes and scoped counts](catalog-evidence.json) |
| Research traceability | [52-source index](research-sources.json); [26-artifact source manifest](../../schemas/upstream/catalog-sources.json) |
| Visual check | Native settings editor/actions/status legible in actual source desktop screenshot |
| Production | `desktop-data/state.json` SHA-256 remained `9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`; no launcher/startup changes |

Native apply desktop result: `actualMainPreloadRenderer`, `uiReviewStageApply`,
`cancellationPreservedSettings`, `nativeRequestOptionsObserved`,
`derivedModelSelected`, `environmentStayedApproved` and `persisted` were true.
Four fixture confirmation responses and two simulated model requests were exercised.
The copy action correctly reported the missing-owned-profile gate in this journey;
successful copying was independently exercised against the real owned process.

Catalog desktop result: `realMainPreloadRenderer`, `metadataHttpFixtures`,
`versionDriftRejected` and `draftsSurviveReload` were true. New adapter choices were
also checked in the actual native-apply desktop journey. Local isolated data and
screenshots are under `.cache/coverage-app-*` and `.cache/coverage-catalog-app-*`;
they are not source assets. Logs are local ignored evidence. SafeStorage deprecation
and fixture shutdown capability notices did not fail either journey.

The first full run exposed an outdated positional button selector in the editor
test. It now selects by action label and additionally checks launch-copy races.
The complete rerun passed. Final focused checks cover the subsequent guard aliases
for TGI/LMDeploy model/port names and native credential environment settings.

## Boundaries and work still requiring acceptance

This completes the requested source catalog/complex-validation increment and
shared owned-launch mechanism. It is not exhaustive setting or native-operation
coverage. Request-only authority does not grant lifecycle permission. Model-scope
catalogs for LM Studio/TabbyAPI do not automatically implement model-load operations.
LocalAI, Xinference, OpenVINO and TensorRT-LLM native controllers are researched,
not implemented by this increment.

Startup verification establishes an owned endpoint and expected listed model plus
mapped observations where available. It does not prove every startup flag was used,
that weights are resident, or that a configuration improves quality/performance.
Resource preflight preserves known violation blocks and explicit unknowns; arbitrary
native settings cannot guarantee freedom from OOM. Custom upstream validators,
backend-dependent constraints and vocabulary-dependent bounds remain unresolved.

Native Linux/macOS, real new-family builds, remote/container/service ownership,
supervisor/daemon control and installed-package acceptance remain unqualified.
External processes cannot be adopted or killed simply through discovery. Existing
backup/deployment schemas are not broadened to all new native settings. No production
promotion is implied.
