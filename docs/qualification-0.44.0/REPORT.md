# Inferint 0.44.0 source qualification: adapter maintenance

Date: 2026-11-29. **1,014 backend checks passed, zero failed or skipped**, in
225.4 seconds. The final focused run passed **156 checks**. An actual source
Electron journey passed discovery, editor/history, chat/coding/conversational-voice
request routing and command verification using simulated model/speech services.
Production remains 0.40.0. No installer, model download, production configuration
change, new server launch or reboot occurred.

## Delivered scope

- Offline deterministic import of local JSON Schema/OpenAPI and documented CLI
  tables, with exact source revision/hash and inert stage-only output.
- Two shipped catalogs: 489 llama.cpp startup/environment names and 12 Halogen
  environment names. Both reproduce exactly from pinned upstream bytes.
- Adapter-owned runtime, control factory, native profile/resource and dashboard
  contracts. Catalog-only adapters receive stage-only schema defaults; explicit
  mappings override imported entries.
- Shared generation, tokenizer/context, slot-request, model alias/target, control
  selection, profile/editor/dashboard and selected resource/deployment consumers
  now dispatch through the registry. Existing native control algorithms were
  retained behind that selection seam.

See the [architecture plan](../plans/2026-11-29-adapter-maintenance.md) and
[maintenance guide](../ADAPTER_MAINTENANCE.md) for contracts, files and native
exceptions. Persisted IDs, permissions, resource floors and version gates remain
in place. Imported settings do not become native apply controls.

## Evidence

| Check | Result |
| --- | --- |
| Complete Windows backend regression | 1,014 passed, 0 failed, 0 skipped; `tests-final.log` |
| Final focused regression | 156 passed, 0 failed or skipped; `focused-final.log` |
| New import/consumer coverage | Seven importer cases and four shared-consumer cases |
| New descriptor conformance | One fixture adapter supplies tokenization, context semantics, generation, native slot fields, control factory, aliases/targets, profile settings and dashboard without shared server-name edits |
| Import limits/boundaries | Wrong checksums, moving revisions, unpinned URLs, external references, unsafe keys, malformed catalogs and executable values rejected; complex local shapes retained as unresolved JSON |
| Overrides and unknowns | Explicit native mappings win; extra settings remain unverified; catalog-only registration cannot enable native tokenization/control |
| Import command | Isolated command produces deterministic output and refuses overwrite |
| Source artifact reproduction | Both checked-in generated catalogs reproduced byte-for-byte from the pinned source files |
| Actual source main/preload/renderer | Existing source-app journey passed with six loopback model requests; model/speech capture simulated, actual local coding verification executed |
| Production | State-file SHA-256 unchanged; no launcher or OS startup changes |

Final focused checks were repeated after the catalog-only path and tokenizer
source-label refinements. The full run covers the broader regression baseline.
App evidence is local under `.cache/adapter-refactor-app-*`; its output and
`app.log`/`app-error.log` are not committed. Capability/speech-stop requests can
report unavailable during fixture teardown; speech hardware is outside this scope.

## Source provenance

| Catalog | Commit | Input SHA-256 |
| --- | --- | --- |
| llama.cpp server README | `8642541b255bfb5dc39cd351a178be09013a55d6` | `8fd5abde2fb52de3b30f30a170631d4c0d92febecc8da44d0541e48b132b35c6` |
| Halogen configuration guide | `8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c` | `5e1ad4dfb7ca1384cc6d5e9cd074e7869709d4c64123b323e7af379af2b135c0` |

A SGLang documentation path at its existing pinned source revision returned 404;
no replacement was guessed or imported. Existing vLLM/SGLang mappings are retained.
Their future schemas can use the shared importer once an exact source is supplied.

## Limits

Stageable documentation does not prove live server/model behavior. No additional
native settings are qualified for apply, no new live engine family is certified,
and physical cross-PC/Linux/media/embedding support is not expanded here. Exact
native optimizer/cache/startup/SDK protocols retain their explicit implementation
and evidence requirements. This is source qualification, not an installed 0.44
release or automatic continuous upstream updating.
