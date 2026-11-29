# Reduce manual inference-adapter maintenance

## Objective and boundary

Import upstream setting definitions as inert, versioned catalogs and move shared
core server dispatch behind the existing adapter registry. Keep persisted server
IDs, control authorization, resource admission, rollback and model behavior gates.
This change does not alter chat composition, speech/vision services, memory,
deployment payloads or production startup. Native protocol implementations remain
explicit adapter exceptions; imported schemas never grant apply authority.

## Architecture

1. **Catalog import:** an offline developer command accepts local upstream JSON
   Schema/OpenAPI or documented CLI tables, an exact upstream revision and SHA-256.
   It emits deterministic stage-only definitions with source provenance. No imports,
   scripts, remote references or inference-server processes are executed. Ambiguous
   types stay generic JSON. Generated artifacts are reviewed and shipped with source.
2. **Registry composition:** each adapter declares its generated catalog and optional
   native control/runtime hooks. Shared registry methods combine imported definitions
   with explicit overrides. Existing hand-written mappings take precedence. Unknown
   settings remain stageable and unverified; imports cannot change runtime support.
3. **Shared consumers:** core generation mapping, native-slot request parameters,
   tokenizer dispatch, context/model facts, control aliases, dashboard projections
   and profile-editor mappings consume registry hooks rather than server-name
   branches. Native control selection also comes from the adapter.
   Existing native driver algorithms are retained behind that selection seam.
4. **Exceptions:** strict native KV export, version-specific optimization protocols,
   process ownership and resource admission continue to require their native adapters.
   A server's OpenAPI or CLI list cannot establish these behaviors. Remaining native
   implementation branches are documented rather than disguised as generic support.

## Execution sequence

- Implement deterministic import/validation and a pinned upstream CLI catalog.
- Extend the registry with reviewed catalogs, runtime facts and control factories.
- Move shared request/tokenizer/context dispatch onto these contracts, preserving
  default generic behavior and current server-specific restrictions.
- Prove a newly registered fixture adapter works through those consumers without
  editing their server lists; check malformed imports, stale provenance and overrides.
- Run focused and full regression plus the source app integration journey. Record
  actual scope in the adapter guide. Keep production at 0.40.0.

The implementation also moves native attached-process discovery and CPU-fallback
availability into deployment providers. Resource-profile augmentation lives beside
the native profile mapping. Generic orchestration does not acquire new ownership.

## Acceptance

Re-importing identical bytes produces identical catalog output. Changed/missing
source hashes, executable/remote schema content and invalid definitions fail closed.
Imported defaults are documentation, never observations. New fixture adapters can
supply tokenizer, context, generation and control hooks through one descriptor.
Existing unsupported settings and native protocol gates remain unsupported.

## Research

llama.cpp's server README documents CLI options and environment bindings; its
argument implementation is C++, so arbitrary source execution is unnecessary.
vLLM and SGLang also have server-specific startup definitions; OpenAPI request
schemas do not cover all engine/launch settings. Import formats are complementary,
with thin manual overrides for nonstandard semantics.

- https://github.com/ggml-org/llama.cpp/blob/b11960/tools/server/README.md
- https://docs.vllm.ai/en/stable/configuration/engine_args/
- https://docs.vllm.ai/en/stable/serving/openai_compatible_server.html
- https://docs.sglang.ai/advanced_features/server_arguments.html

## Outcome

The core scope is implemented in source candidate 0.44.0. Both generated catalogs
reproduce exactly, new-descriptor conformance passes, and the full backend and
source-app regressions pass. Native protocol and role-specific exceptions remain
as described above. See [qualification](../qualification-0.44.0/REPORT.md).
