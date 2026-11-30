# Apply native inference-server settings

Source candidate **0.47.0**, 2026-11-30. Production remains 0.40.0 until a separate
release is packaged and promoted. This adds an apply operation to the existing
native-settings drafts. It does not make every imported name a verified control.

## What to do

1. Discover and confirm the environment. Connect the model you intend to change.
2. For request/model changes, enable scoped runner controls. Halogen, vLLM and
   SGLang offer request-only controls; this grants no load/unload/restart authority.
3. Open **Runner controls → Native settings**. Enter a native JSON document.
4. Choose **Review native settings**, then **Stage native settings**.
5. Choose **Review saved draft for apply**. Read the operation, target and warnings.
6. Choose **Apply reviewed settings**, then confirm the native desktop prompt.
   Cancelling leaves the saved draft and applied settings unchanged.

Apply previews expire after five minutes. Editing the draft, changing the runner,
model, version, catalog or authority requires another review. An old draft without
an apply-era catalog fingerprint must be evaluated and staged again. Drafts survive
restart; preview tokens do not. Active inference, optimization, baseline benchmarks,
native-state operations and other applies block conflicting changes.

Use separate drafts for **request**, **model**, and **startup/environment** groups.
Startup and environment can be applied together. Mixing the other groups is
rejected before any changes; Inferint does not silently apply part of a document.

## Request settings

These settings persist in Inferint's local state and accompany future requests for
the selected model. They do not change another application's requests or global
server defaults. Applied native values take precedence over matching ordinary
request values. To replace them, apply a new request document; it replaces the
whole native request preset. Apply `{"request":{}}` to clear it.

Ollama example:

```json
{"request":{"temperature":0.3,"top_p":0.9,"seed":42,"stop":["END"],"num_predict":512}}
```

Ollama options use `/api/chat` with a native `options` object. Text, inline images,
tool calls/results, reasoning and token usage are translated to the existing chat
pipeline. Stream errors or missing completion markers fail the request. Summary
requests retain the same native options. Known Ollama option names are required
because its API may ignore unknown names. Native `num_predict` participates in the
host reply budget; unbounded sentinels are rejected. `num_ctx` participates in
context fitting and fresh resource checks.

Other supported families compile native request fields into their OpenAI chat
request body. Unknown request extras retain their unverified status; accepting a
draft or sending an HTTP request does not prove that a server used them. Host-owned
fields such as model, messages, tools, streaming, slot identity and token-budget
aliases cannot be replaced through raw native fields.

## Startup and environment settings

An Inferint-managed profile must already be running on the confirmed loopback
endpoint. Discovery or a model-control authorization alone does not grant ownership
of a server started elsewhere. Native apply uses the existing process-ownership
check, configuration archive, resource preflight, restart, startup check and rollback
transaction. It never runs a shell command assembled from the draft.

Strata example:

```json
{"startup":{"--max-context":8192,"--kv":"k8v4","parallel":1,"reasoning_budget_tokens":2048}}
```

Strata flags change the private configuration's `args` array. Documented top-level
keys change that JSON object while preserving unrelated fields. The existing
private-config rules apply; save the managed profile first if its source config
has not been copied into Inferint's configuration directory.

llama.cpp example:

```json
{"startup":{"--ctx-size":8192,"--threads":8,"--batch-size":256}}
```

Native CLI values compile directly to argument-array entries. Imported argument
metadata distinguishes scalar values, multiple values, JSON objects, valueless
switches and explicit negative boolean flags. For example, a declared list becomes
`--devices 0 1`; a JSON argument stays one JSON string. A declared boolean-optional
flag can compile `false` to its native `--no-…` spelling. Custom parser shapes
require the full launch-array path below. Older untyped Markdown entries retain
their original conventions: true is a switch, false/null removes it, and arrays
repeat a flag. Known aliases are removed together. Explicit type/nullability and
managed-editor/resource restrictions still apply.

### Use any startup syntax with a full launch array

For a persistent server process already launched and owned by Inferint:

1. Open **Native settings → Use current launch arguments**. This fills the editor
   with the current literal argument array. For Strata, it copies the engine
   arguments inside the private JSON configuration.
2. Edit the required options. Keep the executable/module prefix, endpoint, model,
   configuration path and credentials unchanged. Change those in a stopped profile.
3. Review, stage, review the saved apply operation and inspect its concrete launch.
4. Confirm apply. Inferint checks ownership/resources, checkpoints, restarts and
   checks the endpoint/model. A failed candidate attempts the archived launch.

Example shape; the actual arguments must come from your running profile:

```json
{"startup":{"$argv":["--model","C:/models/example.gguf","--host","127.0.0.1","--port","8080","--ctx-size","8192","--threads","8"]}}
```

`$argv` replaces the full argument array, not just the displayed changed flags.
Use it separately from individual startup fields; environment settings can accompany
it. Arguments remain literal entries: no shell, command substitution or piped command
is run. The array is bounded to 200 entries, each at most 50,000 characters, within
the existing 256-KiB proposal budget. Known resource flags require explicit bounded
replacement values and feed resource preflight. Custom options can still have
unknown resource cost or effects. Successful startup does not prove they worked.

This path includes **generic OpenAI-compatible servers**. Choose an explicit
MLX-LM/LMDeploy managed-launch adapter when appropriate; that declaration does not
change the service's observed generic native identity. It does not take ownership
of an externally launched server. Daemons, containers, services and remote hosts
need their appropriate controller; a client command that exits is not a persistent
owned server. See [the server research and controller matrix](INFERENCE_SERVER_COVERAGE.md).

