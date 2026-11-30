# Maintaining core inference-server adapters

The **0.49.0 source candidate** retains the separation of upstream setting catalogs from reviewed
runtime mappings. Production remains 0.40.0. The
[architecture and execution plan](plans/2026-11-29-adapter-maintenance.md) records
the scope. This is a core-server refactor; media/embedding services are unchanged.

The [16-family research/coverage report](INFERENCE_SERVER_COVERAGE.md) records
new native surfaces and the shared full launch-array fallback. The
[native apply guide](NATIVE_SETTINGS_APPLY.md) describes the reviewed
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

The [adaptive compatibility layer](ADAPTIVE_INFERENCE_ADAPTERS.md) adds a second
extension type: bounded local JSON definitions for an unknown server's request
protocol. These are tested before selection, expire and remain separate from native
identity/control modules. They cannot install callbacks or grant lifecycle authority.

The shared [model settings inventory](MODEL_SETTINGS_DISCOVERY.md) joins these
catalogs with passive per-model/native evidence. Same-server schemas and cited
research can supplement missing declarations without replacing shipped bounds.
An optional generated `settings[].capability` maps unusual native names to a shared
configurable capability ID. Read-only model limits cannot become writable controls.
Chat compatibility checks remain separate from verifying a setting's effect.

## Import an upstream catalog

Use a locally downloaded upstream file pinned to its exact commit. Supply its
SHA-256 checksum explicitly. The importer reads the file without executing it,
fetching references or launching an inference server. Python source formats use
the local Python interpreter only to parse an AST, in isolated/no-site mode; they
never import or execute the source. Python is a developer rebuild dependency, not
a shipped runtime requirement.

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

Additional formats are `python-argparse` (literal CLI declarations),
`python-annotated` (SGLang records), `python-fields` (selected typed classes),
`python-env` and `go-env` (actual environment lookups/declarations),
`commander-options` (literal CLI options), and `zod-object` (a selected declarative
schema and local constants). They preserve explicit aliases, value/list/JSON shapes,
recognized actions and primitive/nested bounds. Derived/no-CLI fields are excluded;
custom parsers, refinements and unresolved expressions are not executed or guessed.

Input is limited to 4 MiB with bounded structure; generated catalogs use the
catalog-only 2-MiB/150,000-node budget. Merged catalogs allow up to 8,000 definitions
and 32 source artifacts. User proposals retain 256 KiB/20,000 nodes/depth 16. The source URL
must be HTTPS and contain the supplied full commit revision. Its input checksum
is checked before parsing. A declared revision is source provenance, not proof
that an installed server runs that commit.

JSON Schema imports retain supported nested properties, array items/lengths,
required/additional properties, unions, scalar enums, numeric inclusive/exclusive
bounds and string lengths. This is a bounded subset, not a complete JSON Schema
implementation: custom validators, regexes and unsupported conditional constraints
remain unresolved. Reviewed declarative rules handle selected cross-field conflicts.
`documentedDefault` stays descriptive metadata and
never becomes an observed or automatically applied default.

## Shipped generated catalogs

| Server | Pinned source | Imported definitions |
| --- | --- | --- |
| llama.cpp | Server README at `8642541b255bfb5dc39cd351a178be09013a55d6` (b11960) | 489 startup/environment names |
| Halogen | FLAGS at `11cb6e9d93cc7cae186a5b070283c7b0ebd13364`; legacy catalog retained | 132 environment names after overlap resolution |
| Strata | DETAILS at `8db8753d55850a1e36cf61db19faf8f08fa90f30` | 47 CLI names + 36 top-level config keys |
| Ollama | OpenAPI + Modelfile + envconfig at `d0e848237e61ea0b4c2a66f825752103abb12b63` | 8 request + 11 model + 35 environment |
| vLLM | `09cfb1a6033f453bbb666fe01eb94127b5965b32` | 269 startup + 329 environment + 69 request |
| SGLang | `21ef22b439ad573d7c0ead8cd38dc6b8bfdcb179` | 557 startup + 954 environment; six reviewed request definitions are separate |
| LM Studio | lms `cdf919fc5c3b9728cf841e8b0adedc64d0221279`; SDK `b4c6e98fd0de673e391d19db1083ddb02852bc10` | 21 CLI load flags + 36 model fields |
| KoboldCpp | `69dedbeb1de423945b7f5f9a8330008bcf330aac` | 185 startup |
| TabbyAPI | `220bcaaa04cd3ac13a4fc06eff0e99016e5ecb38` | 48 model fields |
| TGI | `b4adbf2f6e2e721280bd0ea5f91d70f7d033f5ed` | 19 request |
| MLX-LM | `bf0446b2820054c4f760439919691738f959928b` | 26 startup; declared launch adapter |
| LMDeploy | `3d6f0bbfceda3095d7959c72d534f9bb385f15ae` | 19 startup; declared launch adapter |

Catalog artifacts record the source URL, revision and input SHA-256. These counts
exclude the shared `$argv` launch field and describe documented scoped names, not
validated controls. Existing typed native definitions override matching imported
`scope:key` entries. Unlisted native settings remain stageable as unverified data.
The [manifest](../schemas/upstream/catalog-sources.json) names all 26 rebuilt
artifacts and input hashes. Rebuild into a new review directory:

```powershell
node scripts/rebuild-runner-catalogs.cjs --manifest schemas/upstream/catalog-sources.json --input-dir C:/sources --output-dir C:/review/catalogs-new
```

The command downloads nothing, validates every named input and duplicate/path
boundary before writing, and refuses an existing output directory. Compare against
the shipped artifacts and review unresolved entries before accepting changes.

## Describe a new server

Detection and attachment retain the
[existing descriptor contract](RUNNER_ATTACHMENT_ADAPTERS.md). Additional fields:

| Field | Purpose |
| --- | --- |
| `catalog` | Validated generated JSON. Alone, this provides stage-only scopes/definitions; manual `staging` entries override it |
| `catalogs` | Up to 32 generated artifacts for distinct source files/scopes. Identical entries deduplicate; conflicting definitions require an explicit `staging` override |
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
unknown model facts, no native tokenizer or native session-slot mapping, and a
request-only control driver. Its reviewed full launch compiler requires independently
established process ownership. A catalog cannot alter those facts. Context semantics and model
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

This does not make every live setting controllable/verified, generate native
write/readback implementations, migrate resident speech/vision/embedding services,
install third-party executable plugins, or continuously track upstream releases.
Those are separate native/role-specific additions. An adapter must implement each
native operation it claims; shared consumers no longer need a central server-name
entry for the migrated functions.

Strata combines two catalogs; Ollama combines three. Native control
permission gates are unchanged. Ollama's request
definitions come from `ModelOptions`, representing fields within the native API's
`options` object; a separate apply operation compiles and dispatches the request.
Its `stop` union retains supported nested validation while unsupported source
constraints remain unresolved. Model-scope definitions are separate
Modelfile parameter declarations, so counts are scoped definitions rather than
distinct parameter names. Strata's flags/config fields with no explicit type stay
generic JSON. Cataloged daemon variables have known names, with values/runtime
effects requiring native checks. Undocumented fields remain stageable as unverified
data; this import does not claim exhaustive upstream coverage.

## Verification and maintenance

The [0.47.0 qualification](qualification-0.47.0/REPORT.md) covers the new static
parsers/constraints, byte reproduction, native identity fixtures, actual Windows
owned restart and source desktop journey. Linux/macOS ownership uses OS fixtures.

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
