# Adaptive inference adapters: architecture and execution

Date: 2026-11-30. Source candidate 0.48.0. Scope: core inference-server connection,
compatibility evidence and declarative request adaptation. Production stays 0.40.0.

## Accepted product behavior

1. Prefer a named included native adapter without weakening its version/ownership gates.
2. For unknown OpenAI/Anthropic interfaces, fit locally from bounded templates and
   same-server API schemas. Persist tested capabilities and an inert definition.
3. When online fitting is requested, use actual web evidence and an already-loaded
   local model to propose an extension, then run the same tests before activation.

Keep working partial support. A candidate must improve coverage without losing
existing passing tests. Unknown/unauthorized is distinct from unsupported. Neither
generated definitions nor protocol detection grant lifecycle rights.

## Execution completed

- Added a shared definition/transport layer and six behavioral capability recipes.
- Added bounded same-server schema fitting, per-model evidence/cache, stale/credential
  invalidation, cancellation and unreadable-record preservation.
- Added source-grounded local-reviewer proposals using existing web/context/resource
  services and compact examples from shipped server catalogs.
- Added normal-chat integration, Anthropic translation and sender-checked desktop
  actions. Connections exposes protocol, fitting mode, model, reviewer and evidence.
- Verified backend regressions and an actual source desktop offline → research →
  proposal test → chat journey with isolated controlled providers.

See [the guide and module walkthrough](../ADAPTIVE_INFERENCE_ADAPTERS.md) and
[qualification](../qualification-0.48.0/REPORT.md).

## Deliberate boundaries

No executable adapter installation, self-modifying source, model downloads, external
process adoption, controller generation or production promotion. Broader protocol
primitives, capability tests and native effect readback extend this framework
incrementally; they are not inferred from successful chat. Manual browser completion
retains a research job and requires an explicit online-fit retry.
