# UA-T03 seam notes — effect-class reconciliation & journal archive

Date: 2026-12-20 · Depends on: UA-T02 (verified-source, `e4ffa19`)

## Existing seams (verified in source)

- `src/execution/run-journal.cjs`: per-run JSON records (`harbor.run/1`) with
  chatId/taskId/policy/owner/runtime, 1000-event window, pending/settled
  operation tracking, `recover()` restart reconciliation, 8 MiB record cap.
- `src/observability/journal.cjs`: hash-linked durable event ledger with
  `clean()` redaction (secret keys → `[REDACTED]`, content keys omitted,
  token-shaped strings filtered), capacity cap + free-space floor, cursor reads,
  evidence integrity verification. Redaction/capacity/integrity are already
  test-pinned in `test/observability.test.cjs`.
- Correlation transport: `within()`/AsyncLocalStorage + client trace frames
  (`correlationId`/`parentId`) already cross runtime RPC boundaries.

## Stage 3a+3b (this commit)

- Truncation archives evicted events to a per-run JSONL archive
  (`<run>.events.jsonl`, batches `harbor.run-archive/1` with sha256 digest)
  BEFORE the window drops them — no silent event loss.
- Archive reads verify batch schema + digest; corrupt batches are isolated
  (counted, not fatal); live records unaffected.
- Bounded retention: oldest batches pruned past the byte/batch caps, EXCEPT
  never while an operation is unresolved (`record.pending`) — evidence of
  uncertain effects is never deleted. Pruning resumes after settlement.
- Run journal events now carry the active diagnostic `correlationId` when
  written inside a span, linking run records to observability traces.
- `test/run-journal-archive.test.cjs` 7/7: archive-before-truncation, hard
  restart survival, corrupt-batch isolation, never-lose-under-pending, bounded
  retention, archive/recovery file separation, correlation capture, failed-run
  cross-restart traceability (taskId/chatId/operationId + archive integrity).
- Full gate 1847/1829/0/18 exit 0.

## Remaining T03 surface (documented, staged)

- Propagate taskId/runId/stepId/operationId/requestId/artifactId explicitly
  through broker/worker/adapter event payloads (correlation transport exists;
  explicit field propagation is the remaining work — overlaps UA-L01).
- Disk-full injection test for archive append failure (append happens before
  the atomic record write, so failure leaves the record untouched — pin it).