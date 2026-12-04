# High-priority workflow follow-up

Source qualification on Windows, 2026-12-03. Installed production remains 0.54.3.
No installed profile, model server, startup policy, public tunnel or GitHub remote
was changed. This report covers audit items A, B and C in
[the workflow review](../WORKFLOW_REVIEW_2026-12-03.md).

## Functional acceptance

Final full source regression: **1,441 passed, 0 failed, 0 skipped**, in about
238 seconds. The earlier run exposed one assertion tied to reading only
`state.json`; it now verifies the real checkpoint-aware restart loader, including
the completed task, runtime proof and workspace. No durability assertion was
removed.

- Actual desktop and authenticated browser renderers passed a 1,000-message
  fixture: 80 initial message nodes, earlier-history loading, retained unchanged
  nodes while updating, history replacement/resync and bounded reconnection.
- The same app journey passed actual file upload/download, reviewed native
  coding/check execution, shared model selection, tooltip controls, a 390-pixel
  viewport and a second process launch without replaying model/check work.
- The authenticated portal passed blocked-page text sharing and continuation of
  the original job/turn. Challenge text was rejected. A repeated resume was
  rejected. The 390-by-844 dialog kept sharing controls reachable; its screenshot
  was inspected. This is desktop Chromium at phone dimensions, not a physical
  iPhone/Android test.
- Existing desktop manual sharing and automatic helper watch/resume journeys
  passed with the actual host/preload/renderer and utility process.
- Runtime-restart checks verify durable ownership/proofs and unresolved work;
  checkpoint tests cover corrupt updates, version errors, failed writes, newer
  full-checkpoint precedence, Unicode logs and display-budget markers.
- Deployment upgrade/rollback testing now includes a newer conversation update
  and unsent draft. Offline diagnostic readers use the same update-aware loader.

App tests simulate model, protected-page and Tailscale responses. No live
Cloudflare/Reddit session or public Funnel was used. The native file, runtime,
checkpoint, command, verification and browser HTTP paths are real.

## Reproducible work and byte counts

`node scripts/benchmark-chat-profile.cjs` creates disposable profiles with one
chat and 1,024 ASCII characters per message. Values below are serialized byte
counts, not latency, working-memory or hardware benchmarks.

| Saved messages | Full checkpoint bytes | Initial portal bytes | Initial portal messages | One-message update bytes | Draft write bytes |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 11,963 | 12,253 | 10 | 1,577 | 303 |
| 1,000 | 1,153,838 | 95,426 | 80 | 2,101 | 303 |
| 10,000 | 11,544,338 | 95,590 | 80 | 2,188 | 303 |

Each update contains exactly one changed message. Draft writing leaves the full
checkpoint file unchanged. A renderer test also bounds message-index reads while
updating a 10,000-message fixture, and verifies the active writing node is reused.
Host snapshot/metadata work and infrequent full saves still exist.

## Commands and local evidence

- Full regression: `node --test test/*.test.cjs`.
- Desktop/portal/restart: `node scripts/check-remote-full.cjs`.
- Portal web assistance: `node scripts/check-web-assistance.cjs`.
- Existing helper: the same command with `--manual` and `--automatic`.
- Byte counts: `node scripts/benchmark-chat-profile.cjs`.

Local receipts/screenshots remain under `.cache/remote-full-708a3a9d-a7e0-48df-9bbb-4ab0544f30b2`,
`.cache/web-portal-9b29563f-c4aa-49b9-b550-8b87d0ef0c9b`,
`.cache/web-manual-f8b95c5e-2d44-4fab-aabe-ca393a298553` and
`.cache/web-auto-1f206546-ceb8-436a-b3d3-ed93467edada`.
The full source log is `.cache/high-priority-regression-final.log`.
Raw profiles, screenshots and audit databases are not source assets.

## Remaining release boundaries

The source is not a newly built installer. Package qualification, physical
mobile media/site access, independent-PC deployment and public-network acceptance
remain separate. Remote assistance deliberately requires explicit text sharing;
it does not automatically read another browser tab or transfer cookies.

See [usage, storage format and rollback guidance](../CHAT_PERFORMANCE_AND_REMOTE_ASSISTANCE.md).
