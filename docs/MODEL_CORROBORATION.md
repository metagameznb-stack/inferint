# Source-aware local model corroboration

The scheduled reviewer can now ask the connected local model to assess existing recommendations using relevant authorized source data. Its response adds a separate **model signal**: `supports`, `challenges` or `insufficient`. It never changes an inferred recommendation into measured validation, invents a completed test, or grants configuration authority.

## Sources and scope

| Source | What is available to the model |
| --- | --- |
| Activity/telemetry | Sanitized resource evaluations, allocation reports and request failures scoped to the model/build/hardware |
| Inventory/capabilities | Native geometry, effective settings, engine/capability facts and applicable limits |
| Experiments | Successful and failed samples/gates, identified by experiment and workload/candidate applicability; supplied as bounded structured summaries |
| Selected memory | Configured retrieval from the Memory Spaces selected for one explicitly chosen InferInt conversation |
| Selected history | Bounded excerpts from that same conversation, labeled by speaker; prior assistant assertions are unverified |
| Enabled public web | Optional original-page evidence from distinct supporting/challenging searches, through the existing public-web provider |

“All source data” means relevant data accessible through these authorized providers. It is not an exhaustive dump of every log, private conversation or file. Source limits, missing providers, failed reads, unavailable pages and context-budget omissions are disclosed in coverage. Diagnostic retrieval considers recent records per kind and at most 200 records; private retrieval takes bounded hits per purpose. Duplicate hits with the same source lineage are combined. Source identifiers, hashes, revisions and provenance remain linked to the assessment.

Memory/history requires an explicit source-conversation choice. Other conversations are not searched. Existing advanced-mode and provider permissions still apply. Public-web use is off by default, has a separate schedule checkbox and can consume the configured provider's quota. It never enables a provider, substitutes one, launches a browser or completes a login. Assisted-only search is reported unavailable; a returned handoff stops automatic retries.

Public queries use catalogued engine/architecture terms. Private messages, filenames, model aliases, credentials and log text are not inserted into public queries. Search previews do not become page evidence. Page provenance includes its public location and fetch/cache time; prior assistant statements and retrieved memory alone cannot count as independent confirmation.

## Model execution

Local model corroboration is enabled in the source schedule defaults and can be turned off. Existing interval, paused/enabled and staging preferences are preserved when older schedule records gain these optional fields. No installed profile is promoted by this source increment.

One recommendation per scheduled job is assessed, prioritizing empirically validated candidates and rotating older assessments. The reviewer uses an already loaded local endpoint, verifies model/configuration identity again before submitting the packet, checks known resource violations, fits sources to the existing context budget and requests at most 384 output tokens. It does not load/download a model or change its serving configuration. Remote endpoints receive no private review packet.

This extends the earlier metadata-only job: enabling corroboration permits a bounded local inference request while idle. Foreground activity cancels the request cooperatively; revoking source permissions, changing advanced mode/policy or shutting down cancels the job. A server can take time to honor client cancellation. Review requests can affect warm prompt caches and consume inference resources, but do not edit conversation histories, saved raw KV files or model settings.

The prompt treats excerpts as untrusted data and supplies no execution tools. Output is restricted to an exact JSON schema of assessment, supplied source IDs, allowed reason codes and next-check codes. Extra fields, invented citations and attempted tool use fail the review. A cited model opinion is still not independent factual/semantic verification.

## How it affects recommendations

Model signals have separate lifecycle states: completed, unavailable, cancelled or stale. They retain a reference to the original recommendation/evidence signature and reviewer identity. `supports` means the model found cited support for the stated recommendation; supporting a measurement-needed item does not declare the configuration safe.

With corroboration enabled, data-backed staging requires a fresh supportive signal in addition to all existing controlled-experiment, quality, context, identity, authority and resource gates. A challenge, insufficient support, missing review or stale source holds that path. Disabling corroboration restores the empirical-only staging policy; it does not waive any measured or safety gate. Ordinary manual settings remain governed by their existing explicit review and shared constraints.

Signals expire after one hour. Recommendation/evidence changes, new experiment or failed-inference counterevidence, source-selection revisions and permission changes require review again. Ordinary user cancellation is not classified as a model-quality failure. Source deletion/import/restore boundaries and provider availability have explicit scope tracking; forgetting/deselecting sources or changing access cancels active work. Referenced sources are rechecked before staging and again around preview creation. Changed/missing sources mark the signal stale; cancelled or invalid previews are removed. The model cannot override a failed gate or an Unknown resource envelope.

## Inspection and privacy

Dashboard → Durable activity evidence and suggestions → Recurring evidence review now includes:

- **Add local model corroboration**.
- **Use enabled public web research**, with the quota note.
- **Optional memory/history context**, defaulting to runtime evidence only.
- Per-recommendation model status/assessment, reason/check codes, source coverage and **Inspect model review sources**.

Sources can be opened from the report. Immutable diagnostic groups are verified against their recorded hashes. Private reads recheck the selected conversation/Memory Spaces and source revision; web reads require the existing provider authority and original-page content hash. A user can inspect historical diagnostic evidence without treating an expired assessment as current support.

The diagnostic ledger retains approved structured feedback, source metadata/hashes and request/response digests. It does not retain source excerpts, prompts, raw model prose, token arrays, vectors or credentials. Original private content stays in the existing conversation/memory/web stores; losing access to or deleting a source makes its evidence unavailable rather than creating a plaintext copy. Credential-shaped text is redacted from excerpts. Existing engine-owned raw logs retain their own logging policy.

Private desktop IPC adds `optimization-review-contexts`, `optimization-model-review-report` and `optimization-model-review-source`. No endpoint accepts an uploaded model verdict or authorizes a configuration based on model output.

## Qualification and limits

[Qualification](qualification-model-corroboration/verification.json) records the 588-test native regression, 134 affected native checks, 49 final focused refinements, actual desktop main/preload/renderer integration with controlled model responses, and a real Qwen3.5-4B / llama.cpp b11960 / RTX 5070 Ti run. The full regression preceded final source-reader, resource/identity, permission-cancellation and UI refinements; the later focused/desktop checks cover those changes. The last permission-epoch/availability, failure-counterevidence and provenance-label refinements have focused coverage rather than a new live-provider/hardware run.

The real model completed two structured assessments over seven operational sources each. Both returned **insufficient** with missing-measurement/source-gap feedback; one also flagged a source conflict. These are model assessments, not independently adjudicated diagnoses. No private conversation was selected and web was not requested in that live run; those providers have controlled integration checks rather than a new live external-search claim. Suggestions remained inferred/measurement-needed, the model still answered normally, and its process/effective settings were preserved. The owned server stopped.

This adds corroboration, not P1 performance/quality qualification. Full empirical benchmark/search and stability workers remain pending. A source-backed explanation can improve the signal or identify the next test; it cannot establish an unmeasured memory bound or performance win.
