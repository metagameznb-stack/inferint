# Application logging

Inferint records diagnostic metadata in `<app data>/diagnostics/activity.sqlite`.
The workspace launcher uses `E:\agent\inferint\desktop-data\diagnostics`.
Open the Dashboard hardware card, then **Durable activity evidence and suggestions**
for storage health and **Logging coverage**. **Browse diagnostic events** reads
50 records at a time, with an optional exact event-kind filter. Choose **Load latest records** to inspect recent activity, then **Load next records** to follow subsequent events.

Coverage includes desktop requests, authenticated runtime RPC, chat/coding model
requests, embedding requests, engine allocation/output summaries, hardware samples,
committed audits, capabilities, repositories, tasks, sessions, checkpoints,
configuration and resource planning, memory, web, speech, vision and Co-work.
Components register the methods actually instrumented in the current installation;
optional workers appear after they are instantiated. Registration is retained across
process restarts. This inventory describes application boundaries, not instructions
inside third-party models, codecs, operating systems or GPU drivers.

`component.operation.started`, `.completed` and `.failed` identify the component,
method, operation ID, duration and classified failure. Root correlation IDs cross
the runtime process boundary; nested spans link through parent operation IDs.
Worker records include PID, startup/compute measurements when available, exit code,
and stdout/stderr byte counts. Runtime exits and renderer failures have explicit
events. Source locations retain only existing application files, without exception
messages or user-directory prefixes.

High-rate methods (audio/camera frames, asset chunks, polling and their nested
helpers) use `component.activity.summary`: counts, elapsed totals and available
numeric measurements, flushed every five seconds and on stop/unload/shutdown.
Failures are recorded immediately. A forced process termination can lose the
current summary window; it cannot manufacture successful completion records.
Renderer reports are limited to 20 per minute; excess reports are counted.

The new component records exclude prompts, transcripts, model answers, images,
PCM, device identities, URLs, paths, command arguments, environment variables,
credentials and raw worker output. They retain numeric measurements and fixed
routing/status enums. Existing diagnostic sanitization remains in effect.

The ledger is hash-linked, metadata-only and protected at 512 MiB with a free-disk
floor. It never silently deletes old evidence. Storage failure leaves an unhealthy
marker, disables evidence-dependent optimization staging, and does not change a
component's return value or exception. Review storage health when diagnosing gaps.
The tracing implementation uses Node APIs shared by Windows and Linux; this does
not certify availability of platform-specific native workers or PC adapters.

For an explicitly full ledger, offline maintenance is available through `scripts/archive-full-diagnostics.ps1` after exiting Inferint normally. It verifies integrity, preserves a hash-checked copy under `diagnostics/archives`, records the historical capacity gap, and compacts the active event table without resetting other diagnostic tables or sequence IDs. Archived evidence remains preserved; archived event IDs are unavailable to active-ledger validation until separately inspected. This is explicit maintenance, not automatic rotation or deletion. `archive-history.json` and the archive receipt retain provenance and the gap.
