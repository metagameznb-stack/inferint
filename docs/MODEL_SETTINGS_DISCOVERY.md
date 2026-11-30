# Discovering model limits and inference settings

Source candidate **0.49.0**, 2026-11-30. Installed production remains **0.40.0**.

Inferint combines included adapter catalogs, model metadata, native readbacks,
saved launch settings and same-server API schemas into one per-model inventory.
An unknown value remains unknown. A server option does not prove that the selected
model supports it or that it is currently enabled.

## Use it

1. Open **Connections** and choose a connection and model.
2. Expand **Model limits and settings**. Context, thinking and speculation are
   shown first; other groups can be expanded.
3. Choose **Refresh model/settings** to inspect the server and read available
   API schemas and model details. This does not send generation prompts, enlarge
   context, enable MTP or load a draft model. Existing native metadata inspection
   can use read-only API operations such as Ollama's POST `/api/show`.
4. Open **Sources, values and native setting names** for the evidence behind a row.
5. Use **Review and stage native settings** to open the existing native-settings
   editor. Review and save a proposal before considering its separate apply step.
   A saved proposal does not change the running server.

Ordinary connection discovery supplies the metadata it already collects. Refresh
adds a bounded, same-server OpenAPI read and a model-specific `/v1/models/{id}`
read when available. Missing endpoints are normal; they do not trigger large
allocation tests or unsupported lifecycle commands.

## Context and token limits

| Row | Meaning |
| --- | --- |
| Native model context limit | Reported original/training context, from explicit original-context metadata or unscaled position metadata |
| Advertised model context ceiling | The model's reported ceiling, which can include a RoPE/YaRN extension |
| Advertised input-token ceiling | An API's reported input limit |
| Active context per request/slot | The selected model's reported loaded allocation |
| Configured context size | A server configuration, saved launch request or native setting; not proof of the loaded allocation |
| Advertised output-token ceiling | A model/API's reported output maximum |
| Reply-token budget | The configured request limit, subject to Inferint's existing budget controls |

For example, original context 131,072, an extended ceiling of 1,048,576 and a
configured context of 16,384 are three distinct facts. None proves that the
computer has enough memory to run at the advertised maximum. A deployed vLLM
`max_model_len` is a configured serving limit, not automatically a training limit.
Scaled position metadata without an original limit leaves native context unknown.

## MTP and speculative decoding

MTP means multi-token prediction. Its discovery keeps four questions separate:

- Does the server document a method or expose it in its health/configuration API?
- Does this model report prediction layers or a compatible capability?
- Is the method requested in configuration or reported by the running server?
- Has its actual effect been verified for this model, runtime and hardware?

Positive predictor-layer metadata is an advertisement, not verification that the
necessary weights and runtime implementation are present. Zero predictor layers
are recorded as reported absent. Halogen's `drafters_available` describes server
availability; it does not prove model compatibility. A configured speculative
method and draft-token count remain configuration evidence.

Discovery also represents method selection, draft-model choice, draft-token count
and acceptance controls when exposed. It does not infer MTP from a model's name,
enable speculation, download drafts or estimate performance from an option name.

## Thinking, sampling and other controls

The shared vocabulary contains more than 50 entries across context, output,
thinking, speculation, sampling, KV/cache, hardware, execution and RoPE/YaRN.
It includes effort, thinking mode/budget/format, temperature, top-p, top-k, min-p,
penalties, seed, stops, Mirostat, DRY, XTC, KV precision/offload, GPU layers,
memory fraction, concurrency, threads and batching.

Effort choices are model-specific. A model can report one level unsupported while
supporting others. Effort, thinking mode and thinking-token budget are separate
controls. A local Inferint request override is shown ahead of a reported server
default, while both sources are retained.

This vocabulary groups recognized controls; the native catalog can contain many
additional settings. It is not a claim that every server has every listed option.
API schemas contribute names, primitive types, choices and bounds, including
nested fields. A schema default is documented, never treated as an active value.

## Support and control labels

| Label | What was established |
| --- | --- |
| Not established | No suitable evidence was available |
| Option documented | A catalog, API schema or cited source declares a setting |
| Advertised | Model/server metadata reports a capability or limit |
| Configured | A request preset, server configuration or saved launch profile requests a value |
| Reported | A native observation supplies a value; this alone does not verify its effect |
| Stageable | The native proposal editor can represent and review the value |

Existing mapped controls, authorization, ownership, memory checks, review,
confirmation, readback and rollback still govern application. Discovery creates no
new lifecycle permission. Output-token aliases cannot bypass the host reply budget.
Read-only model maxima cannot be declared writable by a generated adapter.

The six existing chat compatibility recipes remain separate behavioral checks.
They do not verify sampling effects, maximum context, MTP or speculative speedup.
Every row in this passive inventory has `verified: false`.

## Offline and online extension

Included native catalogs work without web access. Same-server OpenAPI extraction
is also offline with respect to external research. New declarations supplement
the selected model/route; they cannot loosen shipped native constraints.

Optional **Research gaps online** can now pursue unresolved setting declarations
even when the six chat checks pass. A loaded local reviewer receives compact
capability IDs and read-source evidence, not private launch values. A proposed new
key must occur in a cited source. It can map an unusual native name to a shared
capability. Its chat mappings must preserve the existing behavioral passes before
promotion. New declarations stay documented and their effects unverified.

Model details and live schema settings expire after five minutes and are scoped
to the endpoint, selected model, identity/configuration fingerprint and credential
hash. Schema settings are also restricted to the selected chat route. Refresh does
not renew the six-hour behavioral adapter lifetime. Corrupt records preserve the
original file before replacement. No credentials are retained in model metadata.

## Code map and verification

- `src/inference/model-metadata.cjs`: bounded model-field whitelist.
- `src/inference/settings-discovery.cjs`: shared vocabulary, passive evidence and
  constrained local OpenAPI extraction.
- `src/inference/compatibility.cjs`: refresh, scoped caching and source-backed proposals.
- `src/inference/desktop.cjs`: existing control/preset/launch observations and IPC.
- `src/renderer/server-compatibility.js`: inventory and existing staging dialog.
- `test/settings-discovery.test.cjs`: limits, MTP, metadata/schema boundaries.
- `test/inference-compatibility.test.cjs`: proposal and cache-scope behavior.
- `test/inference-compatibility-app.cjs`: actual desktop refresh, review/stage,
  persistence and ordinary fitted chat with simulated servers.

See [source qualification](qualification-0.49.0/REPORT.md). Real version/model
acceptance and native Linux/macOS qualification remain separate.

## Primary documentation consulted

- [vLLM speculative configuration](https://docs.vllm.ai/en/stable/api/vllm/config/speculative/)
  describes method and model-dependent MTP configuration.
- [SGLang speculative decoding](https://docs.sglang.io/docs/advanced_features/speculative_decoding)
  documents its algorithms and runtime-specific controls.
- [Anthropic model details](https://platform.claude.com/docs/en/api/models/retrieve)
  describe per-model limits and advertised capabilities.
- [Thinking](https://platform.claude.com/docs/en/build-with-claude/thinking) and
  [effort](https://platform.claude.com/docs/en/build-with-claude/effort) document
  distinct model/version-dependent settings.
