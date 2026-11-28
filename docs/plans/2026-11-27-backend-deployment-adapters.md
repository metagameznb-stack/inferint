# Reproduce the backend behind a configured setup

Owner clarification: exporting Inferint must reproduce the backend actually in
use, its model and settings on the destination. Attaching a compatible endpoint
does not capture the backend's installation. An explicit shared-service binding
remains useful, but does not satisfy local reproduction.

Deployment is now an optional lifecycle facet of the existing shipped inference
adapter registry. There is one source of backend identity. The common manifest,
capture coordinator and destination planner resolve that facet rather than
enumerating server families again. Existing llama.cpp/Ollama behavior moves into
their facets; LM Studio and legacy Strata supply native implementations.

The required hooks are `capture(context)`, `plan(context)` and `verify(context)`.
Capture closes the native dependency graph and returns a portable launch profile.
Plan binds destination paths, ports and resource limits. Verify checks native
identity, model identity and an actual bounded inference response. Optional
`discover`, `prepare`, `refresh`, `afterSpawn`, `environment`, `validate` and
`mutableArtifact` hooks handle native differences. The last hook permits resetting
only known vendor-generated files in an uncommitted staging version, preserving
the changed file before copying the verified payload. Published previous versions
remain protected; restoration uses rollback.

Common code retains streamed hashes, disk admission, installation locks,
fresh identities, path confinement, process ownership, journaled activation and
rollback. No endpoint or package may supply executable adapter code. Missing
native deployment support leaves the component unresolved and prevents a complete
package. Adding another backend requires its shipped facet and meaningful native
verification; it does not require a new central family switch.

LM Studio captures runtime/CLI/engines, model store and defaults plus exact SDK
load configurations. A private destination user profile selects its private home;
source keys and identity files are excluded. Native memory admission, endpoint
ownership and full load-config readback precede success. Authentication currently
requires additional destination provisioning, so authenticated source layouts
block completeness. Native headless CPU reproduction is verified separately from
desktop-app acceptance; GUI capture has only synthetic coverage.

The installed Strata Python frontend captures its Python ABI/stdlib/packages,
native engine/libraries, referenced packs/shards, tokenizer, MTP and native JSON
settings. Restart reads the current private config so later staged changes persist.
Admission respects its selected NVIDIA GPU, minimum free VRAM and bounded context.
The pinned source catalog permits a conservative streaming-memory admission for
the matching Qwen3.8-Flash-Next tier, rather than treating SSD-streamed weights as
fully resident. That estimate is not measured peak memory or broad MoE validation.
Newer upstream desktop/terminal layouts need their own native support. Program
hooks and MCP dependencies require explicit additional deployment closure.

Acceptance evidence and remaining physical-machine gates are recorded in
[the 0.38.0 report](../qualification-0.38.0/REPORT.md). Local Windows production
now uses 0.38.0; 0.36.0 remains available for rollback.

Primary references consulted: [LM Studio headless runtime](https://lmstudio.ai/docs/developer/core/headless),
[runtime CLI](https://lmstudio.ai/docs/cli/runtime/runtime),
[LM Studio home resolution source](https://github.com/lmstudio-ai/lmstudio-js/blob/main/packages/lms-common-server/src/findLMStudioHome.ts),
the locally installed `@lmstudio/sdk` declarations, and the pinned local Strata
Python frontend/catalog. [Current Strata upstream](https://github.com/Niko1221/Strata)
has a different application layout; it does not establish compatibility with this
legacy capture implementation.
