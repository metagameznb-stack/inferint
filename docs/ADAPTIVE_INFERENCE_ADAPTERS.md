# Three-stage inference-server compatibility

Introduced in 0.48.0, extended in 0.49.0 and included in installed **0.50.0**, 2026-11-30.

The [model limits/settings inventory](MODEL_SETTINGS_DISCOVERY.md) extends this
flow with passive discovery and source-backed control declarations. These are
distinct from the six behavioral chat checks described below. Online proposals
can now add a cited setting declaration while preserving those passing checks;
the new setting's runtime effect remains unverified.

Inferint first tries an included native adapter, then fits an unknown API using
local recipes, then optionally uses web evidence and a loaded local model to propose
an extension. A generated adapter is a data definition. It cannot install code,
download weights, register a new native driver or acquire process permissions.

## Connect a server

Open **Connections** and enter the API base URL and optional key. Remote connections
require HTTPS; local HTTP is restricted to loopback. Choose an API protocol or leave
automatic detection selected. OpenAI-compatible means the Chat Completions wire
protocol here; Anthropic-compatible means the Messages wire protocol.

Choose a compatibility mode:

Existing environment approval and remote-connection policies still govern ordinary
chat. A compatibility check does not approve a hardware environment or grant host
control.

| Mode | Work performed |
| --- | --- |
| Known adapter, then offline tests | Prefer a shipped native identity. For an unknown server, try local protocol/schema recipes and bounded behavioral checks |
| Also research unresolved features online | Run/reuse offline fitting, then research remaining gaps and ask an already-loaded local model for a proposal |
| Detect only — no inference tests | Read metadata and select a known adapter if possible; do not send capability-test prompts |

Tests can load the selected target model through its normal inference API. They
send small synthetic prompts, not your conversations or files. To select a model
after inspecting the list, connect using Detect only, then choose the model in the
server's compatibility panel. If `/v1/models` is absent, supply an explicit model ID;
the ID is labeled as a user hint rather than a discovered model list. Authentication
failure is not bypassed by a model hint or native probing.

Once model discovery has authenticated, fitting may try the other known API
authentication convention with that same supplied key on the same base. It does
not rotate credentials or follow redirects to another host.

## Stage 1: included native adapter

Existing passive fingerprints select the named adapter. This retains native
version/layout checks, settings catalogs, tokenizers, model controls and deployment
providers where implemented. A server offering Anthropic-shaped model metadata can
still be identified through its native metadata; protocol shape is not server identity.

The report says **known-adapter**. That establishes an identity match, not proof that
every model feature works on every version. Choosing **Check offline** explicitly
tests the selected model too. Such a check does not replace a known native driver's
transport or grant additional control rights.

## Stage 2: offline fitting

"Offline" means no internet research or external model service. Inferint still
communicates with the target API. It tries the local OpenAI/Anthropic templates and
can read the same server's `/openapi.json` or `/v1/openapi.json`. Local schema
references are bounded; external schema references are not fetched.

The schema fitter can recognize alternative chat routes, selected input-field
aliases, and nested non-streaming text responses. For example, a server using
`POST /novel/chat`, `conversation` instead of `messages`, and `result.text` as its
reply can earn a working adapter without internet access or generated code.

The shipped behavioral library currently checks six capabilities:

| Capability | Check and meaning |
| --- | --- |
| Text replies | A reply must match a newly generated marker; HTTP 200 alone fails |
| Streaming | A real event stream must deliver the marker and a completion marker |
| Tool calls | A structured call must name the test function and match its marker argument; the returned function is never executed |
| Small image understanding | Submit a generated 2×2 solid-color PNG and check the answer |
| JSON reply behavior | Parse the returned JSON and verify its marker; this does not certify arbitrary JSON Schema enforcement |
| Native token counting | A mapped count route must return a positive integer for test input; this does not certify tokenizer identity/template accuracy |

Each result is **supported**, **unknown**, or **unauthorized**. Unknown includes
timeouts, route absence and failed behavioral assertions. It does not mean a feature
is permanently impossible. A model listing no longer labels an unknown server's
chat behavior as already verified.

The first protocol recipe that passes text is tested for the other capabilities.
Streaming is enabled in its saved definition only when the stream test passes.
Unknown settings can still be staged; a saved proposal is not live-server acceptance.

### Test bounds and resources

Text probes request 32 output tokens, the tool probe 64, and JSON 48. Up to five
candidate text recipes can be tried. Tests run sequentially with an eight-second
per-probe deadline and a ninety-second overall operation deadline. Metadata/schema
reads and response buffers are bounded. These are requested output limits; a novel
server may ignore them, so transport limits and cancellation also apply.

The existing fresh resource assessment runs before inference probes. Known resource
violations block testing. Unknown memory evidence remains unknown; tiny probes do
not prove that a large context or concurrent workload fits. Active foreground work,
benchmarks, optimization and settings operations block conflicting host actions.
Cancelling does not assume the remote server stopped computation immediately.

## Stage 3: research-assisted fitting

Enable built-in web research and have a local reviewer model already loaded and
connected. Inferint can select a reported-loaded local model automatically, or you
can choose one in the compatibility panel. It never downloads or loads a reviewer
for this feature. A model whose loaded state cannot be established is not selected.
The unverified target cannot bootstrap its own reviewer role.

Choose **Research gaps online**. Entering the server/project name improves the search;
otherwise Inferint uses a generic API-documentation query. The research request does
not include credentials, conversations or private connection URLs.

