# Availability and password-protected browser chat: source acceptance

Historical restricted-text portal evidence. The later [full chat client](REMOTE_FULL_CHAT.md)
adds the shared renderer, primary model, browser approvals, media and file transfer.
Existing grants retain the restricted scope described here.

Date: 2026-12-01. Branch: `codex/alpha-0.54.0`. Parent:
`4fdbb70b6b26425a4fb390a83980a30d3544d9e1`.
Scope: unshipped 0.54.0 source, requested before M4. Installed production remains
0.50.0. No installer, public tunnel, Tailscale account, startup task or GitHub push
was created by this implementation/qualification work.

## Request coverage

| Request | Implemented behavior and limits |
| --- | --- |
| Early recovery setup | First-run discovery recommends the existing reviewed watchdog/sign-in setup before a model connection is required. The header provides a permanent entry point. Existing native approval and separately reviewed related-server/resource gates remain. |
| Scheduled maintenance, repair and improvement | Durable opt-in health-check and proof-based saved-reply acknowledgement schedules, plus the existing optimization-review scheduler in the same panel. Idle deferral, revision checks, cooperative cancellation, catch-up and retained outcomes. No arbitrary commands, unknown-action replay, code rewriting or automatic server application. |
| Browser chat without remote installation | Dedicated password-protected Tailscale Funnel client, selected models, shared portal-created conversations, live response updates, stop, reconnect/restart history and durable request IDs. Remote browsers need only URL/password. Text chat only; desktop tools/admin remain local. |

**The existing watchdog is a Windows user-session supervisor, not a system service
running before sign-in.** This change makes that opt-in setup discoverable early;
it does not add or qualify a pre-sign-in daemon, Linux service or wake-from-sleep
behavior. Related inference-server startup retains its existing permission and
feasibility checks. Unknown interrupted actions still require recovery review.

## Verification results

| Check | Result |
| --- | --- |
| Full regression | **1,218 passed**, 0 failed/cancelled/skipped; 253,810.1447 ms |
| Final focused startup/care/portal/chat checks | **60 passed**, 0 failed/cancelled/skipped; 23,430.5089 ms |
| Independent protected-execution/recovery retry | **12 passed**, 0 failed/cancelled/skipped; 46,208.923 ms, including actual broker-heartbeat loss |
| Source-app first run | Early startup offer rendered; opening it did not register startup; care/portal controls rendered |
| Actual maintenance callback | Enabled and ran a health check through real desktop IPC/runtime status; persisted successful result |
| Real Chromium portal | Password login, model/conversation controls, actual protected chat and saved reply passed |
| Lost acknowledgement | Simulated losing the send response, retried the retained request ID, still exactly one model request |
| Source-app restart | Password login required again, prior conversation and care policy retained, zero model replay |
| Revocation/disable | Browser returned to sign-in, access revoked, local listener disabled and matching fixture tunnel removed |
| Installed Tailscale inspection | Windows CLI **1.102.2**, signed in, dedicated HTTPS 8443 unused, no Funnel configured; read-only inspection only |
| Visual inspection | Rendered browser conversation, settled response and setup controls inspected |

Full command:
`node --test --test-concurrency=4 --test-timeout=120000 test/*.test.cjs`.
Focused command:
`node --test --test-concurrency=4 test/availability-care.test.cjs test/availability-desktop.test.cjs test/remote-portal.test.cjs test/lifecycle.test.cjs test/review-scheduler.test.cjs test/runtime-chat.test.cjs`.
The independent retry used `node --test --test-timeout=60000 test/runtime-execution.test.cjs`.
Repeat the source-app journey with `node scripts/check-availability.cjs`.

Counts overlap and are not additive. The focused group overlaps 59 full-suite
checks and includes one later in-flight revocation fixture. The final app journey
checks the final portal code; the full run began before that last authorization
recheck. The focused group covers the final safeguard separately.

An earlier monolithic run stalled in a runtime test process; the independent
execution/recovery retry passed. A focused run made concurrently with source-app
discovery received an unexpected empty-body HTTP request in its model fixture.
Source discovery probes local listeners, whereas that fixture assumes every
request is a JSON model call. Run source-app discovery separately from those
network fixtures. Earlier failed/stalled attempts are not counted as passes;
their log hashes are retained with the final evidence.

## What is real and what is scripted

The acceptance journey uses actual Electron UI/main/preload handlers, a real
Chromium browser page and secure-cookie behavior on trustworthy loopback,
actual local HTTP, the protected execution process, persistence and app restart.
The maintenance callback calls the actual protected-runtime status path.

The model response, local confirmation click and Tailscale mutation/readback are
explicit fixtures. The first phase makes one scripted model request; restart
makes zero. Request inspection confirms only current-conversation evidence helpers
are offered, even with desktop file tools enabled globally.

The browser test rewrites only its own isolated window's headers to simulate
HTTPS termination at the expected Tailscale origin. It does not turn off normal
browser security or change a production session. It is **not** a real public TLS
Funnel, other-network reachability, independent-PC smoke or real-model answer
quality qualification. No remote-device Tailscale client is used by the portal.

Unit/integration checks cover password storage, incorrect login, exact Host and
Origin, CSRF, session idle expiry, password rotation, global login throttling
despite forged forwarded headers, cross-conversation exclusions, bounded history,
idempotent sends, no replay after restart, active and in-flight revocation,
stale/overlapping local approvals, failed-publication cleanup and refusal to
replace foreign/foreground/multi-path Tailscale configurations. Care checks cover
disabled defaults, idle deferral, missed-interval coalescing, interrupted claims,
revision conflicts, cancellation and corrupt-file preservation.

## Remaining qualification and preservation

The owner must choose models, set a password, review publication locally and
exercise the resulting real Funnel from a different network. No current account
or tunnel is silently configured. Tailscale's free Personal tier is limited to
non-commercial use; business deployments must check current terms. Provider
permissions, HTTPS/MagicDNS, bandwidth limits, host availability and network port
8443 access still apply. The [guide](../AVAILABILITY_AND_REMOTE_CHAT.md) links
primary Tailscale documentation and explains setup and troubleshooting.

Shared-password portal chats are visible to everyone holding that password;
separate employee identities/permissions and broader channel integration remain
unimplemented. Files, voice, coding and administrative approvals are desktop
functions. Scheduled repair is limited to proof-based reply acknowledgements;
other damage remains a local recovery task. New care/portal state is not yet
qualified for deployment/GitHub-backup export or migration of Tailscale identity.
Native Linux, macOS and packaged-alpha qualification remain release work.
M4 project embeddings have not started.

Production state SHA256 remains
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.
Immutable `v0.54.0-alpha.1-source` remains
`a1cc7175af577602a45a16a206b4087947d96c8a`. No `dist-0.54.0` candidate was built.
Sanitized receipts and log/screenshot hashes are appended to
[results.json](results.json); private profiles/logs/screenshots remain ignored.
