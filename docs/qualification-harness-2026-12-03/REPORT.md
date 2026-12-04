# H0–H3 workflow source qualification

Local date: 2026-12-03. Baseline: `1570f74`. Branch: `codex/alpha-0.54.0`.
Scope: explicit client action contracts; durable corrections/follow-ups; safe
skill import and AI-authored instruction workflows; optional tool discovery;
selected-history recall and reviewed proposals from verified coding work.

This is source qualification, not installer promotion, a security certification
or proof of generally better model performance. Installed production remains
**0.54.3**. No production profile, startup policy, public tunnel or GitHub remote
was changed. The installed ASAR remains SHA-256
`0d7f4974e88faafaf9c2f9c40fd9a09bff4790a2f67f3dc8ba5f6b426bd81bbd`.

## What is implemented

| Milestone | Result |
| --- | --- |
| H0 | 353 concrete desktop actions, 285 explicitly permitted portal actions; versioned descriptor metadata and generated preload set. Legacy service handlers remain payload validators. New prefix matches do not expose actions. |
| H1 | Sealed input admission, IDs/digests/author/route, safe correction boundaries, atomic checkpoint acknowledgement, conservative restart review, explicit cancellation and serial follow-ups. |
| H2 | Bounded `SKILL.md` import/export, version-bound review/rollback, independent source/candidate scans, quarantined high-risk candidates, no downloaded script execution, no-tool AI drafts from public source text and opt-in deferred tool schemas. |
| H3 | Explicit selected-chat recall with exact provenance, RAM-only FTS/vector generations, existing optional embeddings, pressure fallback, verified-task proposal sources and route-bound opt-in background draft creation. |

H4–H10 remain proposals. The [guide](../WORKFLOWS_AND_RECALL.md) describes import
limits, approved references, static-scan gaps, learning consent, runtime schema-8
migration and complete-profile rollback. Instructions-only skill support does
not imply support for executable skill packages or every optional upstream field.

## Source and runtime checks

The full regression run passed **1,469 tests** with concurrency limited to four.
Final targeted qualification after the stop/disabled-embedding follow-ups passed
**65/65 tests**. Earlier focused qualification passed 91 cases covering source scanning, generated draft guards,
activation/rollback, references and script exclusion, input custody/migration,
recall privacy/invalidation, optional embeddings, project boundaries, deployment
rebinding and actual utility-process execution. Additional final cases cover
version changes with identical public schemas, legacy message IDs, selected-chat
citations, project settlement and ordinary disabled-embedding behavior.

A reproducible failure in automatic compression exposed legacy messages without
IDs reaching the new acknowledgement lookup. It was fixed by skipping messages
that cannot acknowledge an input. The original compression test then passed;
no existing history requirement was weakened.

## Actual desktop, browser and restart

`node scripts/check-remote-full.cjs` uses real source Electron, the protected
runtime, shared renderer, authenticated HTTP/SSE, file upload/download, native
command verification and a second launch on the same disposable profile. Only
model replies, Tailscale configuration and the owner approval click are fixtures.
It creates no public tunnel.

The completed journey verified:

- A portal correction during a held response, a desktop follow-up, exact-once
  correction inclusion and the follow-up starting after settled custody.
- Paste import remaining inactive, no-tool generation using the primary route,
  owner-reviewed activation and exact-version selection.
- Selected workflow guidance reaching the model; real host catalog search,
  describe and call with approved version/hash validation and normal dispatch.
- Portal recall showing only an explicitly selected conversation, exact speaker/
  message provenance and no text from an unselected private fixture.
- Workflow controls, help coverage and readable layout at a 390-pixel viewport.
- Existing file, project verification, model-switch, bounded history/reconnect
  and saved-state restart journeys without new model/tool replay.

Raw receipts/screenshots are local under
`.cache/remote-full-f3a38657-f24b-45f8-8bd2-279a53614683/`; model fixture requests
for the new workflows use their own server so the original journey counters stay
independent. The final follow-up journey is
`.cache/remote-full-056dfb7e-c619-4059-84c7-5d4f844cebef/`. It also verifies
Stop while a follow-up is pending, a new request without old-input replay, and
disabled embeddings as an ordinary keyword-only choice. The stop admission race
is covered by an explicit targeted test: a delayed enqueue cannot rearm a stopped
queue. Stopped pending entries are marked for review.

## Real model and resource protection

`scripts/qualify-workflow-tools.cjs` launches one new loopback server, using only
the already downloaded Qwen3.5 4B Q4_K_M model and pinned llama.cpp b11960 binary.
It does not attach to, unload or modify an existing server.

- Model SHA-256: `00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4`.
- Server SHA-256: `81f65c6681d66099e5d48757aa2c050ba958dc43816e584f0bb4181eb7c910d8`.
- Context: 32,768; one parallel slot, eight threads, existing GPU backend.
- RTX 5070 Ti, observed 16 GiB dedicated memory; approximately 1.4 GiB already
  occupied before launch. More than 100 GiB RAM was available.
- Admission requires RAM/GPU/disk headroom. Sampling continues every five seconds;
  pressure stops only the owned test server. Reports confirm server termination.

