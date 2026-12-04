# Export and install a configured setup

**0.54.1 update:** exports now carry the project library, historical receipts,
submitted project sources, saved avatars and presentation settings. These can
contain private information without conversation-history export. Destination
IDs and paths are rebound; execution and memory grants require fresh review.
See [portable projects and avatars](PORTABLE_PROJECTS_AND_AVATARS.md).

Inferint 0.38.0 provides **Export setup…** in the sidebar and discovery screen.
It includes the 0.37.0 installer work and adds deployment hooks to the existing inference adapter
registry, including LM Studio and the installed legacy Strata layout. The intent
is to reproduce your actual backend, model and settings on the other PC.
Create one package, copy its entire directory to each destination Windows PC,
and run **Setup.cmd**. No Node installation or developer checkout is required on
the destination. Keep the package directory together; `deployment.json`, `objects`
and `setup` are one package. A ZIP wrapper is not currently produced.

Both regular workspace launchers now use qualified 0.38.0. The production profile
and launchers were backed up, and their data-preservation hashes verified.
Use **Start-Inferint.cmd** or **Start-Inferint.ps1** normally. Testing used separate
profiles; production was left closed for the next normal launch. Physical cross-PC
and broader backend qualification remain open.

Choose a package name, optional shared knowledge, optional private conversation
history, additional skill/workflow/project/tool folders, and any CPU fallback
runtimes. Review the dependency inventory before export. Explicitly mark services
that should remain shared connections and enter their destination URLs. Local
services without a complete deployment provider block export.

The package contains the application and its bundled speech, vision and embedding
resources, captured runner binaries and local model inputs, portable settings,
capability definitions and selected assets. Memory sources are exported canonically
and encrypted again with a fresh destination key. Source machine identities,
process ownership, execution approvals and OS-encrypted credential blobs are not
transferred. Source conversation history is excluded unless selected. Selected
assets and knowledge are plaintext package content; protect the package as you
would the original files. Optional connection credentials use a separate
passphrase-encrypted payload and destination OS credential encryption.

Setup checks hashes, platform, available disk/RAM/GPU memory, paths and ports. It
shows adaptations before installation. It preserves model identity and can use an
explicitly packaged CPU runtime when the target lacks suitable GPU capacity.
It does not silently download a different model or change its quantization.
Packages with remote connections require those services and accounts to be
available. Missing accounts remain **Needs setup**.

Files install into versioned directories under the selected current-user root.
The previous application/data version remains available. An interrupted install
can be retried; matching staged files are reused after verification. Verification
failure leaves the previous version active. **Restore previous version** switches
back to its saved application/data pair; changes made after the upgrade remain in
the newer data directory. Close deployed Inferint before updating or rolling back.
Use **Start-Inferint.cmd** in the destination root for subsequent launches.

## Current provider coverage

| Component | Behavior |
| --- | --- |
| Windows x64 Inferint | Packaged application and bundled local services |
| Native llama.cpp | Runtime directory, explicit local model/projector/draft inputs, bounded context and destination inference verification |
| Owned Ollama | Runtime directory and explicit `OLLAMA_MODELS` store; sequential CPU inference checks of packaged models |
| LM Studio / llmster | Runtime, CLI, engines, model store, defaults and exact SDK load recipes; private destination home and new vendor credentials. Real headless CPU clone/inference/settings check passed; GUI path has fixture-level coverage only |
| Legacy Strata Python frontend + native engine | Python/base runtime, native libraries, packs/shards, tokenizer, MTP and native JSON settings. Fixtures and the installed 87 GB source inventory pass; full physical copy/inference remains unqualified |
| Other local servers, including Halogen/vLLM/SGLang | Missing deployment lifecycle keeps required closure unresolved; detection/attachment support alone does not reproduce an installation |
| Shared inference services | Explicit external URL, account provisioning and model-list verification |
| Declarative skills/connectors | Definitions and inspection evidence; fresh local approval, credentials/setup where required |
| Additional workflow/project/tool folders | Portable assets; executable workflows still require destination workspace and command approval |

This first implementation supports Windows-to-Windows deployment. Native runner
admission is deliberately bounded: explicit llama.cpp context 512–16,384, protected
RAM/GPU estimates, loopback endpoints, owned processes and no automatic model
substitution. These estimates are admission guards, not an OOM guarantee or
performance qualification. Native KV snapshots and in-flight tasks are not migrated.
Managed runner startup rechecks resource capacity and port availability and
applies the bounded deployment envelope, including CPU fallback. Larger or custom
automatic-start configurations require further qualification. Shared
service checks establish availability/model identity, not full workflow behavior.
Large selected knowledge exports currently have a 25 MiB canonical transfer budget;
model and file payloads stream independently and are not subject to that limit.

Package hashes detect corruption; local package publishers are not authenticated.
Install only packages whose source you trust. No administrative service, remote
fleet controller, driver installer, arbitrary package script execution or Linux
provider is added. Broad deployment qualification on different PCs remains open.

LM Studio server authentication and Strata API keys require destination
provisioning; these native authenticated layouts currently block complete export.
Strata program hooks/MCP dependencies need their own explicit deployment closure.
The Strata adapter targets the installed Python frontend, not upstream's newer
desktop/terminal layout. Its pinned streaming-model catalog provides conservative
RAM admission, not a measured peak-memory guarantee. Model/context settings stay
bounded by the qualified deployment envelope.

Providers are trusted shipped code on each inference adapter's `deployment`
facet: `capture`, `plan`, `verify`, and optional preparation, startup and readback
hooks. Package manifests contain data, never downloaded adapter code. Adding a
server requires its native packaging and verification implementation; a common
inference API cannot describe every backend's local dependencies.

Implementation: `src/deployment/`. Requirement:
[configured deployment installer](specs/2026-11-27-configured-deployment-installer.md).
Focused tests: `node --test test/deployment.test.cjs`. Isolated native journey:
`node scripts/qualify-deployment.cjs export`, then `install`, then `restart`; after an upgrade, `rollback` also verifies both versions.
The script uses `.cache/deployment-qualification` and refuses to overwrite its
existing package. It leaves production profiles and existing servers untouched.
