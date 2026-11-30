# Inferint 0.48.0 source qualification: adaptive inference adapters

Date: **2026-11-30**. Full Windows regression: **1,078 passed, zero failed or
skipped**, 201.6 seconds. Affected runs passed **113 checks** after catalog/cache refinements and **62 checks**
after model-hint fallback. The final full run includes the subsequent cache-expiry
and same-key authentication negotiation regression cases. The final actual source desktop journey passed with the
Connections view visible without advanced mode.

Production remains **0.40.0**. No real inference engine/model was installed or
loaded, no release was packaged/promoted, and no reboot occurred.

## Delivered scope

- Included native identities remain the first path, including native identity
  selection when model metadata uses an Anthropic shape.
- Unknown compatible APIs can earn a saved declarative adapter through local
  protocol templates, same-server OpenAPI fitting and six behavioral checks.
- Online fitting reuses existing web research and an already-loaded local reviewer,
  supplies read-page evidence and shipped catalog examples, validates model-proposed
  JSON and tests it before activation.
- Accepted proposals must add passing capabilities without losing prior passing
  capabilities. Failed or ungrounded proposals preserve working partial support.
- Ordinary chat uses accepted mappings; Anthropic system/text/image/tool history,
  streaming deltas and usage have a dedicated protocol translation.
- Per-model artifacts survive restart, expire after six hours and fence observed
  identity/configuration and credential changes. Corrupt records fail closed and
  preserve their original bytes on clear/recheck.
- Connections exposes protocol/mode/model/reviewer selection, evidence, cancellation,
  clearing and navigation to existing browser assistance.

See [the guide](../ADAPTIVE_INFERENCE_ADAPTERS.md) and
[execution plan](../plans/2026-11-30-adaptive-inference-adapters.md).

## Evidence

| Check | Result / local evidence |
| --- | --- |
| Complete regression | 1,078/1,078 passed; `tests-final.log` |
| Affected regression | 113/113 passed; `focused-final.log` |
| Final API/hint checks | 62/62 passed; `focused-last.log` |
| Added cases | 24 integration/contract cases in `test/inference-compatibility.test.cjs` |
| Known adapter | No generation or research when native identity takes the shipped path |
| Offline fitting | OpenAI/Anthropic behavior, persistence/reuse and unknown versus unauthorized outcomes |
| Novel local schema | `/novel/chat`, renamed `conversation` and nested `result.text` worked through ordinary `core.complete` |
| Anthropic | Actual local HTTP fixture discovery/headers, JSON/SSE, text, tool argument fragments, usage, inline image and tool-result history |
| Online proposal | Read-page IDs, shipped examples and a local reviewer proposal produced a grounded new route; all six cases passed before activation |
| Rejection | Wrong HTTP-200 behavior, invented sources, executable fields, lifecycle routes, unsafe/overlapping mappings and capability regressions refused |
| State fencing | Expiry, credential/model/version/config drift, corrupt records and changed targets refused; clearing retained corrupt bytes |
| Resources/concurrency | Infeasible preflight caused zero probes; checks serialized and cancellation did not replay or activate partial work |
| Browser assistance | Previews could not author adapters; needs-input retained its job; retry reused the job and offline evidence |
| Desktop | Actual Connect form → offline partial fit → online button → simulated web read → local reviewer HTTP response → tested proposal → fitted normal chat |
| Persistence | Accepted `/research/chat` definition retained in the local artifact |
| UI review | Connections visible in ordinary mode; protocol/mode controls and compatibility panel legible; evidence is scrollable |
| Production | State SHA-256 remained `9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30` |

Final desktop result: `actualMainPreloadRenderer`, `offlineFit`,
`onlineResearchAndLocalReviewer`, `groundedProposalTested`,
`allSixCapabilitiesPassed`, `fittedAdapterUsedByChat` and `persisted` were true.
There was one simulated web-provider call and one HTTP local-reviewer call. Actual
models loaded: zero. Local isolated artifacts and screenshot are under
`.cache/compatibility-app-53287c50bdff4773aace0fd163b5a8d0`; logs and test profiles
are excluded from source control. SafeStorage deprecation notices were present
without feature failure.

Desktop qualification corrected a test that clicked before an action became enabled,
used the string chat ID returned by existing IPC, and verified the final Connections
view outside advanced mode. Final focused/source-app checks cover refinements made
after the full regression: public catalog examples, original-byte preservation,
model-hint fallback and ordinary navigation visibility. The final complete rerun
also covers non-renewal of cached evidence and same-key protocol negotiation; the
last source desktop journey covers the plain-language result labels.

## Boundaries

These are controlled API, web and reviewer fixtures with actual desktop code. They
do not qualify every real compatible server, a real model's adapter-authoring
ability, live browser/site behavior, native Linux/macOS or an installed package.
Protocol references were consulted; no public model API key or paid external model
was used for qualification.

Six small checks do not prove every server/model function, sampling effect, exact
tokenizer/template semantics, arbitrary-schema generation, large-context memory
safety, quality, speed or concurrency. Unknown formats need additional shipped
primitives. Native controls/ownership and qualified context/tokenizer mappings
retain their own rules. Generated artifacts are local and do not automatically
enter deployment or GitHub backup packages.

An assisted web job requires completion through the existing browser flow and an
explicit online-fit retry. Remote computation can continue after client cancellation.
A missing reported build/config identity weakens cache pinning. Production promotion
is a separate action.
