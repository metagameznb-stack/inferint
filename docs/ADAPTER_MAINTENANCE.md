# Maintaining core inference-server adapters

The **0.46.0 source candidate** separates upstream setting catalogs from reviewed
runtime mappings. Production remains 0.40.0. The
[architecture and execution plan](plans/2026-11-29-adapter-maintenance.md) records
the scope. This is a core-server refactor; media/embedding services are unchanged.

The [native apply guide](NATIVE_SETTINGS_APPLY.md) describes the added reviewed
request, owned-startup and Ollama model operations. Catalogs remain inert;
`nativeSettings` is a separate shipped adapter contract. It can provide synchronous
`request(values)`, `profile(kind, archivedProfile, native, catalog)` and
`model(values)` compilers. The optional `transport` selects OpenAI or native Ollama
chat; `modelProtocol: 'ollama-copy'` selects the explicit native profile operation.
Unsupported scopes fail before any mutation. Request-only drivers do not grant
lifecycle rights. No upstream document automatically becomes an apply implementation.

## Three layers

| Layer | Responsibility | What it cannot establish |
| --- | --- | --- |
| Generated upstream catalog | Native names, primitive types/bounds when explicitly present, documented defaults and source provenance | Loaded values, version compatibility, apply permission or verified behavior |
| Shared consumer contracts | Dispatch tokenization, context semantics, sampling fields, native-slot request fields, model aliases, control selection, dashboard and profile mappings | Native protocols that an adapter has not implemented |
| Native exceptions | Explicit control/readback, process/model ownership, reload, rollback and qualified cache/optimization behavior | Universal support merely because a server exposes an API or a setting name |

New server descriptors are still shipped application code under
`src/runner-adapters/`. Downloaded documents do not become executable adapters.
No upstream imports or automatic server changes occur at application startup.

## Import an upstream catalog

Use a locally downloaded upstream file pinned to its exact commit. Supply its
SHA-256 checksum explicitly. The importer reads the file without executing it,
fetching references, running Python or launching an inference server.

```powershell
node scripts/import-runner-settings.cjs `
  --input C:/sources/server-README.md `
  --output C:/review/new-catalog.json `
  --runner llama.cpp `
  --format cli-table `
  --scope startup `
  --source https://github.com/ggml-org/llama.cpp/blob/8642541b255bfb5dc39cd351a178be09013a55d6/tools/server/README.md `
  --revision 8642541b255bfb5dc39cd351a178be09013a55d6 `
  --sha256 8fd5abde2fb52de3b30f30a170631d4c0d92febecc8da44d0541e48b132b35c6
```

The example checksum applies only to the exact source bytes. The output must be
a new file; existing catalogs are never overwritten. Review the generated diff,
then place the accepted artifact in `schemas/generated/` and reference it from
the server descriptor. File download and review remain explicit developer work.

Supported formats:

- **`json-schema`**: an object with explicit properties; optionally select a local
  object using `--pointer '#/definitions/Request'`.
- **`openapi`**: select a request/settings object using a local pointer, such as
  `--pointer '#/components/schemas/ChatCompletionRequest'`. Local references are
  resolved within the input. External references are rejected; recursive or
  ambiguous properties remain generic JSON and are listed as unresolved.
- **`openapi-yaml`**: the same local-pointer import for YAML OpenAPI documents.
  Parsing uses pinned `js-yaml` 4.3.2 with its JSON schema; executable tags and
  duplicate mappings are rejected. Existing structural limits reject cyclic or
  excessive alias traversal. Parsing does not execute the upstream source.
- **`cli-table`**: documented Markdown tables. Startup imports preserve long flag
  aliases as generic JSON, plus explicitly listed environment bindings as strings.
  With `--scope environment`, backtick-quoted uppercase variable names are read
  from the first column. Types/defaults are not guessed from prose.
- **`settings-table`**: Markdown tables headed Key, Parameter, Field, Setting or
  Variable. Use `--pointer 'Exact section heading'` to restrict the selection.
  Explicit Value Type/Type columns supply primitive types; missing/ambiguous
  types remain generic JSON. Default/example prose never becomes an active default.

Input is limited to 4 MiB with bounded structure; generated catalogs use the
existing 256-KiB inert-settings budget and at most 2,000 definitions. The source URL
must be HTTPS and contain the supplied full commit revision. Its input checksum
is checked before parsing. A declared revision is source provenance, not proof
that an installed server runs that commit.

JSON Schema imports retain explicitly declared primitive types, inclusive numeric
bounds and scalar enums where representable. This is not a complete JSON Schema
validator: nested/conditional constraints and ambiguous constructs require manual
mapping or remain unresolved. `documentedDefault` stays descriptive metadata and
never becomes an observed or automatically applied default.

## Shipped generated catalogs

| Server | Pinned source | Imported definitions |
| --- | --- | --- |
| llama.cpp | Server README at `8642541b255bfb5dc39cd351a178be09013a55d6` (b11960) | 489 startup/environment names |
| Halogen | Configuration guide at `8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c` | 12 environment names |
| Strata | DETAILS at `8db8753d55850a1e36cf61db19faf8f08fa90f30` | 47 CLI names + 36 top-level config keys |
| Ollama | OpenAPI + Modelfile reference at `d0e848237e61ea0b4c2a66f825752103abb12b63` | 8 request option definitions + 11 model parameter definitions |

