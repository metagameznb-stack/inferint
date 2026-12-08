# .NET 8 command-worker qualification

> **Superseded:** the worker baseline migrated to .NET 10 LTS on 2026-12-08
> (SDK 10.0.404, runtime 10.0.15). This document is retained as the historical
> .NET 8 qualification record; see
> [docs/decisions/2026-12-08-dotnet10-lts.md](decisions/2026-12-08-dotnet10-lts.md)
> and the migration evidence under `resources/parity/dotnet10-migration-2026-12-08/`.

The source command worker targeted `net8.0` and published self-contained Windows
x64 and Linux x64 executables. Linux runtime crash recovery and portable test
fixtures are also repaired. This is source qualification; full Linux desktop
or installer acceptance is not claimed. Production remains unchanged.

## Build and protocol

Built using SDK **8.0.428**, with published runtime **8.0.34**. Both operating
systems used Node **24.14.0** for final qualification. Linux execution used the
existing Ubuntu WSL environment with systemd **255.4** and cgroup v2.

Four synthetic golden cases compare the new codec's raw bytes against output
captured from the actual Framework serializer. They cover receipt field order,
nulls, arrays, integer/fraction/exponent formatting, Unicode, HTML/control
escaping, BOM-free UTF-8 and CRLF. All passed on both operating systems.

Ten additional direct legacy/new Windows comparisons produced identical output
bytes: probe, project listing, reading, missing-file handling, search, snapshot,
fingerprint, indexing, rejected write and successful durable write. No user data
is included in the checked-in fixtures or this report.

## Results

| Check | Result |
| --- | --- |
| Full Windows suite | 1,516 passed; 0 failed; 4 Linux-only skips; 1,520 total |
| Linux worker parity | 12 passed; 0 failed or skipped |
| Full Linux suite | 1,498 passed; 0 failed; 22 platform-specific skips; 1,520 total |
| Affected Linux files after repairs | 150 passed; 0 failed; 3 Windows-only skips; 153 total |
| Linux coding benchmark fixtures | All 43 included in the green full suite; normal Python discovery |
| Actual source desktop, authenticated full portal and restart | Passed with a disposable profile; model/tunnel fixtures |

Windows native checks exercised real children, detached descendants, timeout,
controller death, memory/process quotas, AppContainer filesystem/network denial,
host pipe denial, protected output, owner-token guards and paths beyond MAX_PATH.
Linux checks exercised the existing workspace command adapter, raw stdout/stderr,
environment filtering, detached descendants, timeout, controller loss, forced
outside-worker death, kernel limit readback, memory exhaustion and task limits.
Linux resource limits fail closed, including when their kernel readback is absent
or exceeds approval. Swap cannot extend the approved memory budget.

## Resolved Linux failures

The original 26 failures were first reproduced against unmodified commit
`85d16fb4dfbc6a73e0f3dd8fda555e06c32a7299` in an isolated cached source tree.
The final Linux suite has no failures.

- Runtime recovery: a filesystem Unix socket survived `SIGKILL` and blocked
  restart. Linux now uses an exclusive abstract Unix socket released by the
  kernel. Binding still precedes opening SQLite and requests still require the
  random bootstrap token. All five failed recovery checks pass. A new real
  process test covers duplicate writers, unauthenticated callers and hard-crash
  restart together.
- TLS transport: the real OpenSSL fixture uses PATH on Linux, Git's executable
  on Windows when available, or `INFERINT_TEST_OPENSSL`. It still creates and
  verifies a real local TLS connection.
- Python: benchmark execution resolves `python3` on Linux and canonicalizes the
  interpreter path. The full Linux suite needs no temporary command alias.
- Paths: optimization fixtures use host-native absolute paths. Deployment
  capture also detects unmapped Windows paths on Linux instead of ignoring them.
- Deployment transactions: Windows fixture packages explicitly simulate a
  Windows destination on both test hosts. Common transaction, rebinding,
  rollback and verification code runs on both hosts. Real package/host
  compatibility checks remain enabled; a new negative test rejects a Windows
  package on Linux before activation. This does not enable Linux installers.
- AppContainer: two tests exercise that native Windows provider only on Windows.
  A Linux regression instead proves unavailable isolation fails before inference
  or connector invocation. No unrestricted fallback was added.
- Branding: native executable checks use the platform's actual worker filename,
  so Linux tests do not depend on a leftover Windows executable.

The 22 Linux skips are explicit platform-specific checks. Windows retains the
native AppContainer tests, while Linux runs its native cgroup tests. Neither OS
uses a broader skip to hide portable transaction or crash-recovery failures.

## Limits and preservation

Linux currently supports only current-user `isolation: none`, with systemd/cgroup
resource control. Windows accounts, AppContainer, native ACL project-file helpers
and the reserved `linux-worker` isolation provider remain Windows-only or
unavailable. Linux retains the existing portable Node project-file path.
`TasksMax` counts threads as well as processes. New Windows account creation was
not performed during qualification. WSL does not replace physical Linux testing.

No release was promoted, startup policy changed, production profile migrated or
Windows reboot performed. Production state SHA-256 remains
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`;
installed application archive SHA-256 remains
`7ff4f02d19320e1e9c300ab55af681da9c255cc3ed7755f6521124e977a73938`.

[Build, platform requirements and test commands](DOTNET_WORKER.md).
[Machine-readable results and artifact/source hashes](worker-net8.results.json).
Raw logs, SDKs, binaries and disposable profiles remain under `.cache` and are
not source assets.