No model download, OOM exercise or user-server interruption was used.

### Optional tool discovery

Two fixed lookups were run per catalog/arm on the same model. A valid task requires
the correct tool once **and** an exact final result code. The stricter answer
criterion is kept even where the model adds explanatory prose around a correct code.

| Catalog | Arm | Correct tool result | Exact complete task | Schema bytes | Total reported prompt tokens, two cases |
| --- | --- | --- | --- | --- | --- |
| 50 | Direct | 2/2 | 2/2 | 14,941 | 22,116 |
| 50 | Discovery | 2/2 | 1/2 | 1,125 | 11,718 |
| 200 | Direct | 1/2 | 1/2 | 59,891 | 85,032 |
| 200 | Discovery | 2/2 | 0/2 | 1,125 | 11,790 |

Discovery used four model calls per task versus two directly. Observed complete
task durations were approximately 1.91–2.06 s versus 1.32–1.33 s for 50 tools,
and 2.19–2.25 s versus 3.65–3.71 s for 200. Prompt counts sum repeated requests;
they are not unique-context or cache-miss counts. Prefix reuse/order were not
randomized. Server prompt/evaluation timing is retained; the first tool-token
TTFT was not instrumented by the text-delta callback and remains unknown.

These small results justify **experimental, off-by-default discovery**, not an
unqualified efficiency/success claim. The wrong 200-tool direct lookup was rejected
by the fixture dispatcher; no incorrect action was accepted as success.

### Learned workflow reuse

An existing development benchmark task (`01-clamp`) passed actual public checks
and independent holdout verification. Its recorded command evidence supplied the
source for an AI-authored workflow. The proposal stayed inactive until the test
owner explicitly exercised the normal reviewed activation/selection path.

Two pre-existing held-out benchmark workloads were then run through the existing
protected executor, approved workspace/commands and independent holdouts. Both
arms keep the updated coding harness; the difference is selected workflow guidance.

| Case | Without workflow | With reviewed workflow | Seconds without / with |
| --- | --- | --- | --- |
| `16-utc` | Passed | Passed | 29.06 / 30.25 |
| `18-suffix` | Passed | Passed | 37.68 / 24.76 |

All native effect receipts confirmed termination. This is **two diagnostic paired
cases**, not a rerun of the full M6 matrix or statistical evidence of improvement.
Neither success nor the faster second case proves general workflow correctness.

Three additional fixed, authored offline research cases tested version scope,
explicit corrections and an absent measurement. Baseline and source-derived
workflow each passed 3/3 with exact answers and supplied source IDs. This assesses
small supplied-source tasks, not live/public-web access. The workflow increased
these already short response durations; no general quality advantage is claimed.

### Failed probes and resulting fixes

Raw probe history is preserved rather than silently replaced:

- Initial `harness-tools-20261203` had an incomplete test connection descriptor;
  native context measurement blocked coding before model implementation. This
  was a qualification-driver error, corrected by identifying its llama.cpp adapter.
- `harness-tools-20261203-r2` and `r3` passed baseline coding but rejected model
  drafts with benign extra verification/coverage fields. Those drafts were not
  activated. The builder now recognizes only a bounded explicit set of such text
  fields, incorporates them as guidance and adds a host evidence-limit statement.
  Unknown/executable fields and fabricated source paths still fail.
- `harness-tools-20261203-r4` contains the completed paired coding/tool comparison.
  `harness-research-20261203` rejected an additional `coverage` text variant;
  `harness-research-20261203-r2` contains the completed 3+3 research comparison.
- Early app-driver failures were selector/readiness/fixture-cleanup errors; saved
  drafts remained inactive. The later complete desktop/browser/restart receipts
  supersede those incomplete app attempts.

Each report freezes corpus/source/model/server hashes and settings. The final
source includes subsequent non-model behavior guards and regression tests; the
benchmark snapshots do not claim byte-for-byte qualification of a future installer.

## Remaining alpha acceptance

Physical mobile browsers, independent-PC deployment, additional model families,
real public-tunnel behavior and broader adversarial skill samples remain separate
acceptance work. Static scanning cannot certify a skill as harmless. Automatic
activation/execution, a generic script/plugin SDK, messaging channels, schedules
and child agents are outside this implemented tranche.

## Final regression record

- Full suite: `node --test --test-concurrency=4 test/*.test.cjs`: **1,469 passed**,
  zero failed/skipped; 269.66 seconds. Local log: `.cache/harness-full-suite.log`.
- Final affected services/runtime/project checks: **65 passed**, zero failures;
  includes late-admission stop fencing, review custody and disabled embeddings.
  Local log: `.cache/harness-stop-focused.log`. These follow the full run; they
  are not counted as additional distinct full-suite cases.
- Final actual source desktop/full-browser/restart: **passed**. Local launcher
  log: `.cache/harness-stop-app.log`; receipts at the final journey path above.
- Syntax and whitespace checks passed. Installed ASAR hash matches the unchanged
  production pin above. No installer was built/promoted and no GitHub push made.

No production promotion is authorized by this report.
