# Windows 0.36.0 release convergence

Acceptance passed on 2026-11-27. [Machine-readable assessment](release-acceptance.json)
binds the results to archive SHA-256
`729f546092e763faa4918d224c4ec6671a8a17f5a6beb8185509cd545f1fef25`.

| Check | Result |
|---|---|
| Product regression | 893/893 passed |
| Added restart lifecycle checks | 7/7 passed; includes compaction and intervening grounding tools |
| Packaged source/schemas | 242 source files and 8 schemas match; runtime dependency declarations match |
| Relocated resources | 519 pinned files, 7,183,388,297 bytes, all matched |
| Real app journey | Discover, PDF/image OCR Chat, native Optimize/Apply, verified Coding, process restart, portable restore and a new grounded reply passed |
| Packaged media | Fresh local speech/vision worker and relocated-resource checks passed; no physical camera/microphone qualification |
| Offline ZIP64 | 610 entries individually hash-verified; 6,294,823,379 bytes |

The selected native journey is
`journey-2026-11-27T15-39-42-316Z`. It used an isolated app-owned llama.cpp b11960
server with Qwen3.5-4B on Windows/NVIDIA. Forty-two measured requests reproduced
Apply from 4,096 to 2,560 context tokens. This is a 37.5% context-capacity reduction,
not a claimed decode-speed improvement. Coding then explicitly raised context to
8K and passed a real command checking that `answer.txt` contained exactly `42`.

The optimization watchdog sampled 270 times, retaining at least 90.8 GiB RAM and
11.2 GiB VRAM available, with GPU temperature at most 62°C. Admission used protected
physical budgets before loading. The test-owned server was stopped between app
processes and after acceptance; the original Ollama process identity was preserved.

The default model-corroboration gate held staging. The isolated test explicitly
selected the existing empirical-only policy before staging and Apply. Production
defaults were not changed. The only product refinement in this pass makes this
hold actionable in Optimize instead of showing a generic native-operation error.

Restore preserved managed original attachments despite a changed external source,
exported/imported the session, and retained coding results without replaying tools.
The new reply completed after grounding calls and compaction: two saved messages
became nine active messages, with a distinct new reply ID. This qualifies portable
conversation reconstruction; native KV restore was not used.

Raw earlier attempts are retained. One restart assertion was explicitly invalidated
by audit. Other harness corrections account for idle completion, grounding and
compaction. The combined wrapper's final media step stopped on a missing PowerShell
hashing command; fresh media acceptance passed separately on the identical archive.
The final assessment verifies both native phase receipts and that independently
hash-bound media receipt. No failed test is counted as passing.

[Distribution receipt](distribution.json) records ZIP SHA-256
`5e74500af68297303da510aee418cf1b78a2ee7031c8da10ad37fdc953e27e38`.
This ZIP contains the app and default resources. It does not export configured
private user data, external server installations or main-model weights. Launcher
promotion and its data backup are recorded separately in `deployment.json`.
Promotion completed: both workspace launchers target 0.36.0, the previous release
is preserved and the production state hash is unchanged. The first production
launch is pending; isolated packaged acceptance has already passed.

See [release scope](../RELEASE_0.36.0.md), [reconciled stage tracker](../milestones.json)
and [upstream research](../plans/2026-11-27-release-convergence.md). Native Linux,
configured-environment portability, broader automatic tuning, the master prompt,
messaging and the full adapter-consumer migration remain open.
