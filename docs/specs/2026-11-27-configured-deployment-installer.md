# Configured Inferint deployment installer

Status: Windows baseline implemented in the unpromoted 0.37.0 candidate;
backend-adapter deployment added in 0.38.0 source. Broader provider coverage,
physical cross-PC and different-hardware acceptance remain open. Qualified
local Windows production is now 0.38.0 within its documented coverage. See
[current coverage](../CONFIGURED_DEPLOYMENT.md).

## Product outcome

Configure a working Inferint environment once, export an installable deployment
package, and run that package on each employee or client-office PC. Each target
receives the packaged applications, models, tools, workflows, skills and settings,
with destination-specific paths, accounts and hardware resolved automatically.

Owner clarification: reproduce the actual backend in use, including llama.cpp,
LM Studio and Strata, with its model and settings. A generic compatible API or a
shared URL is not equivalent to installing that backend on the destination.
Missing deployment adapters remain unfinished coverage, not a completed substitute.
Each shipped inference adapter may supply a deployment lifecycle; the common
planner and package contract must not need a separate server-family table.

The same versioned package must support five independent installations. It must
also support a declared shared-service arrangement when a workflow connects to an
office server. Remote fleet orchestration is separate from running this installer
on each target.

The user journey is **Export setup → review package contents → Build package** on
the source, then **Open Setup → review destination plan → Install → verify Ready**
on each destination. Progress, cancellation and recovery belong to that workflow.
Required OS approvals or account sign-ins are presented when actually needed.

## Capture the connected dependency graph

Every configured connection and required dependency must have an inventory entry.
Discovery records configured components, including ones currently stopped. The
exporter resolves their transitive dependencies rather than copying just the app
and visible configuration file.

| Area | Required capture |
|---|---|
| Harness | Exact Inferint version, adapters, extension/tool definitions, feature configuration, model routing and defaults |
| Model runners | Versioned runtime artifacts or pinned install recipe, native configuration, required libraries, environment and launch/service intent |
| Models | Exact weights, hashes, quantization, tokenizers, templates, projectors, selected LoRAs/drafters and speech/vision/embedding models |
| Workflows and skills | Configured workflow/task templates, skill/instruction files, custom prompts, code/configuration and referenced assets; identify missing registrations explicitly |
| Tools | Local MCP/tool servers, executables, language runtimes, locked dependencies, browser/document helpers and permission requirements |
| Knowledge/workspaces | Selected notebooks, source documents and required project assets, with provenance; derived indexes may be rebuilt |
| Settings | Portable application, runner, model, workflow, memory, tool and routing settings; preserve requested values and their provenance |
| Remote connections | Endpoint/service identity, connector configuration, account requirements and connectivity tests; installation of a remote service requires its own exported runtime/assets or deployment authority |

Each component declares one disposition: **included payload**, **pinned installer
payload**, **reuse a verified destination installation**, **shared/remote binding**,
or **unresolved/manual dependency**. Required unresolved components prevent the
exporter from labeling the package complete. Connection to a service alone does
not establish access to its server files or installation procedure.

The source review states the exact package size and completeness. A fully offline
package contains every required install artifact and model. Optional network
acquisition is a declared alternative, with pinned identities and verification;
the offline route must not depend on fetching “latest” during target setup.
Record component redistribution constraints and included notices in the inventory.

## Package and installation contract

Use a versioned deployment manifest and content-addressed, streamed payloads.
The distributable includes an installer/bootstrapper plus its payloads. Large
model sets support ZIP64 or multipart storage, resumable verification and reuse
of matching model blobs. Avoid loading entire models/packages into memory.

The manifest records package identity/version, supported OS/architecture variants,
component identities and hashes, dependency edges, runtime variants, logical
paths and endpoint bindings, portable settings, installation recipes, required
permissions, model/workflow requirements, verification cases and rollback actions.
Hash verification and publisher provenance precede execution. Package contents
are data for known installer operations; arbitrary embedded scripts are not an
automatic execution interface.

An installer reads this plan and then:

1. Discovers OS, CPU, RAM, GPUs/VRAM, drivers, disk/staging space, existing compatible
   components, occupied ports and required account access.
2. Resolves a dependency-ordered destination plan using packaged, supported runtime
   variants. It rebases paths, model aliases, tool commands and endpoint references
   together, assigning fresh machine/installation identities.
3. Preserves logical workflow/model settings and selects resource-safe hardware
   settings. Source optimization measurements are historical evidence; destination
   hardware/configuration changes require fresh qualification.
