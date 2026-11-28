# Backend reproduction and Windows production 0.38.0

Scope: extend configured deployment through the inference adapter registry, retain
llama.cpp/Ollama providers, and add LM Studio plus the installed legacy Strata
layout. Workspace production launchers now target 0.38.0; 0.36.0 is preserved for
rollback. Provider coverage remains scoped below, with physical cross-PC and
cross-platform qualification still open.

Native LM Studio reproduction passed using llmster 0.0.25-1, the captured CPU
llama.cpp backend and the Qwen3.5 0.8B GGUF. An independently copied runtime/home
and model store loaded the model, matched the complete SDK configuration and
returned a bounded inference reply. Source and destination children were stopped
by their owned process tree. This test deliberately uses a harness stub to isolate
the backend provider; it is not a full desktop installation journey.
See [native result](lmstudio-reproduction.json).
The installed profile also passed a second startup through common resource/port
admission and exact native model/settings verification: [restart](lmstudio-restart.json).

The actual installed Strata dependency graph inventories without unresolved
inputs: 11,997 files, 87,211,302,877 bytes, including 83,617,662,656 bytes of native
model shards. That exceeds available workspace disk for a second copy, so no
complete Strata package/inference migration was attempted. Synthetic installation
checks cover rebased Python/native dependencies and settings; restart retains
staged settings. Its source catalog supplies conservative streaming RAM admission,
not measured peak-memory proof. See [inventory](strata-inventory.json).

Focused checks cover all four providers, five isolated installations, fresh
identity, settings persistence, explicit shared bindings, unknown-backend blockers,
port rebinding, corruption, encrypted credentials, resource admission, native
ownership, third-party adapter registration, interrupted install and rollback.
Final test/build receipts are kept alongside this report.

- Full regression with native Windows process/filesystem visibility: **925/925**
  passed ([log](tests-full.log)). The sandbox run failed 12 native isolation,
  ownership and TLS checks; the unrestricted rerun passed all of them.
- Final relative-path and inventory-revision refinements passed **26/26** focused
  deployment checks ([log](tests-focused.log)); the full-suite count predates the
  final additional revision test and these scoped refinements.
- Final candidate build passed; **268 source files and 8 schemas** match its
  archive, including runtime dependency declarations ([receipt](source-check.json)).
- Hidden packaged smoke test used a new isolated profile: renderer has no errors,
  bridge/runtime available, no model launched ([receipt](packaged-smoke.json)).
  This is app startup coverage, not a complete new desktop export/install journey.

Remaining gates: physical PCs and different hardware; complete Strata payload and
native inference; LM Studio GUI/authenticated layouts; newer Strata layouts;
deployment hooks for other detected backends; Linux; broader tools/workflow
dependency closure. No new driver installer, administrative service or arbitrary
package-script execution was introduced.

## Production promotion qualification

The final source passed **926/926** native Windows regression checks
([log](tests-final.log)) and seven restart-lifecycle checks
([log](harness-tests.log)). All 519 packaged resource files match their pins
([receipt](resource-integrity.json)). Fresh packaged speech/vision acceptance
passed on the same archive; physical microphone/camera devices are not qualified.

The initial 0.38.0 workflow journey completed Chat/Coding/restart/restore, but its
Optimize candidate regressed and was rejected. It did not exercise native Apply
or the corroboration hold, so the strict promotion assessor rejected that run.
Its raw reports and [audit](journey-2026-11-28T02-24-22-001Z/journey-audit.json)
are retained. The [separate serial journey](journey-2026-11-28T02-31-26-637Z/result.json)
passed, including the default corroboration hold, explicit empirical-only policy,
native Apply after 42 measured samples, Coding, actual process restart, portable
restore and a new follow-up answer. Thresholds and the underlying product policy
were not relaxed. The [strict release assessment](release-acceptance.json) binds
that journey, the regression and the passing media receipt to the exact archive.

Promotion passed on 2026-11-27 local time. Both launchers and the existing owned
notification shortcut target 0.38.0. The shortcut's profile arguments and Windows
application identity are preserved. The complete production profile is backed up
at `.change-backups/before-0.38.0-32cb4bb6`; all 139 files (1,099,407,494 bytes)
match their original hashes. Conversation history, runner settings and state are
unchanged. Production was not opened automatically; its next launch uses 0.38.0.
See [promotion](deployment.json), [backup verification](production-verification.json),
[shortcut](notification-shortcut.json) and [verified distribution](distribution.json).

Original production state SHA256 remained
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.
