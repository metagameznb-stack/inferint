# Project map and related-change review

Status: M3, unshipped 0.54.0 source. Installed 0.50.0 is unchanged.
This adds a local source guide and related-location search to the
[project coding workflow](PROJECT_PLANNING.md). It does not need an embedding
model, GPU, CUDA or a cloud service. [Acceptance evidence](qualification-0.54.0/PROJECT_CODE_M3.md)
records the tested scope.

## 1. Enable it for the right project

Accept the project's definition of done, create its coding task and review the
existing coding setup. Leave **Build a local project map and search related code after edits** enabled
to approve mapping within that workspace. The option is part of the approved
policy. Changing it requires reviewing the setup again. Older approved tasks
keep their previous policy; this does not silently add mapping to them.

Mapping grants no extra folders, command permissions or network access. Each
request checks the current task, accepted specification, workspace approval,
repository identity and verifier bindings. A cache from a different project,
task, approval or worktree does not supply authority for the current request.

## 2. Explore the current source

Open **Project map and related changes** inside the project panel. Choose
**Build or refresh project map**. The compact guide identifies entry candidates,
tests, schemas, configuration, documentation and source folders. Expand a file
to see its declarations and conventional local imports. The coding model gets
a compact version through its existing approved coding route.

JavaScript, JSX, TypeScript and TSX use a syntax parser. Python uses a syntax
tree without running Python. Other supported source/text files provide literal
text coverage. Invalid syntax falls back to explicitly labelled text coverage.
The map never imports or executes the project's code.

Use **Find related references** for a function, class, setting name or repeated
text. Results include declarations, conventional local import matches and
possible calls/name/text matches with file and line provenance. Select
**Read current source** for an excerpt checked against that file's current hash.

An import path match is evidence about source structure. A possible call is a
candidate to inspect. Neither proves full language-level binding or behavior.
This is not a compiler, type checker or language server. Shadowing, dynamic
imports, reflection, generated code, configured path aliases and framework
conventions can require the existing approved file search and human/model review.

## 3. Review what an edit might affect

Successful coding writes and commands trigger bounded related-location searches.
External filesystem events also invalidate the map and schedule refresh. Watch
events are hints: reads reconcile current inventory and source hashes, including
when a watcher is unavailable. Only changed sources need parsing again.

Choose **Review recent related changes**. Reports include importing consumers,
dependencies, possible callers and related tests, configuration or documentation.
Renames/deletions remove obsolete current declarations and can expose broken
imports. Historical reports remain labelled with their original source generation.
The first map establishes a baseline; it cannot reconstruct earlier edits.

For each applicable report record one decision, with a short evidence note:

- **Addressed within scope:** the necessary follow-up was handled within approval.
- **No change needed:** inspection established why the candidate needs no edit.
- **Needs scope review:** a change may require a user decision or broader scope.

The coding agent uses the same report/decision interface. It must review available
related candidates before proposing completion; a scope-review decision pauses
through the existing blocker flow. A decision never grants scope, verifies a
requirement or replaces a test. Unavailable/deferred mapping is reported and
leaves the existing scoped tools available. It does not claim full coverage.

If the displayed source changes, the panel warns that results need refreshing
and disables stale decision controls. An old excerpt hash is rejected. Refresh
before using those results. The milestone coordinator still conservatively
invalidates earlier verification after external changes; mapping does not turn
old checks back into current passing evidence.

## 4. Stop, reopen and understand storage

**Cancel mapping** interrupts indexing without changing the specification or task.
Restart does not resume coding automatically. Reopening reconciles the current
files and reuses only matching cached analysis. Saved follow-up decisions remain
in the authoritative project record, separate from rebuildable source metadata.

Derived metadata lives in `<data folder>/project-code`; project records remain
in `<data folder>/projects`. Deleting the derived cache causes a rebuild and
does not delete the spec or its decisions. Cache scope includes parser recipe,
project/task, root, repository binding and approval revision.

Metadata includes source names and snippets and should be treated as private
project data. Mapping itself is local and performs no inference. During coding,
selected map/excerpt data follows the model connection already approved for that
task; a remote connection can therefore receive it. Existing excluded folders,
common credential filenames, binary/invalid UTF-8 files, links and out-of-scope
paths are not indexed. Filename exclusions are not a general secret scanner.
The new project library and its review records are not yet qualified for backup,
session export or configured-deployment export.

## 5. Limits and partial coverage

Coverage counts and omitted/truncated results are visible. Narrow the search or
use approved file tools when the compact view cannot show what you need.

| Budget | Current limit |
| --- | --- |
| Source inventory | Existing coding inventory limit, then up to 512 eligible files |
| Source read | 512 KiB per file; 16 MiB total per reconciliation |
| Per-file detail | 128 declarations, 128 imports, 256 occurrences; bounded parser traversal |
| Parser worker | One serialized worker, 128 MiB old-space heap, 15-second batch timeout |
| Resource deferral | Below 256 MiB available local RAM; no model unloading |
| Live map scopes | 4 |
| Derived cache | Up to 8 MiB per cache; 16 scope files / 64 MiB retained |
| Detail admission | About 5.5 MiB; overflow retains hash-only rows with limited coverage |
| Excerpt | 40 lines / 12,000 characters |
| Reference response | Up to 20 declarations and 40 matches |
| Related changes | Up to 6 new reports per reconciliation, latest 12 retained |
| Durable decisions | Latest 100 per project; notes up to 2,000 characters |

Large projects can exceed these limits. A complete file count does not imply
complete occurrence coverage. The real repository check indexed every eligible
file while explicitly reporting occurrence truncation in many files. Interrupted
or failed parsing does not publish stale results as current. Persistent parser or
resource failures remain visible; they do not trigger code execution or expand
these budgets automatically.

## 6. Developer reading path and repeatable checks

| File | Purpose |
| --- | --- |
| `src/projects/code/analyze.cjs` | JS/TS and Python syntax extraction, lexical fallback and limits |
| `src/projects/code/parser.cjs`, `worker.cjs` | Isolated, cancellable parser lifecycle |
| `src/projects/code/service.cjs` | Scoped cache, freshness, references, impacts and decisions |
| `src/projects/code/tools.cjs` | Bounded coding-tool definitions and compact guide |
| `src/native/WorkerFiles.cs` | Existing protected read path extended for bounded source batches |
| `src/main.cjs` | Current approval checks and desktop/runtime integration |
| `src/tasks/executor.cjs` | Map context, post-write search and completion review gate |
| `src/renderer/project-code-panel.js` | Text-only map, source excerpts and decisions |

Syntax parsing uses pinned [Babel parser](https://babeljs.io/docs/babel-parser/)
and [Lezer Python](https://lezer.codemirror.net/docs/guide/) dependencies. Their
trees supply source structure; the shared service supplies conventional path
resolution and explicitly uncertain related-reference matching. Recipe
`project-code/4-babel7.29.15-lezer1.1.20` invalidates incompatible derived data.

Run `node scripts/check-project-code.cjs` for a read-only native scan of this
repository, cold/warm/reopen reuse and source-hash checks. Run
`node scripts/check-project-planning.cjs --code-map` for the real source-app
controls, external edits and restart journey. Both use isolated `.cache` folders
and zero model inference. The separate runtime integration test uses scripted
model requests with real protected edits and native verification. It establishes
workflow behavior, not real-model coding quality. Project embeddings, full
evidence orchestration and comparative model benchmarks remain M4–M6.
