# Inferint 0.45.0 source qualification: Strata and Ollama catalogs

Date: 2026-11-29. **1,018 backend checks passed, zero failed or skipped**, in
221.7 seconds. The focused run passed **113 checks**. An actual source Electron
main/preload/renderer journey passed native-settings evaluation, staging and
durable draft reload against metadata-only Strata and Ollama HTTP fixtures.
Production remains 0.40.0; no installer was built or promoted and no reboot occurred.

## Delivered scope

- Strata: 47 documented startup flags and 36 top-level startup configuration keys,
  combined into 83 scoped definitions.
- Ollama: eight native API ModelOptions request fields and 11 Modelfile parameters,
  combined into 19 scoped definitions. Parameter names can overlap between scopes.
- Offline OpenAPI YAML and heading-selected settings-table imports, preserving
  exact upstream revisions and source hashes. Only explicit types are imported;
  examples are not treated as defaults.
- Up to eight catalogs per adapter, merged by scope and key. Conflicting imported
  definitions require an explicit adapter override. Existing single-catalog
  descriptors and manual overrides remain supported.

Imported definitions add validation and provenance to staging. They do not grant
native apply permission or change existing control drivers, resource admission,
reload semantics, model loading or native cache/version gates.

## Evidence

| Check | Result |
| --- | --- |
| Complete Windows backend regression | 1,018 passed, 0 failed/skipped; `tests-final.log` |
| Focused adapter/import/control/settings/deployment checks | 113 passed, 0 failed/skipped; `focused-final.log` |
| Four added regression cases | YAML boundaries, selected table/types, multiple catalogs/conflicts, actual Strata/Ollama staging definitions |
| Source reproduction | All four new checked-in catalogs reproduced byte-for-byte from pinned source bytes |
| Actual source app staging | Both adapters evaluated and staged through real main/preload/renderer IPC; native apply unavailable |
| Review invalidation | Changing the discovered Strata version rejected a previously reviewed staging request |
| Durable staging | Both drafts survived reopening; fresh evaluation remains required |
| HTTP fixture traffic | 80 metadata requests, zero inference or mutation requests, zero actual models loaded |
| Production | State-file SHA-256 unchanged; launcher and OS startup unchanged |

The app result is retained locally under `.cache/strata-ollama-catalog-app-*`;
`catalog-app.log`, `catalog-app-error.log` and raw test logs are local evidence,
not committed user data. Fixture teardown can report unavailable capabilities or
speech-stop services. No new interface layout or physical speech hardware was tested.

## Source provenance

| Catalog | Pinned revision | Input SHA-256 |
| --- | --- | --- |
| Strata flags and config, `docs/DETAILS.md` | `8db8753d55850a1e36cf61db19faf8f08fa90f30` | `334ca4a90b5b939c0dfdfed325c1d004c461b2bf5643d34383f581e239dd324a` |
| Ollama request options, `docs/openapi.yaml` | `d0e848237e61ea0b4c2a66f825752103abb12b63` | `d8e08be41dd858c933c32bef5ee8d0c5faf7d7462069a49b368731cfbceaab03` |
| Ollama model parameters, `docs/modelfile.mdx` | `d0e848237e61ea0b4c2a66f825752103abb12b63` | `ffc9a0e50ceb51054e721bdabba3fa063cd86f851060d5c5bcfb344911962128` |

The YAML parser is pinned as a direct dependency. JSON-schema parsing disables
custom executable tags; duplicate keys are rejected. Parsed structure depth/node
limits also reject cyclic aliases. Existing input/catalog size, reference and
unsafe-key checks remain in force. No upstream code is executed by the importer.

## Limits and maintenance

These selected documentation tables are not exhaustive server capability lists.
Ollama request entries describe fields inside its native `options` object; this
import does not dispatch or flatten that object. Its `stop` string-or-array union
remains unresolved JSON. Untyped Strata fields remain generic JSON. Unknown
settings, including daemon environment entries outside these sources, can still
be staged as unverified data.

No additional live server/model behavior is qualified here. Tests use metadata
fixtures, not real Strata/Ollama engines. Catalog support and verified native
control remain distinct. Automatic upstream tracking, native Linux acceptance and
package promotion remain outside this increment. See the
[maintenance guide](../ADAPTER_MAINTENANCE.md) for import formats and source links.
