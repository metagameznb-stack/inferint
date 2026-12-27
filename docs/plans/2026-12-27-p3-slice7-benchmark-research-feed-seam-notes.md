# P3 slice 7 — benchmark research feed (seam notes)

Date: 2026-12-27
Status: scoped, not implemented
Direction (Mike, 2026-12-27): fill the web-benchmark gap for optimization
suggestions "using the deep research module. Basically it's a pre made
reoccurring and scheduled research task that is both A: a template and B: a
data source. Maybe make an allowance for the system to pass hardware and model
settings to the search?"

## Goal

Give the optimization suggestion engine an external, hardware/model-specific
benchmark context layer — sourced from inferint's own deep-research pipeline —
without weakening the custody model that governs what can be staged.

One mechanism, two roles (Mike's A+B):

- **Template**: a prebuilt, schedulable "benchmark research" automation whose
  search query is composed from live platform facts + model settings.
- **Data source**: that automation's archived research artifacts become
  advisory input to `optimization/suggestions.cjs`, keyed by
  model/engine/hardware identity.

## Current state (verified in code)

- **Research engine**: `cap_web_research` → `src/web/service.cjs`
  `WebService.research()` — jobs with page budgets, saved sources, citations.
  Precedent for calling it from optimization:
  `src/optimization/review-sources.cjs:37` already runs support/challenge
  research jobs with engine-specific site filters (lmstudio.ai,
  docs.ollama.com, github.com, huggingface.co).
- **Scheduled automations**: `src/automations/schedule.cjs` (recurring +
  catch-up: at most one catch-up, uncertain runs never replayed);
  `service.cjs` fires carry `definition.kind` ("reminder", "report").
- **Artifacts**: `src/automations/report-artifact.cjs` archives completed
  report fires as dated, frontmatter-tagged markdown under `<root>/reports/`
  with a canonical `latest.md`; best-effort, never affects fire settlement.
  `report-dedup.cjs` labels continuing stories.
- **Suggestion custody**: `src/optimization/suggestions.cjs` stages only
  `validated` suggestions derived from controlled LOCAL experiments (gates:
  health, effective_config, chat, full_context, concurrent_full_context,
  memory_peak, workload_quality, reproducibility), keyed by
  model/engine/hardware fingerprints; `stageCandidate` re-derives from
  immutable local measurements, "never from a client supplied state label."
- **Hardware awareness**: `src/platform-intelligence.cjs` (advisory facts;
  AMD APU unified-memory detection); optimization baseline constraints include
  UMA residency accounting.
- **The gap**: nothing feeds external benchmark numbers/docs into suggestions.
  Web figures exist nowhere in the optimization path today.

## Design

### 1. Query composition — allowlist, not a dump

New `src/optimization/benchmark-research.cjs`:

`composeQuery({ platformFacts, connection, settings })` → a search string
built ONLY from:

- model: id/name, quantization, context size
- hardware class: GPU vendor + architecture (e.g. "AMD gfx1151 Strix Halo"),
  unified-memory flag, RAM size class (rounded, e.g. "96 GB")
- engine kind (llama.cpp / ollama / lmstudio)
- fixed dimension words: benchmark, tokens per second, concurrency, context,
  quantization

Hard exclusions (unit-tested): credentials, vault aliases, API keys, runner
hostnames/IPs/URLs, filesystem paths, user identity, and any settings value
outside the allowlist. Composition is additive string-building from an
explicit field list — never a spread of the settings object.

### 2. Template — prebuilt benchmark-research automation

- Automation creation gains a "benchmark research" template. Definition kind
  stays `"report"` so existing fire settlement + artifact archiving apply
  unchanged; the template prefills a research-style prompt built from
  `composeQuery` at creation, refreshed when re-evaluated.
- Default schedule: weekly; user-adjustable through existing `schedule.cjs`.
  Catch-up semantics unchanged.
- The template is a proposal, never auto-enabled: instantiation + schedule
  remain explicit user acts (consistent with the automation approval posture).

### 3. Artifact identity tags

- `report-artifact.cjs` `archive()` gains an optional `identity` parameter →
  frontmatter tags (model fingerprint, engine kind, hardware fingerprint or
  topic key). Additive; untagged artifacts behave exactly as before.
- This lets the feed match artifacts to a live connection/model without
  parsing prose.

### 4. Feed — advisory layer in suggestions

- `benchmark-research.feed({ root, identity, maxAgeDays })` reads archived
  artifacts whose identity tags match the current model/engine/hardware;
  returns bounded entries {title, at, urls, claims} with citations preserved.
- `suggestions.cjs` attaches matching feed entries as `advisory` when listing
  a suggestion tied to that identity — shown beside local measurements, with
  dates and sources.
- Custody invariant (unit-tested): advisory entries never count as evidence,
  never satisfy a gate, never trigger staging, and never change `review()`
  outcomes. The only path to `validated` remains controlled local experiments.
- Staleness: default `maxAgeDays` (~90); older artifacts shown as historical,
  flagged.

### 5. Scheduled run path

- A benchmark-research fire runs the EXISTING research pipeline
  (`cap_web_research`) with the composed query — no new web capability, no new
  provider. Fire settlement + artifact archiving unchanged; the feed is a
  read-only consumer of the archive.

## Privacy seam (the one to review)

What leaves the machine: composed search queries containing model name/quant/
context, GPU vendor/arch, unified-memory flag, RAM size class, engine kind.
That is exactly the allowance Mike asked for — hardware + model settings
only, as an explicit allowlist.

What never leaves: credentials, vault refs, runner hostnames/IPs, filesystem
paths, user identity, full settings dumps, conversation content.

Research results stay local: WebService already redacts URLs in summaries;
artifacts are local files; nothing is uploaded.

If a stricter posture is ever wanted, `composeQuery` is the single choke
point — a config flag could degrade to generic queries without hardware
specifics. Not in this slice unless asked.

## Custody seam

The optimization engine's rule is "suggestions come from measured evidence."
This slice adds CONTEXT, not evidence. Tested invariant: for any suggestion,
`review()` and `stageCandidate()` outcomes are identical with and without feed
entries present. UI must label feed entries as advisory (external claims with
citations), visually distinct from measured gates.

## Test plan

- `composeQuery`: allowlist inclusions; exclusion tests with a poisoned
  settings object (credentials/paths/hosts must not appear in output).
- `report-artifact`: identity tags in frontmatter; backward compat untagged.
- `feed`: identity matching, maxAge staleness flag, bounded extraction.
- `suggestions`: advisory attachment never changes review/stage outcomes.
- Journey: template instantiation → scheduled fire → archived artifact → feed
  entry visible on a suggestion for the matching identity.

## Out of scope

- Auto-enable / auto-apply from web figures (never).
- Gate, evidence-model, or restart/apply-path changes.
- New web providers or search backends.
- Hardware-specific tuning rules derived from web figures without local
  measurement (advisory only).