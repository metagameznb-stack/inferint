# Apply native inference-server settings

Source candidate **0.46.0**, 2026-11-30. Production remains 0.40.0 until a separate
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

Native CLI values compile directly to argument-array entries: strings/numbers are
values, `true` is a bare switch, and `false`/`null` remove that flag. A string
`"false"` sends a literal value. Arrays repeat the flag with each scalar value;
use a native comma-separated string when the server expects one list argument.
Known editor aliases are removed together. Special compound/positional syntax
needs an explicit adapter mapping. Resource settings with a managed editor mapping
retain that editor's type/range restrictions and require explicit replacement values.

Ollama daemon example:

```json
{"environment":{"OLLAMA_NUM_PARALLEL":"1","OLLAMA_KV_CACHE_TYPE":"q8_0"}}
```

Environment values must be strings. Only cataloged native names or the existing
reviewed Ollama daemon list can be applied; this is not unrestricted modification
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
| Ollama | Reviewed native options via `/api/chat` | Existing reviewed daemon environment keys | Imported Modelfile parameters via a separate native profile |
| LM Studio | Guarded native OpenAI fields | Existing dedicated controls remain separate | No new general model-parameter mapping |
| Halogen | Guarded native OpenAI fields; request-only authority | Imported environment names on an owned profile | No new model mapping |
| vLLM / SGLang | Guarded native OpenAI fields; request-only authority | Existing explicitly mapped startup definitions on an owned profile | No new model mapping |

Unmapped startup/environment/model values remain stageable but cannot be applied
without a shipped mapping. The apply path does not expand the catalogs, install
new servers, add remote process ownership or infer undocumented protocols.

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
- Adapter descriptors: declare `nativeSettings` mappings; request-only drivers grant
  no lifecycle permission.
- `native-settings-apply.cjs`: fresh review, target/authority fencing, shared lock,
  checkpoints, dispatch, persistence and operation recovery.
- `native-request.cjs` and `core.cjs`: bounded request compilation and streaming.
- `settings-runtime.cjs` / `runner-settings.cjs`: existing owned-process transactions.
- Main/preload/native settings panel: sender-checked review, explicit confirmation,
  cancellation and result display.

See [qualification](qualification-0.46.0/REPORT.md) for test scope. Primary protocol
references: [Ollama chat](https://docs.ollama.com/api/chat),
[Ollama model creation](https://docs.ollama.com/api/create), and the
[pinned Strata configuration reference](https://github.com/Niko1221/Strata/blob/8db8753d55850a1e36cf61db19faf8f08fa90f30/docs/DETAILS.md).