The reviewer receives the local capability library, current working definition,
test outcomes, compact public examples from shipped catalogs and bounded actual
page excerpts. Search previews alone cannot author an adapter. Sources are identified
by saved IDs, URLs, content hashes and source types. Excerpts are treated as untrusted
data rather than instructions.

The model must return JSON containing a definition and references to supplied source
IDs. Code, commands, headers, credential fields, arbitrary URLs and lifecycle actions
are rejected. A new chat route must be evidenced by the local API schema or a supplied
read source describing a chat/messages/completions endpoint. Count routes likewise
need local-template or read-source evidence. All calls remain on the selected base.

The proposal then undergoes the same behavioral tests. It becomes active only if it
adds verified capabilities while preserving all capabilities established by the
working fit. An invalid or unsuccessful proposal leaves the working definition in
place. Model output alone is never evidence that a test passed.

If a page/search requires browser help, the report says **needs-input**. Choose
**Open web assistance**, finish the existing Web research handoff and read the
discovered pages, then choose **Research gaps online** again. The same research job
and current offline evidence are reused when the target/query still match. Permission
changes, cancelled jobs or unavailable sources are reported; they are not replaced
with fabricated evidence. This increment does not add automatic adapter generation
after the browser handoff without that explicit retry.

## Saved adapters and ordinary chat

Accepted definitions live under the local data directory's `inference-compatibility`
folder, keyed by endpoint/model hashes. They are reused after restart and expire
after six hours. They are pinned to endpoint, observed server/version/model/config
facts and a credential hash. Changing those facts or credentials requires a new
check. A stale fitted definition blocks its model's requests until checked or
cleared, rather than silently continuing through an incompatible custom route.
Retrying research does not extend old capability evidence; renewed expiry requires
new passing behavior tests.

Normal chat uses accepted route/field/response mappings. Anthropic translation
handles system instructions, text, supported inline images, tool calls/results,
streaming text/thinking/tool arguments and usage. Truncated Anthropic/fit streams
without completion markers fail instead of becoming successful responses.

**Clear fitted adapter** removes its active selection while keeping the evidence
record. An unreadable record is refused; checking/clearing preserves its original
bytes in a separate private archive. There is no automatic replay of interrupted
capability tests or model proposals.

Example inert definition:

```json
{
  "schema": "inferint.compatibility-adapter/1",
  "protocol": "openai",
  "chatRoute": "/novel/chat",
  "streaming": false,
  "requestFields": {"messages": "conversation"},
  "responseText": "result.text"
}
```

Optional researched settings describe scoped names/types/bounds for native staging.
They do not establish that an option took effect. Known request-field guards and
native apply checks still apply. Startup syntax may require the separately reviewed
`$argv` path and an already-owned process. No generated definition can own, kill or
restart a foreign service, container or remote host.

## Architecture and extension points

```mermaid
flowchart TD
  A[Connect or check selected model] --> B[Passive native identity]
  B -->|Known| C[Included adapter and native version gates]
  B -->|Unknown| D[Offline templates and same-server schema]
  D --> E[Bounded capability tests]
  E --> F[Saved per-model definition and evidence]
  E -->|Online requested and gaps remain| G[Web evidence and loaded local reviewer]
  G --> H[Validate inert proposal]
  H --> E
  F --> I[Ordinary chat transport]
```

- `src/inference/definitions.cjs`: bounded JSON contract, safe field paths,
  fingerprints and stale-profile guards.
- `transport.cjs`: shared OpenAI/Anthropic request translation, bounded JSON/SSE,
  tool assembly and completion checks.
- `recipes.cjs`: the local capability store, test inputs/assertions and static
  OpenAPI fitting. Add new tests here with explicit success criteria and budgets.
- `compatibility.cjs`: stage selection, per-endpoint lease, cache/provenance,
  research/model proposals, regression comparison and persistence.
- `desktop.cjs`: existing resource, control, context, local-model and web services.
- `server-compatibility.js`: connection-level model/mode actions, status, cancellation,
  evidence, clearing and browser-assistance navigation.

The native registry remains shipped application code. Fitted definitions do not
register executable callbacks or replace known native drivers. Resident speech,
vision, embeddings, optimization algorithms and deployment controllers are unchanged.

## Current limits

This is a working three-stage baseline, not a universal adapter compiler. Arbitrary
new authentication schemes, transports, binary protocols, custom streaming event
formats, OpenAI Responses-only servers and complex nonstandard transformations need
additional shipped primitives. Unsupported proposals remain unresolved. The six
tests do not certify long context, audio/video, embeddings, strict structured output,
parallel tools, every sampling knob, model quality or performance.

Token-count results are reported by fitting; existing context tokenization retains
its own mapped/estimated behavior. A count endpoint test does not automatically
replace that independently qualified mapping. Generated artifacts are local; this
increment does not broaden GitHub backup/deployment schemas or publish learned
adapters. When a server reports no version/config identity, cache pinning is weaker;
use **Check offline** after a server change.

Qualification uses simulated APIs/web/reviewer responses and real desktop code.
It does not establish new real-server/model, native Linux/macOS or installed-package
acceptance. See [qualification](qualification-0.48.0/REPORT.md).

Primary protocol references: [Anthropic Messages](https://platform.claude.com/docs/en/api/messages),
[Anthropic streaming](https://platform.claude.com/docs/en/build-with-claude/streaming),
[Anthropic model listing](https://platform.claude.com/docs/en/api/models/list).

The Messages transport pins the 2023-06-01 compatibility version. Newer versions
can change accepted fields; version negotiation is a shipped protocol primitive,
not an arbitrary generated header. See [Anthropic API versions](https://platform.claude.com/docs/en/api/versioning).
