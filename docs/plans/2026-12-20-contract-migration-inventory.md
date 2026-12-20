 # F02 — Contract and migration inventory

_Ticket UA-F02 · 2026-12-20 · companion to docs/adr/2026-12-20-runtime-store-sole-writer.md and test/runtime-migration.test.cjs._

_Inventory of persisted schemas, owners, IPC and host boundaries + additive migration policy. Spec ticket UA-F02._

## 1. Runtime store (sole writer: the runtime worker process)

`src/runtime/store.cjs` opens `<root>/runtime.sqlite` (node:sqlite, `allowExtension:false`, WAL, `synchronous=FULL`, `busy_timeout=2000`, `foreign_keys=ON`). **PRAGMA user_version = 9** is the current schema version.

### Migration policy (existing, verified in code)
- `version > 9` → close + throw "Runtime schema is newer than this application; no migration attempted" (unknown future schema fails safely — spec acceptance met by existing guard).
- `version 1..8` → `VACUUM INTO` a timestamped backup (`runtime.pre-<stage>-v<N>-<uuid>.sqlite`), `PRAGMA quick_check` the backup, abort with "existing data preserved" on any failure. Backup-then-migrate, never in-place destructive.
- All table creation + subsystem construction (QueueJournal, Inputs, ExecutionRepository, AutomationRecords, MemoryService) + `user_version=9` run inside one `transaction()` — crash mid-migration leaves the prior version intact (atomic).
- Post-migration recovery (same transaction): environment-policy hash change → queued jobs → `waiting_user/environment_changed`; **running jobs → `outcome_unknown` (write effects) / `waiting_user` (read effects) with reason `runtime_interrupted`** — a missing receipt never authorizes replay; `queue.recover(safe)`; `executions.recover()`; `automations.recover()`.
- Encryption boundary: `QueueJournal.seal/open` (runtime/queue.cjs:105/116) AES-GCM with **per-record AAD** (`"automation-job:"+id`, `"source:"+id`, `"automation-fire:"+id`, …). Wrong key or wrong AAD → open throws; boundaries preserved by construction.

### Tables (owner in parens; all sealed bodies use the runtime key)
| Table | Defined in | Purpose |
|---|---|---|
| meta | store.cjs | installation UUID, managed_hash |
| preferences | store.cjs | per-feature enable/provider/revision |
| provider_bindings | store.cjs | provider→feature |
| jobs | store.cjs | capability job custody: source_key UNIQUE, effect, state, receipt |
| events | store.cjs | job event log |
| assets | runtime/assets.cjs | protected asset store (manifest+chunks, owner/audience scoped) |
| execution_sessions | runtime/execution-state.cjs | runtime-owned chat/task views (ExecutionRepository) |
| execution_archives | runtime/execution-state.cjs | archived execution bodies |
| execution_inputs | runtime/inputs.cjs | admission inputs (epoch, kind, state, digest) |
| queue_inbox / queue_outbox | runtime/queue.cjs | message custody |
| automation_jobs | automations/runtime.cjs | job definitions (sealed body, revision, next_due) |
| automation_fires | automations/runtime.cjs | fires; **UNIQUE(job_id,slot)** dedupe; lease; state claimed/running |
| automation_outputs | automations/runtime.cjs | output custody (fire_id UNIQUE, read_at) |
| memory_spaces / memory_sources / memory_chunks / memory_selections | memory/service.cjs | memory store (revision, supersededBy) |
| memory_embedding_profiles / memory_generations / memory_vectors / memory_embedding_units | memory/semantic.cjs | embedding generations (FK cascade) |
| web_settings / web_jobs / web_sources | web/repository.cjs | web research custody |
| events / cursors / suggestions | observability/journal.cjs | hash-chained journal (`previous_hash`→`hash`), cursors, suggestions |

### Additive-migration rules for UA work (ADR content)
1. New records go in the existing runtime store transaction; bump `user_version` only with a backup-verified step; never ALTER destructively without an approved rollback window (expand/migrate/contract; defer contract stage).
2. **Sole writer per record class**: runtime.sqlite → runtime worker only (UI/portal never write the DB; they go through IPC → main → broker). Observability journal → its own SQLite under the data root, written by the instrumenting process. Desktop store (`core.Store`, store.state) → main process only.
3. Migration must not activate schedules or imported permissions: automation rows keep `state`/`next_due` semantics; recovered runs enter review, never auto-run (existing `recover()` behavior is the template).
4. Fixtures for old profiles: existing test harness creates stores at explicit versions (test/runtime-* suites); UA-F02 adds old-fixture open, repeated-migration, mid-transaction crash, wrong-key, newer-schema (user_version=10 → safe throw) and two-competing-owner tests.

## 2. IPC / host boundaries

- **main.cjs**: 182 `handle(...)` registrations (ipcMain.handle wrapper at main.cjs:604/687).
- **preload.cjs**: 412 allowlisted channel names (contextBridge; no generic IPC exposure).
- **contracts/actions.cjs**: 391 rows `[name, client surfaces, delivery classification, workflow group]`; `test/action-contracts.test.cjs` deep-equal-guards preload ↔ contracts (adding an IPC action without a contract row fails the suite).
- Delivery classification: read / effect / stream — drives UI treatment and review requirements.
- **Portal** (remote/portal.cjs): loopback-only listener, restricted-text outer policy pre-auth, explicit grants per surface; desktop-only actions refused remotely (localOnly checks in main.cjs).
- **Native worker protocol**: .NET 10 supervisor/helper (`src/native/`, build via scripts/build-speech.cjs, build-native.cjs); codec parity test pins legacy JSON bytes/property order/UTF-8/CRLF (test/native-worker-protocol.test.cjs). Helper `probe` must report `elevated:false` (gate prerequisite).
- **Protected inputs**: execution admission assets validated at read (owner `execution-input`, audience `local-owner`, mime json, size/index caps, sha256) — execution-service.cjs:readInput.

## 3. Owner channel / profile ownership

- Owner channel token 0600, per-session (existing hardening). Desktop app profile dirs: default owner dirs (`~/.local/share/inferint`) vs alpha profile (`-core-preview`/alpha storage) vs INFERINT_DATA_DIR override (tests). Two competing owners of one profile: single-instance lock (duplicate launch exits — P2 staged check proves it); runtime store is single-writer by process ownership, so "two competing owners" test = second process attempting the runtime root must fail, not corrupt.

## 4. Test plan (UA-F02)

- old fixture (user_version ≤8) opens, migrates to 9, data intact (extend runtime store tests)
- repeated migration idempotent (open twice at 9 → no-op)
- crash mid-transaction: kill during store open on a v8 fixture → next open recovers or preserves (VACUUM backup exists)
- wrong key: sealed body with corrupted key/AAD → open throws, no plaintext leak
- newer schema: user_version=10 fixture → safe throw, DB closed, file intact
- two competing owners: second RuntimeStore on same root while first alive → fails safely
- migration activates nothing: post-migration automation jobs not claimed, runs in review