All six catalog artifacts record the source URL, revision and input SHA-256 and reproduce
byte-for-byte from those inputs. These counts describe documented names, not
validated controls. Existing typed native definitions override matching imported
`scope:key` entries. Unlisted native settings remain stageable as unverified data.
vLLM/SGLang retain their explicit mappings; no unavailable upstream document or
unverified generated schema is substituted for them.

## Describe a new server

Detection and attachment retain the
[existing descriptor contract](RUNNER_ATTACHMENT_ADAPTERS.md). Additional fields:

| Field | Purpose |
| --- | --- |
| `catalog` | Validated generated JSON. Alone, this provides stage-only scopes/definitions; manual `staging` entries override it |
| `catalogs` | Up to eight generated artifacts for distinct source files/scopes. Identical entries deduplicate; conflicting definitions require an explicit `staging` override |
| `runtime(connection, {model, binding})` | Synchronous facts/mappings: context semantics, slots, model metadata/limit, supported sampling IDs, tokenizer provider, native-slot protocol/fields, aliases and actual model target |
| `control(context)` | Synchronous factory returning a native driver with definitions, actions, scope and authorize/read/execute/verify/restore methods |
| `profile` | Optional legacy process-profile definitions, matcher, configuration reader/validator, observed-value reader, resource augmentation and model-file declaration mapping |
| `deployment` | Existing native deployment provider; attached-process discovery and CPU-fallback availability now belong to that provider |

`runtime.tokenizer` declares its relative API routes and optional `encode`, `decode`
and `measure` operations. The shared context service supplies the bounded request
function and checks token/result types and input budgets. Missing tokenizers use
labeled estimates; client abort is not proof of remote cancellation. Nonstandard
providers can supply accurate source labels instead of claiming llama.cpp routes.

The registry's generic runtime fallback has standard temperature/top-p mapping,
unknown model facts, no native tokenizer, no native session-slot mapping and no
control driver. A catalog cannot alter that fallback. Context semantics and model
aliases must be declared explicitly when nonstandard. Native slot fields cannot
replace guarded request fields such as messages, model or output budget.

## Migrated consumers

- `core.cjs`: native-slot request fields selected by adapter contract.
- `control/generation.cjs`: request sampling and shared-context calculations.
- `control/drivers.cjs`: adapter-owned driver selection. Existing algorithms are
  retained unchanged in `control/native-drivers.cjs`.
- `control/service.cjs`: native aliases and selected model-instance targets.
- `context/service.cjs`: tokenizer dispatch, model fields/limits, slot semantics,
  cache formats and availability. Tokenizer route authorization remains in the host.
- `runner-settings.cjs` and `runner-dashboard.cjs`: profile definitions/readers,
  process matching, dashboard flags and native layout facts.
- `optimization/service.cjs`: native profile resource augmentation, model metadata,
  shared-slot facts and dependency-calibration eligibility.
- `sessions/native-slots.cjs`: eligibility via the explicit native-slot contract;
  its strict llama.cpp state-file protocol and version gate remain intact.
- Environment/deployment orchestration: config model declarations, attached-process
  capture and CPU-fallback availability selected from providers.

Existing persisted kinds, settings IDs, observation provenance and transactions
are preserved. The old `runner-settings.defs` export is a compatibility reader
backed by the registry. No user profiles are renamed or reauthorized.

## Deliberate native exceptions and remaining work

The native algorithms still know their server's protocol. Exact-build optimizer
workloads/quality gates, YaRN semantics, owned-process startup admission, LM Studio
SDK bridging and llama.cpp native-state files still require their explicit native
implementations and evidence. They are not inferred from catalog contents.

This does not make Halogen/vLLM/SGLang live controls fully supported, generate
write/readback implementations, migrate resident speech/vision/embedding services,
install third-party executable plugins, or continuously track upstream releases.
Those are separate native/role-specific additions. An adapter must implement each
native operation it claims; shared consumers no longer need a central server-name
entry for the migrated functions.

Strata and Ollama now combine two catalogs each. Their existing native control
drivers, reload semantics and permission gates are unchanged. Ollama's request
definitions come from `ModelOptions`, representing fields within the native API's
`options` object; staging does not compile or dispatch that request. Its `stop`
string/array union stays unresolved JSON. Model-scope definitions are separate
Modelfile parameter declarations, so counts are scoped definitions rather than
distinct parameter names. Strata's flags/config fields with no explicit type stay
generic JSON. Daemon environment variables and undocumented fields can still be
staged as unverified data; this import does not claim exhaustive upstream coverage.

## Verification and maintenance

`test/runner-settings-import.test.cjs` covers deterministic imports, source hashes,
local/remote references, CLI tables, explicit overrides and the offline command.
`test/runner-consumer-contracts.test.cjs` registers a new fixture descriptor and
uses actual context/generation/transport/control/profile/dashboard consumers without
editing their server lists. Existing control, deployment, context and session
regressions check compatibility. See [qualification](qualification-0.44.0/REPORT.md).

The [Strata/Ollama increment](qualification-0.45.0/REPORT.md) adds YAML/table and
multi-source composition tests plus an actual main/preload staging journey against
metadata-only server fixtures. Its sources are
[Strata DETAILS](https://github.com/Niko1221/Strata/blob/8db8753d55850a1e36cf61db19faf8f08fa90f30/docs/DETAILS.md),
[Ollama OpenAPI](https://github.com/ollama/ollama/blob/d0e848237e61ea0b4c2a66f825752103abb12b63/docs/openapi.yaml)
and [Ollama Modelfile](https://github.com/ollama/ollama/blob/d0e848237e61ea0b4c2a66f825752103abb12b63/docs/modelfile.mdx).
