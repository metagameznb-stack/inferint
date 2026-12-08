# .NET 10 LTS migration — native Linux evidence (2026-12-08)

Machine-readable receipt: [native-evidence.json](../../../resources/parity/dotnet10-migration-2026-12-08/native-evidence.json)

## What was migrated

Per the owner-approved decision ([2026-12-08-dotnet10-lts.md](../../decisions/2026-12-08-dotnet10-lts.md)),
the command worker and startup supervisor baseline moves from .NET 8
(EOL 2026-11-10) to **.NET 10 LTS**: SDK 10.0.404, published runtime 10.0.15,
target `net10.0`. The official SDK tarball was downloaded and sha512-verified
against Microsoft's release metadata before use; the build ran with a
user-local SDK (`INFERINT_DOTNET`), leaving the system toolchain untouched.

## Native verification (Ubuntu 24.04, Strix Halo, no reboot)

- `build-native.cjs --test-fixtures` published worker, supervisor and codec
  probe as `net10.0` self-contained linux-x64 binaries; the worker receipt
  records SDK 10.0.404 / runtime 10.0.15.
- **Golden wire format unchanged**: `native-worker-protocol.test.cjs` confirms
  the .NET 10 codec emits byte-identical output for every case in
  `worker-wire-golden.json` (captured from the original Framework serializer) —
  compact JSON, property order, escaping, numeric formatting, CRLF, no BOM.
- **Full suite**: 1546 pass / 0 fail / 22 skip — identical to the .NET 8
  baseline. (The 22 skips are the documented Windows-only/platform-gated
  checks; see the skip audit.)
- Windows-side qualification runs in the platform-gates CI jobs on the
  migration branch; nothing here claims Windows results.

## Known environment sensitivity (pre-existing, not migration-related)

Three `lifecycle-linux` tests assert the startup-unit directory chain is owned
and not group/other-writable. They fail when `TMPDIR` resolves under
`~/.hermes/cache` (group-writable, `drwxrwxr-x`) and pass with `TMPDIR=/tmp`.
This behavior is identical on the .NET 8 baseline and is a host directory
permission artifact, not a runtime regression.

## Second server family (P7, Ollama) — native

Ollama v0.40.21 was installed user-local (`~/.hermes/ollama`, 2.6GB) with an
owned model store (`~/.hermes/ollama-lab/models`, qwen3:4b Q4_K_M, 2.4GB) on
a private port, staying far inside the owner's 12GB footprint budget. The
repo's **own** deployment verification path (`providers.verifyRunner` →
`adapters/ollama.cjs` → `native.verify`) performed an owned launch, PID
ownership check, model listing and a real CPU inference
(~23 tok/s, 2048-token context) — all passed. Receipt:
`p7-ollama-native` (see WORKLOG / parity resources).
