# Windows release convergence

Accepted scope: consolidate the existing composer, recovery and bounded optimizer
into one tested Windows release. Preserve the installed 0.35.0 app and its data
until its replacement passes qualification. No new service, model downloads,
account provisioning or expansion of automatic tuning scope is required.

Completed 2026-11-27: [Windows acceptance and distribution](../qualification-0.36.0/REPORT.md)
passed and both workspace launchers were promoted with a verified data backup.
The production app remains closed until the next user launch. Configured user
environment export and native Linux acceptance remain the next separate gates.

1. Reconcile the six-stage tracker with source and recorded evidence. Keep native
   Linux acceptance open and distinguish source, packaged and deployed versions.
2. Exercise Discover → attached PDF/image Chat → approved Coding → bounded
   Optimize → Save → actual app restart → Restore/export/import. Use isolated
   data and an app-owned local server; distinguish model inference from fixtures.
3. Fix failures found in that journey, with special attention to packaged workers,
   production dependencies, native helpers and relocated resource manifests.
4. Build 0.36.0, bind receipts to source/archive/resource hashes, run regression
   and packaged checks. A receipt for a previous build cannot qualify this build.
5. Preserve rollback; promote only a passing build with conversation/settings
   continuity. Full configured-deployment export and native Linux remain separate
   acceptance work after this convergence pass.

Distribution decision: the complete local resource set exceeds 6 GiB. Use an
offline ZIP64 of the qualified directory, verifying every extracted entry by
hash. This avoids attempting to embed the entire payload in one NSIS executable;
[NSIS documents a 2 GiB limit](https://nsis.sourceforge.io/I_get_an_error_when_compiling_large_installers),
and [electron-builder describes external packages](https://www.electron.build/docs/nsis/)
for large installations. A future installer can use a separately verified local
payload. This ZIP ships the app/resources; it is not configured-user-state export.

## Upstream evidence checked 2026-11-27

Documentation is design evidence, not proof that an installed runtime implements a
feature. Consult pinned local versions before changing a capability state.

| Component | Primary reference | Consequence for this pass |
|---|---|---|
| Electron | [ASAR limitations](https://www.electronjs.org/docs/latest/tutorial/asar-archives) | Verify workers and helpers in the packaged archive; ordinary source tests cannot prove packaged path behavior. |
| electron-builder 26 | [Application contents](https://www.electron.build/v26/docs/contents/) | Production dependencies and explicit resources must contain the PDF/Office/runtime assets. Test their use, not just their presence. |
| PDF.js | [Document initialization parameters](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib.html) | Keep range reads and bounded processing. A 2 GiB padded fixture proves bounded I/O, not arbitrary document complexity or OCR accuracy. |
| LM Studio | [SDK speculative decoding](https://lmstudio.ai/docs/typescript/llm-prediction/speculative-decoding) | Documented prediction `draftModel` is already mapped by the transport. The current backend's failed native readback still blocks automatic speculation; an SDK echo cannot override that evidence. |
| Ollama | [Native usage metrics](https://github.com/ollama/ollama/blob/main/docs/api/usage.mdx) | Preserve token/timing provenance, nanosecond conversion and cache reporting; do not substitute generic API presence for native control proof. |
| vLLM | [Serving API](https://docs.vllm.ai/en/latest/serving/online_serving/openai_compatible_server/), [supported models](https://docs.vllm.ai/en/latest/models/supported_models/) | Model tasks, templates and parser options affect tools/media support. Read-only/staging coverage is not live optimization qualification. Native Linux conformance is follow-up work. |
| SGLang | [Native API](https://github.com/sgl-project/sglang/blob/main/docs/docs/basic_usage/native_api.mdx) | Server/model info and native weight operations are candidates for versioned adapter fixtures. They do not establish safe rollback or ownership by themselves. |
| Halogen | [Official API reference](https://peonist.ai/halogen/docs/api/) | `/health` advertises build-specific support, templates and token budgets; `/slots` reports per-slot context and `/cache` reports the shared pool separately. Tokenization and native timings could extend evidence collection with a small adapter. Session handles and NPU routes need independent persistence/model/authority tests before becoming restore or modality capabilities. |
| Qwen3.5 | [Publisher model card](https://huggingface.co/Qwen/Qwen3.5-0.8B) | Published MTP recipes are runtime-specific. Do not transfer vLLM settings or large context examples to a different engine/hardware budget. |

The most concrete adapter follow-up from this research is Halogen's advertised
feature map and native token/timing evidence. Capture responses from a pinned
actual build, add fixtures for absent/unsupported fields, then extend read-only
projection and conformance checks. Its documented keep/fork/join handles are not
proof of crash-durable exported KV state. Do not enable broader optimizer control
or native restore from documentation alone.

## Remaining product gates

Configured-environment export/redeploy, configurable versioned master prompt,
messaging channels, seamless browser handoff/resume, full adapter-only consumer
migration, broader model/hardware tuning and native Linux acceptance remain open.
They are not prerequisites for claiming the bounded Windows workflows above.
