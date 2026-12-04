# Project memory (M4)

Status: unshipped 0.54.0 source. Installed production remains 0.50.0. M4 adds
project-scoped retrieval to the existing coding workflow. The subsequent
[M5 increment](PROJECT_CHECKS.md) adds baseline/check orchestration and retained
blocker decisions. [M6's comparison](qualification-0.54.0/PROJECT_CODING_M6.md) is
now recorded; its coding matrix uses keyword fallback, while this guide's real
vector-provider checks remain separate evidence.

## What is remembered

Project memory searches the current approved worktree and the project's durable
specification, milestones, related-change decisions and current task/blocker/check
records. Architecture notes and lessons in approved Markdown/text files are
searchable alongside code. Only the current spec is indexed; prior spec revisions
remain available in the existing project history. Accepted, draft, proposed,
user-recorded and model-recorded evidence are labelled separately.

The authoritative records remain in the project/task services. A vector is a
search aid: it cannot accept a spec, complete a task, approve commands, reconcile
uncertain effects or authorize an edit. Existing source hashes and execution
checks still apply. Retrieved text is untrusted reference data, even if it
contains apparent instructions. The model must read current source before editing.

## Set it up

1. Open a project through **Plan a coding project** in its conversation. Accept
   the specification and create its task using the existing planning controls.
2. Configure the coding workspace with **project mapping** enabled. Review the
   host folder/worktree and any commands as usual. The memory feature never
   creates or expands a coding execution grant.
3. Open **Project memory and retrieved evidence** in the project panel.
4. If needed, select **Enable local memory permission**. This uses the existing
   local-memory capability; it does not create or select a notebook.
5. Choose **Fresh keyword search only**, an already verified local embedding
   profile, or explicitly **Start existing Qwen on CPU** / **GPU**. The built-in
   Qwen path uses the existing verified Qwen3 Embedding 0.6B Q8 and its pinned
   runtime. GPU requires the already configured verified runtime. Missing assets
   are reported; this integration does not download another model.
6. Optionally list extra excluded relative files/folders, one per line. These are
   path prefixes, not glob expressions; for example `private` excludes that
   folder and its descendants. Default credential/dependency/generated-path
   exclusions are inherited from project mapping.
7. Select **Review project memory scope**. Confirm the host worktree, exclusions,
   selected profile and scope in the approval dialog. The portal presents that
   same approval in its authenticated browser. A changed project/profile/worktree
   during review invalidates the confirmation.
8. Select **Refresh / resume indexing**. Use **Search project memory** to inspect
   results and their source hashes, project/scope IDs and source ranges. **Read current source**
   rechecks the file hash before showing a current excerpt.

Approval covers incremental indexing inside this project/worktree scope. Another
project or worktree needs its own grant. A changed scope cannot borrow a grant or
cached evidence just because files have similar names. The binding includes
project ID, host root and the approved repository/worktree identity; individual
source hashes keep branch/file revisions from being treated as current merely
because their path matches. Direct folders have no extra inferred Git branch
identity beyond the existing approved workspace checks and current file hashes.

Changing the embedding profile changes the project-vector generation. Notebook
profiles, query prefixes, retrieval selections, generations and limits are not
retuned. The project recipe is independently identified as
`inferint.project-memory/1:current-text-1600`.

## How coding uses it

When enabled, protected coding receives a bounded fresh keyword retrieval of the
current task objective with the project map. It also receives
`search_project_memory` and `get_project_memory_status` tools. Explicit configured
search fuses current keyword and vector ranks when the pinned provider is
available. Neither tool can enable memory, change its scope or select notebooks.

The initial context uses keyword retrieval so starting/resuming a coding turn
never requires loading another model. Full-mode portal coding follows the same
host action path and project-memory controls; restricted text portals retain
their original scope. Ordinary notebook search is unchanged.

The UI and tools report when vectors are pending/unavailable and fresh keyword
search is used instead. Partial vectors can supplement keywords; the pending
count stays visible. Similarity indicates a possible match, not truth or a passed
test. Search returns at most six bounded excerpts, and the automatic coding
context includes at most three. Longer files/records may have omitted passages.

## Freshness, pause and restart

Project mapping rechecks current approved source on retrieval and indexing.
Agent edits, external-change hints and project/task record changes mark derived
results stale. File hashes remain the source of truth even when a watcher misses
an edit. Renamed/deleted paths disappear from current retrieval. Retrieval checks
again after waiting for embeddings and rejects results if the source/record
revision changed in the meantime.

The queue embeds missing/dirty chunks instead of rebuilding the entire project.
Completed vector units are saved as they finish. **Pause indexing** cancels the
in-flight unit and retains completed units; **Refresh / resume indexing** resumes
missing work. Reopening a project rechecks sources and can reuse compatible
cached units. A ready vector cache does not imply that its provider process is running.
**Stop embedding runtime** stops the built-in provider; keyword retrieval remains
available. A stopped embedding provider is not restarted automatically, and a
paused index remains paused until resumed. Repeating a pure interrupted embedding
calculation never replays coding commands or side effects.

Background work defers while host inference, avatar generation or runner changes
are active, speech/vision take priority, or free RAM is below
512 MiB. It shares the existing serialized embedding lease with notebooks, with
interactive retrieval ahead of background project indexing. Work yields after a
bounded slice and checks resources between units. A unit already in flight has
its provider timeout/cancellation boundary. No background model-start or
model-release call is made. Starting Qwen is a separate explicit action and
retains the existing provider/resource checks; switching compute modes requires
stopping the current runtime first.

## Limits and storage

| Limit | Project-memory boundary |
| --- | --- |
| Current code files | 128 per collection, drawn from the existing bounded project map |
| Text represented per collection | 2 MiB total; at most 64 KiB per file/record |
| Units | 768 chunks, up to 1,600 characters each; token-aware subdivision uses the existing provider |
| Resident collections | Four; one background indexer at a time |
| Vector cache | 16 MiB per scope, 64 MiB total |
| Worktree grants | Eight per project |
| Search | Query up to 500 characters; up to six 1,200-character excerpts |

Coverage/omissions are visible. This is a bounded project cache, not a claim to
index every repository. Very large task/spec records can be omitted as a whole;
their authoritative originals remain in the project/task views. Existing project
mapping limits and protected-file checks apply before these limits. Known secret
paths are excluded, but that does not guarantee every allowed code file is free
of hardcoded secrets; review your scope and additional exclusions.

Authoritative scope grants live in the project record's `memoryBindings`.
Rebuildable vectors live under `<data folder>/project-memory/<scope hash>.json`,
protected with the host's existing safe-storage encryption. Cached vectors keep
profile/span identity and text hashes; source text is read from the current
worktree/records instead of persisted into a second searchable notebook. Notebook
storage is untouched. Corrupt/incompatible derived units are discarded for
rebuilding; unavailable protected storage is reported.

**Clear derived vectors** pauses indexing and clears that scope's vector units.
It preserves the accepted specification, decisions, tasks, receipts and grant.
**Disable project memory** revokes retrieval for that worktree but retains the
cache. Enable local memory and the relevant scope to clear/reuse it later.
Global cache exhaustion is reported instead of deleting authoritative records or
removing notebook budgets. Moving this cache to another PC does not grant access
there; reapprove the destination workspace/provider and rebuild as needed.

Retrieved excerpts can be sent to the inference server selected for the coding
conversation. Local embedding does not mean a separately configured remote chat
server receives no project text. Earlier excerpts already in conversations,
exports or backups are not erased by clearing a derived vector cache.

## Implementation and evidence

- `src/projects/memory/documents.cjs`: versioned bounded current-source/record
  recipe, worktree identity and vector/span validation.
- `src/projects/memory/service.cjs`: reviewed bindings, encrypted derived cache,
  incremental queue, currentness/resource checks and keyword/vector fusion.
- `src/projects/memory/provider.cjs`: protected-runtime operation over the existing
  verified provider and shared embedding lease; no notebook import/generation.
- `src/projects/memory/runtime-provider.cjs`, `desktop.cjs`: capability-checked
  local transport, explicit provider start and user approvals.
- `src/renderer/project-memory-panel.js`: scope controls and text-only provenance.
- `src/projects/code/*`, `src/tasks/executor.cjs`: existing map/edit invalidation
  and protected coding integration.

See [M4 source acceptance](qualification-0.54.0/PROJECT_MEMORY_M4.md) for tests,
actual local retrieval, restart evidence and remaining alpha gates. A small
keyword/hybrid fixture comparison checks this recipe; it does not establish a
statistical coding-quality improvement. The [M6 coding benchmark](PROJECT_CODING_BENCHMARK.md)
records a separate comparison and does not establish a general quality gain.

The [Qwen model card](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B) documents
code/text retrieval, last-token pooling and normalized vectors. The
[llama.cpp server documentation](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)
documents embeddings and pooling options. M4 keeps Inferint's existing verified
profile identity, prefixes, dimensions and 2,048-token provider budget rather
than changing notebook settings to the model's theoretical maximum context.