4. Stages verified components, installs/configures them, registers Inferint-owned
   processes and binds the harness to the actual destination instances. Matching
   existing assets may be reused after verification. Unrelated existing services,
   models and user files are preserved.
5. Runs startup, model/feature, tool/workflow and persistence checks against the
   installed components. Required checks determine readiness. Sign-in requirements,
   unsupported variants and incomplete workflows retain explicit pending status.
6. Commits the installation and its receipt, or restores the prior working install
   when a required step fails. Interrupted installation resumes from a durable
   journal or rolls back without guessing which side effects completed.

Hardware adaptation preserves the packaged model identity and required workflow
semantics. It can choose a packaged compatible CPU/GPU runtime or supported
offload configuration. It must not silently replace weights, quantize models,
drop required context/features, or claim an unsupported destination can run the
workflow. Alternative model profiles must be declared and selected explicitly.
Bounded optimization can follow a working resource-safe baseline.

## Reusable configuration and private data

The default employee/client package is a reusable configured environment with
selected shared knowledge. Personal conversations and private workspace history
are separately selected export options. Machine IDs, process ownership, native
permissions and hardware measurements are regenerated on the destination.

Portable settings retain account/secret references. Each employee can provision
their own account, or an administrator can explicitly configure an organizational
service account. Explicit secret transfer requires a separate encrypted payload
and destination provisioning; source-machine encrypted credential blobs are not
usable destination credentials. Live approvals and in-flight tool operations are
not replayed as installation authority.

Saved native KV state remains optional and compatibility-checked. Conversation
and knowledge content are portable through their canonical formats; encrypted
stores and derived indexes are restored/rebuilt under destination ownership.

## Architecture and initial delivery

Reuse the existing asset hashing/streaming, relocatable manifests, attachment
bundles, resource guards, scoped runner controls and rollback verification.
Deployment providers reference the existing runner/tool IDs and implement capture,
artifact resolution, install planning, installation, readback, verification and
rollback. Shared operations handle common cases; component-specific providers
handle native packaging/configuration differences.

First delivery targets Windows to Windows, with local llama.cpp, owned Ollama,
and the qualified LM Studio runtime closure as initial provider candidates.
Support is published per tested component/version and destination runtime variant.
Linux receives its own payloads and native acceptance; Windows binaries are not
cross-platform artifacts. Review installer trust/elevation and ownership boundaries
before executable installation work, following decision 0002. No new management
daemon or remote authentication boundary is selected by this requirement.

Implementation sequence:

1. Read-only inventory, dependency graph, portable-settings mapping and completeness
   report using the current configured environment.
2. Versioned package writer/reader with streamed artifacts and install-plan preview.
3. Journaled Windows installer and the first verified deployment providers.
4. Workflow/model verification, data choices, update/rollback and repeatable
   installation across multiple destinations.

## Acceptance

- Build one package from a working configured setup and install it on five fresh
  independent Windows profiles/PCs; record which are physical machines versus
  isolated fixtures. Each receives unique instance identity and its configured role.
- Test at least one real destination with different hardware. Preserve exact model
  identity while applying supported destination settings, or stop with a precise
  unmet requirement.
- Reproduce the selected workflows, skills/instructions, model routes, tools,
  required knowledge and settings without manually editing paths or ports.
- Install the fully offline variant with networking disabled and no implicit fetch.
- Reuse matching existing components; handle a port collision and preserve unrelated
  services and user data.
- Reject missing/corrupt payloads before activation; exercise disk/resource
  admission, cancellation, interrupted install/resume and rollback.
- Verify per-user or explicitly shared account provisioning and that unselected
  personal history/credentials are absent from the reusable package.
- Produce a destination receipt listing exact installed identities, adaptations,
  passed tests, pending connections and rollback location. Mark Ready only when
  all required workflows pass. Repeat an upgrade and rollback on a populated target.

## Upstream references checked 2026-11-27

- [Ollama Windows](https://docs.ollama.com/windows): documented per-user installation
  and configurable model storage help define destination paths and prerequisites;
  exporting a running API connection alone does not capture these assets.
- [LM Studio headless deployment](https://lmstudio.ai/docs/developer/core/headless):
  llmster provides a runtime deployment candidate independent of the desktop GUI.
  Its engine, model closure and configuration still need capture and verification.
- [WinGet export](https://learn.microsoft.com/en-us/windows/package-manager/winget/export):
  application/version inventory and batch installation can assist a provider. The
  documented export schema is an app list, so Inferint's settings, models and
  dependency graph require the deployment manifest above.

These references inform provider design. They do not qualify a deployment provider.
