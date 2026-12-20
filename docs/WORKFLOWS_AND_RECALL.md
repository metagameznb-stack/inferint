# Workflows, queued input and earlier conversations

Latest source increment: [unified skill drafting](SKILL_DRAFTING.md) adds template
drafts, URL-to-template drafting, commit-pinned repository traversal and a common
skills list for imported and system-generated proposals. These additions require
a new source build; the installed 0.54.4 qualification below is historical.
The [learning runtime](LEARNING_RUNTIME.md) now connects optional extraction,
reviewed personal/project lessons and skill proposals to this same page.

Included in installed **0.54.4** for the shared desktop and full browser workspace.
See [packaged release verification](qualification-0.54.4/DEPLOYMENT.md) and the
[implementation plan](plans/2026-12-03-harness-capability-expansion.md) for H0–H3
and the separately proposed later milestones. [Qualification and model-comparison results](qualification-harness-2026-12-03/REPORT.md).

## Adjust work or send something next

While a conversation runs, the composer offers **Adjust this task** and **Do this
next**. Enter text and press Send. Stop remains a separate control. Attachments
cannot be added to a queued message.

A correction waits until the current model response and requested tool batch
have settled. It becomes a user message before the next model decision. It does
not cancel an external command, invent a tool result, alter accepted coding
criteria, approve a command or extend a task budget. Coding corrections require
confirmation that the accepted scope and checks stay unchanged. Use the existing
project amendment flow to change what “done” means.

For an attachment, spoken, screen-observation or context-compression turn, use
**Do this next**. Those turns have source/answer checks tied to their original
request. A late correction after a coding task finishes remains available for
review rather than modifying the completed task.

Next requests run in order after settlement, on the admitted conversation/model
route and under the originating browser session or desktop owner. Revocation,
a changed route or a stopped run prevents automatic continuation. After restart,
pending text survives, but no queued work automatically resumes. **Copy for
review** lets you inspect the conversation and possible tool effects before
removing an old item and deciding whether to resend it. A dispatch whose outcome
was uncertain is explicitly marked for review. Never treat that as proof that
its tools did not run.

Each conversation admits at most 32 unresolved inputs, with a global unresolved
budget of 5,000. Text is at most 20,000 characters. Completed/cancelled IDs and
digests remain as deduplication records; their queue text is removed after
checkpoint acknowledgement/cancellation. Completed text remains in normal chat
history. Saving the user message and acknowledging its queue entry share one
runtime transaction. Older messages without IDs remain valid history.

## Import or build a workflow

Open **Workflows & recall** beside the composer. You can:

1. Import a local folder containing `SKILL.md` on desktop, or paste an existing
   `SKILL.md` on either client.
2. Import a skill from a public repository URL containing one discoverable skill.
   For a repository with several skills, choose a local skill folder or paste
   the particular file.
3. Inspect a public repository/article, describe what you want, then choose
   **Build a new workflow with the primary model**.

The builder uses the existing primary model with no tools. It receives only the
bounded inspected text, its coverage and your purpose. It must return instructions,
real source-path evidence, prerequisites and limitations. Invalid output is rejected.
Large sources that cannot fit the selected context are rejected without silently
discarding source text. Choose fewer files/local text or increase context on desktop.
The builder can be cancelled; it cannot activate its own output.
Recognized bounded verification, stop-condition and coverage fields from a model
are folded into instruction text; executable or unknown fields are rejected.

Every import/generated result starts inactive. Review the source snapshot,
candidate instructions and scans; edit and save if needed. **Review and activate
this version** opens the existing permission review. **Use this workflow in the
current conversation** pins its exact approved version and artifact hash. Activating another version,
disablement or changes to an approved artifact invalidate a stale selection: select a reviewed
version again. Other active skills can also be discovered as guidance tools.

**Refresh workflows and suggestions** updates the open list. Saved versions can
be reviewed and rolled back through the same version-bound approval. A source-only
version has no instructions to activate. Disable removes the workflow's authority
to supply guidance; it does not erase versions or historical answers.

## Skill format and bounded source access