Ollama daemon example:

```json
{"environment":{"OLLAMA_NUM_PARALLEL":"1","OLLAMA_KV_CACHE_TYPE":"q8_0"}}
```

Environment values must be strings. Only cataloged native names or reviewed shared
GPU visibility variables can be applied; this is not unrestricted modification
of the parent application's environment. Identity, endpoint, source configuration,
credential and process-loader changes require editing the stopped launch profile.
For example, changing the host, port, model source, PATH or NODE_OPTIONS is refused.

## Ollama model parameters

```json
{"model":{"temperature":0.4,"repeat_penalty":1.1,"seed":42,"num_predict":512}}
```

The selected model must be loaded and explicitly authorized. Inferint calls
`/api/create` to create an `inferint-settings-…:latest` profile from it, unloads the
selected instance and loads the new profile. It switches the existing conversation
to that profile while retaining the original source tag. Approved discovery is
updated only for that authorized new alias; unrelated model-list changes still
require review. Existing native request overrides remain in force. An explicit
ordinary reply budget takes precedence over a model-default `num_predict`; native
request `num_predict` takes precedence over both.

The native operation and previous binding are archived before mutation. Failed
operations attempt to restore the original selection. If recovery is uncertain,
new requests are blocked for review. A timed-out create can leave an unused model
profile; Inferint does not automatically retry creation or delete arbitrary tags.
An optimization-managed instance must be restored before this operation.

## Coverage

| Family | Request apply | Managed startup/environment apply | Model-parameter apply |
| --- | --- | --- | --- |
| llama.cpp | Guarded native OpenAI fields | Imported long flags/environment names; reviewed special mappings | Separate native model-file changes are not inferred |
| Strata | Guarded native OpenAI fields | Imported flags and top-level private config keys | Use its mapped startup configuration |
| Ollama | Reviewed native options via `/api/chat` | Cataloged daemon environment keys and owned full launch | Imported Modelfile parameters via a separate native profile |
| LM Studio | Guarded native OpenAI fields | CLI catalog/full launch only for a persistent owned process; dedicated daemon/SDK controls remain separate | SDK load catalog is stageable; no new general model mapping |
| Halogen | Guarded native OpenAI fields; request-only authority | Imported environment names on an owned profile | No new model mapping |
| vLLM / SGLang | Guarded native OpenAI fields; selected nested/sampling constraints | Imported CLI/environment definitions on an owned profile; full launch for custom syntax | No new model mapping |
| TabbyAPI | Guarded native OpenAI fields | Owned full launch | Imported model schema is stageable; load API not newly mapped |
| KoboldCpp | Guarded native OpenAI fields | Imported CLI and owned full launch | No new model mapping |
| TGI | Guarded native OpenAI fields with imported request constraints | Owned full launch | No model-switch claim from the request model field |
| MLX-LM / LMDeploy | Generic compatible request path | Declared launch catalogs and owned full launch | No automatic native identity or model-load mapping |
| Generic compatible | Guarded native OpenAI fields; request-only authority | Owned full launch; explicit ownership required | Unknown |

Unmapped individual startup/environment/model values remain stageable but cannot be
applied without a shipped mapping. Full launch arrays are the explicit fallback for
startup syntax. This does not install servers, acquire remote ownership or infer
native protocols. A catalog can describe settings unavailable in the installed
version; version-specific compatibility and individual readback remain necessary.

## Resources, results and recovery

Known resource violations block application. Fresh checks repeat before mutation;
unknown allocation/quality evidence stays visible rather than becoming a feasibility
claim. Context changes must fit saved conversations. Conversations are checkpointed
before disruptive operations; unfinished generations and tool calls are not replayed.
Startup success or a successful native API response does not verify every option's
effect, device placement, quality or performance. Setting-specific readback and
broader verification remain separate work.

Private native values stay in local state/drafts/transaction archives; native apply
audit events contain setting names and provenance. Handle the local data directory
as private. This increment does not extend the small GitHub backup schema to all
new native state. Interrupted operations do not auto-retry. Re-establish ownership
and scoped authorization before resuming a runner marked recovery-required.

## How the code is arranged

- `native-settings-mappings.cjs`: reviewed request, CLI/config and environment syntax.
- `native-cli.cjs`: aliases, argument shapes, full launch and resource flag checks.
- `native-settings-validation.cjs`: supported nested declarative constraints.
- `managed-runner-process.cjs`: OS listener ancestry and owned termination.
- Adapter descriptors: declare `nativeSettings` mappings; request-only drivers grant
  no lifecycle permission.
- `native-settings-apply.cjs`: fresh review, target/authority fencing, shared lock,
  checkpoints, dispatch, persistence and operation recovery.
- `native-request.cjs` and `core.cjs`: bounded request compilation and streaming.
- `settings-runtime.cjs` / `runner-settings.cjs`: existing owned-process transactions.
- Main/preload/native settings panel: sender-checked review, explicit confirmation,
  cancellation and result display.

See [current qualification](qualification-0.47.0/REPORT.md) and
[original apply qualification](qualification-0.46.0/REPORT.md) for test scope. Primary protocol
references: [Ollama chat](https://docs.ollama.com/api/chat),
[Ollama model creation](https://docs.ollama.com/api/create), and the
[pinned Strata configuration reference](https://github.com/Niko1221/Strata/blob/8db8753d55850a1e36cf61db19faf8f08fa90f30/docs/DETAILS.md).
