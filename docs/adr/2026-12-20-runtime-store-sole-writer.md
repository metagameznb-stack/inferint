# ADR: Runtime-store sole writer and migration policy

_Date: 2026-12-20 · Status: accepted · Ticket: UA-F02_

## Decision

1. **Sole writer per record class.** The protected runtime store (`runtime.sqlite`, opened only by the runtime worker process) is the sole writer for: execution sessions/archives/inputs, queue inbox/outbox, capability jobs/events, automation jobs/fires/outputs, memory spaces/sources/chunks/selections and embedding generations, web jobs/sources, and protected assets. The desktop main process is the sole writer for `store.state` (chats, connections, preferences mirror) via `core.Store`. The observability journal has its own SQLite database written by the instrumenting process. No new record class may be added outside these owners without an amendment to this ADR.
2. **UI never writes the database.** Renderer and portal are clients: every mutation flows through IPC action contracts (`src/contracts/actions.cjs`, deep-equal-guarded against the preload allowlist) into the owning process. There is no parallel scheduler, agent runtime, memory database or permission authority (spec §3 invariant).
3. **Additive migrations only, backup-verified.** Schema changes bump `PRAGMA user_version` inside the existing store transaction; any profile older than current receives an integrity-checked `VACUUM INTO` backup (`runtime.pre-<stage>-v<N>-<uuid>.sqlite`, `PRAGMA quick_check` verified) before migration proceeds. A backup that cannot be written aborts the open with data preserved. A schema newer than the application is refused outright ("no migration attempted") — unknown future versions fail safely and never trigger a downgrade path.
4. **Expand/migrate/contract.** New columns/tables are added additively; destructive cleanup (dropping old columns/tables) is deferred until a rollback-compatibility window is explicitly approved by the owner. Original record IDs and encryption boundaries (per-record AES-GCM AAD, e.g. `automation-job:<id>`, `source:<id>`) are retained across migrations.
5. **Migration activates nothing.** Recovered profiles keep automation jobs in their stored state with zero fires/outputs created by the migration itself; interrupted runs enter review (`outcome_unknown`/`interrupted`) rather than replaying. Imported permissions and schedules stay inert until explicitly reviewed and enabled through the existing admission paths.
6. **Concurrency is documented, not locked at the store level.** SQLite WAL allows multiple connections to one root; exclusive ownership is enforced at the app level (single-instance lock + one runtime worker per profile). `test/runtime-migration.test.cjs` pins consistency under concurrent openers so a future store-level lock, if ever added, has a visible baseline.

## Consequences

- All UA ticket work that persists new records (T01 task identity, T03 receipts, L01 correlation, A01 agent-task jobs, G01 manifests) must extend these stores within one transaction and bump the schema version with a backup; no side-channel databases.
- Tests for old fixtures, repeated migration, failed backup, newer schema and competing openers live in `test/runtime-migration.test.cjs`; wrong-key and tampered-ciphertext fail-closed behavior is pinned in `test/runtime-queue.test.cjs`.
- Destructive migrations remain blocked pending owner approval (spec §2 stop condition).