The supported subset of the [Agent Skills format](https://agentskills.io/specification)
is instruction-only:

```markdown
---
name: review-changes
description: Review scoped changes with existing approved checks
---

Read the relevant source, use approved check recipes and report actual evidence.
Stop and ask when required scope, evidence or permissions are missing.
```

Names use lowercase letters/numbers and hyphens, at most 64 characters. Descriptions
are at most 1,000 characters; candidate instructions are at most 12,000 characters.
Simple YAML metadata is supported; tags/aliases are rejected. Imported `allowed-tools`
metadata grants no access. Only tools already allowed by the host can act.

Local folders have depth/file/text budgets: six levels, 64 text files, 64 KiB per
source file and 512 KiB total. Links, shared hard-linked files and binary content
are rejected. Hidden/dependency folders are skipped. Up to sixteen small text
files under `references/` or `assets/` may become candidate references (8 KiB each;
Markdown, plain text, JSON, YAML or CSV). Read-reference requests must name an
exact file in the approved artifact. They cannot browse the host filesystem.

Repository-root imports pin a public GitHub commit and verify selected blobs.
Inspection selects at most twelve eligible files/128 KiB, including bounded skill
reference text; it is not a clone or a whole-repository audit. Other readable public
HTTPS pages supply article text, at most 120,000 characters from a bounded fetch.
Coverage is shown with the source. Private/login/challenge sources need an approved
local export or pasted text. Credential URLs, private network destinations and
unsafe redirects are rejected. No account credential is fetched for skill import.

Scripts can appear as local inspection **data**; no script is installed, imported
as a module or executed. Binary assets and arbitrary executable plugins are outside
this feature. A workflow requiring a dependency must state it as an owner-reviewed
prerequisite and use the existing approved setup/command flow.

## What the security scan does

Source and candidate scans are separate. The quick static scan checks representative
download-and-execute chains, encoded execution, credential access, privilege requests,
destructive operations, startup persistence, security weakening, instruction overrides,
hidden text, package installation and external uploads. Reports include file, line,
severity and reason. High/critical candidates are quarantined from preview, activation
and invocation; lower findings remain visible for review. Edit/rescan a rejected draft.

**No known pattern is not a safety verdict.** Obfuscation and unfamiliar attacks can
escape heuristics; legitimate documentation may be flagged. There is no online
malware reputation service or exhaustive semantic audit. The host's existing scope,
argument validation, tool approvals, network policy, execution receipts and recovery
remain the security boundary. This follows the separation of untrusted tool/source
text from host authority described in the [OWASP MCP security guidance](https://cheatsheetseries.owasp.org/cheatsheets/MCP_Security_Cheat_Sheet.html).
Recognized private-key/token material in inspected text stops model synthesis;
provide a redacted source. This check cannot recognize every form of secret.

An unsafe source can inform a newly written, clean instruction workflow; its source
warnings remain visible. That does not allow the original commands to run. Changing
any approved artifact requires review again.

## Recall selected earlier conversations

In **Workflows & recall**, select the earlier conversations this chat may search,
then save. Default scope is empty. Up to twenty other conversations can be selected.
The model cannot supply a new source scope in its search call.

Keyword search needs no embedding model. Optionally select an existing permitted
embedding profile and build vectors in batches while inference is idle. This reuses
the existing project-memory provider; it does not install another model. Inference
or memory pressure causes keyword fallback. Vectors and indexes are RAM-only and
rebuild after restart. Clearing the temporary index does not delete source chats;
change the selection to remove access. Deleted/changed sources invalidate keyword
and vector generations before results are returned.

Results contain exact excerpts, chat/message IDs, speaker, time when recorded,
offsets and a source hash. Assistant statements are labelled unverified assertions.
Only completed user/assistant text is indexed: tool output, unfinished replies and
unselected conversations are excluded. Existing Memory Spaces and project-memory
scope are unchanged. Previously quoted evidence can remain in a saved answer after
source deletion, as ordinary conversation history.

Each index is limited to 8 MiB text/10,000 chunks. Four indexes are cached, with
32 MiB of estimated vector storage per index. Vector batches stop after 64 chunks,
60 seconds or low available memory; text without vectors remains keyword searchable.

## Suggestions from verified coding work

Choose **Suggest a workflow from the verified coding task** to inspect a completed
task's bounded transcript and actual command-verification evidence. Failed, partial
or unsupported completion records cannot produce a learned-workflow source.

Optionally enable **Propose a workflow after verified coding tasks** for this chat.
The consent binds to the primary model's current endpoint/credential identity.
When work is idle, one durable preparation claim is saved before asking the model.
The result is an inactive proposal. Cancellation, crash or invalid model output
leaves a review record; uncertain preparation is never replayed automatically.
Suggestions and failures appear in the workflow list after refresh.

One successful task establishes that task's recorded checks, not universal
correctness. Review prerequisites, source scope, environment and limitations before
activation. No master prompt, `AGENTS.md`, execution policy or approved command
recipe is written as a side effect of learning. Held-out comparisons are required
before claiming that a learned workflow improves coding or research quality.

## Optional tool discovery

**Use on-demand discovery for optional tools** is experimental and off by default.
It replaces the full schemas of approved optional connectors/skills with search,
describe and call tools. Essential native tools remain directly visible. Invocation
requires the current schema hash, validates the exact target arguments and enters
the normal dispatcher, including its current permissions and durable effect receipts.
Disabled, changed or network-denied tools cannot use an old descriptor.

This reduces schema input for large catalogs but adds model round trips. It can
reduce task success or worsen latency on a model that handles discovery poorly.
Use direct schemas when that happens; the setting is per conversation. Qualification
results must distinguish correct tool selection from an exact final-answer format.

## Storage, export and rollback

Workflows reuse `capabilities/<id>/` and the existing versioned registry. Source
snapshots and candidates are JSON data. Chat selections/recall choices and proposal
records use normal durable profile state. Recall indexes/vectors are not backed up.

Export creates a ZIP with `SKILL.md`, approved small reference text and provenance;
it excludes scripts. Extract/review it locally before folder import. Browser export
uses the existing authenticated download flow. Full configured deployment carries
workflow artifacts, source evidence and references. Recall chat IDs are rebound;
workflow selection and background-learning consent require destination review again.
The lightweight GitHub setup snapshot continues to carry **skill instructions only**,
not references, scripts, conversations or a complete registry/version history. Use
workflow export or full deployment when those references are needed.

H0–H3 introduced runtime schema **8**. The later [automation increment](AUTOMATIONS.md)
uses schema **9** and adds checked schema-8 backups. Opening a schema-7 profile first writes
a checked `runtime.pre-inputs-v7-*` backup. Older executables reject schema 8. To
roll back, close Inferint and restore a complete pre-update profile/runtime backup;
never replace a live database or mix a pre-update runtime with newer profile state.
The installed 0.54.3 profile was not migrated by source tests, which use disposable
profiles. No production install, public tunnel, reboot or GitHub push is part of
this follow-up.

## Maintainer map

| Concern                                                    | Implementation                                                    |
| ---------------------------------------------------------- | ----------------------------------------------------------------- |
| Explicit client action inventory and preload generation    | `src/contracts/actions.cjs`, `scripts/sync-action-preload.cjs`    |
| Sealed input custody and atomic checkpoint acknowledgement | `src/runtime/inputs.cjs`, execution state/service                 |
| Author/route-aware admission and continuation              | `src/chat/input-controller.cjs`, main prompt router               |
| Source snapshots, scanner and versioned workflow service   | `src/skills/` and existing capabilities registry                  |
| Exact current tool schemas and normal dispatch             | `src/skills/tool-catalog.cjs`, host execution/chat brokers        |
| Scoped recall and existing embeddings                      | `src/memory/recall.cjs`, project-memory provider                  |
| Shared desktop/browser controls                            | `src/renderer/workflows.js`, `queued-input.js`                    |
| Unit/runtime and actual application journeys               | `test/harness-*.test.cjs`, `src/testing/harness-capabilities.cjs` |
| Real local-model comparison                                | `scripts/qualify-workflow-tools.cjs`                              |

Action descriptors declare concrete names, client surfaces, classifications and
contract versions. Payload validation remains in service handlers; these are not
complete generated JSON schemas for every legacy RPC or a public SDK. Regenerate
the preload set after an inventory edit and run the contract test. New names never
gain portal access from a prefix match.
