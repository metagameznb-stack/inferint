# Qwen memory source qualification

This is source-preview evidence using fresh synthetic notes. It does not promote the installed app or alter the owner's memory corpus.

| Check | Evidence | Scope |
|---|---|---|
| Native Qwen | [result](native/result.json) | Actual pinned GGUF and actual GPU/CPU servers; existing guarded provider; 1,024 dimensions, last pooling, query/source embeddings and owned-process stop |
| Qwen desktop | [result](app-final/result.json), [setup](app-final/qwen-setup.png), [Memory overview](app-final/memory-overview.png) | Actual main/preload/renderer/utility process, real GPU embeddings, explicit build/activation, paraphrase/citation, profile reuse, stop/revocation and quit cleanup |
| Manual server desktop | [result](manual-app/result.json) | Existing workflow; real application processes with controlled embedding/chat responses and simulated process ownership; durable hybrid tool reply and citation opening |
| Public retrieval comparison | [report](../benchmarks/embedding-footprint/challengers/RESULTS.md) | Five reduced public corpora, 200 queries; distinct from project-specific grounding acceptance |
| Staged bundle | [layout and hashes](bundle-layout.json) | Exact model/CPU/notices contents, 667,442,722 bytes; no GPU runtime, development settings or credentials; installer not built |

`test/qwen-memory.test.cjs` verifies encrypted credentials, runtime/model/DLL substitution rejection, port-owner protection before credentials are sent, explicit compute mode, no silent fallback, restart reuse, chat priority, revocation/start cancellation, configuration validation and concurrent setup loading. `test/memory-semantic.test.cjs` also verifies that pausing background work affects only its profile while queries remain available. The retained existing suite covers source selection, vector integrity and authority/recovery behavior.

The [summary](result.json) records the verification limits. An initial full run passed all 457 tests. After adding the configuration-race regression, the final full run passed 457 of 458: the existing chat cancellation test received `Error: terminated` instead of its expected cancellation error after a stream timeout. All [13 chat tests passed in isolation](runtime-chat-rerun.log); all [11 Qwen manager tests passed](manager-final.log). The intermittent failure's cause is not established, and chat execution code was not changed. The final full run is retained as a failure rather than relabeled green. Native CPU/GPU and both desktop checks passed separately.

Reproduce native checking with `node scripts/qualify-qwen-memory.cjs <fresh-output-directory>` after staging assets. Run the desktop scripts through Electron with a fresh `INFERINT_QWEN_APP_DIR` or `INFERINT_SEMANTIC_APP_DIR`. Desktop test failures write `error.txt`; check that file as well as exit status. The Qwen desktop result records child PIDs, which are checked externally after quit before setting `quitShutdownCheckedExternally`.

The native script uses an ephemeral test encryption key; desktop evidence uses Electron safeStorage. Test data and protected profile settings in these qualification folders are synthetic. No hosted embedding requests are used. Qwen desktop checking uses controlled local environment-discovery responses to enter the normal visible Memory panel and does not invoke a chat model; Qwen embedding responses and process ownership are real. The separate controlled chat fixture does not prove generated-answer quality.

Still open: the project-specific held-out topic/grounding suite, large corpus/latency acceptance, concurrent real chat GPU measurements, low-VRAM behavior, crash-orphan containment, Linux acceptance and a packaged release.
