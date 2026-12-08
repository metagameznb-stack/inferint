# Command worker: .NET 10

## Scope

The Node command adapter launches a self-contained .NET 10 worker on Windows x64
and Linux x64. Users of a published worker do not need to install .NET. Building
it requires the pinned .NET 10 SDK in `global.json`; the build-tool preparation
helper can download and verify it without a global installation.
This change does not port the startup supervisor, speech, vision, desktop
automation, installers, or the rest of Inferint to Linux.

## Build

From the repository root, after `npm ci`:

```sh
node scripts/build-native.cjs --test-fixtures
```

On Windows this also builds the existing startup supervisor using its unchanged
Framework compiler. Use `--worker-only` to build just the command worker.
Cross-publish either supported worker with:

```sh
node scripts/build-native.cjs --rid win-x64 --worker-only --test-fixtures
node scripts/build-native.cjs --rid linux-x64 --test-fixtures
```

`INFERINT_DOTNET` can name an SDK's `dotnet` executable. Intermediate files,
downloaded runtime packs and test probes stay in `.cache/worker-build`. The build
copies `InferintWorker.exe` or `InferintWorker` into `src/native`. Generated
executables are ignored by Git. Electron packaging unpacks both names so a
worker is launched as a real file. On Linux, keep its executable permission.
There is no custom `/win32manifest` step or Framework `.exe.config` for the worker.

## Wire compatibility

`src/execution/native-runner.cjs` still sends the same UTF-8 JSON request on
stdin. Operation names, `harbor.*` schema identifiers, field order and receipt
keys remain unchanged. The compatibility codec preserves the previous
serializer's compact formatting, HTML/control escaping and numeric formatting.
Line-based JSON output uses CRLF on both platforms and no UTF-8 BOM. Receipt
files have no added newline. Child stdout/stderr remain raw bytes through the
worker; the existing Node adapter handles text decoding and response limits.

The Linux `ownerSid` value is `uid:<numeric user id>`. Linux probe results report
`jobObjects: false` and `appContainer: false`; they do not claim Windows facilities.
Only private Linux supervisor files contain the internal cgroup handshake.
Those fields do not enter the Node request or public receipt contract.

## Windows behavior

The Windows build retains Job Objects, AppContainer, native project-file leases,
ACL checks, account management and controller-token verification. Removed
Framework APIs use their .NET equivalents. Single-file executable paths use
`Environment.ProcessPath`. Account launches receive the explicitly constructed
Unicode environment and an account-private .NET extraction directory.
The worker's small confirmation dialog uses `MessageBoxW` without requiring the
Windows Desktop runtime. Windows-specific sources are excluded from Linux builds.

## Linux behavior and requirements

Run Inferint as a normal user. Linux command execution supports current-user
identity with `isolation: none`. It requires a working systemd user manager,
`/usr/bin/systemd-run`, `/usr/bin/systemctl`, a user bus at `/run/user/<uid>/bus`,
and delegated cgroup v2 resource controls. It is unavailable in environments
without those facilities; there is no unrestricted execution fallback.

Each command runs in an owned transient service. `MemoryMax` bounds the service
and its descendants, including the inner worker's overhead. `CPUQuota` scales
the approved percentage by the available logical CPU count. `TasksMax` bounds
tasks **including threads**, unlike the Windows process count. Very low limits
can prevent .NET or the tool runtime from starting; they never silently disable
the limit. These are resource controls, not a filesystem or network sandbox.
Swap is disabled for the command cgroup so it cannot extend the approved memory
budget. The worker reads back kernel memory, swap, task and CPU limits before
launching the tool; accepting systemd properties alone is not proof of enforcement.

The service clears inherited tool environment variables, uses argument arrays,
and verifies controller identity using UID and kernel process start counters.
Its paths must be absolute and cannot traverse symlinks. Select the real target
of a symlinked executable. Timeout, cancellation, controller loss and normal
parent exit stop the whole cgroup, including detached descendants. An inner
monitor also detects loss of the outside worker. Systemd supplies a final runtime
deadline. Termination is reported as confirmed only after the group is empty.
A forcibly killed outside worker cannot publish a final confirmation receipt.

Linux cannot use Windows accounts, AppContainer, Windows ACL file operations or
the reserved `linux-worker` isolation provider. Unsupported requests fail closed.
The workspace continues using its existing portable Node file operations on Linux;
it does not claim the Windows native file provider's lease/ACL guarantees.
Native command execution is gated to Windows/Linux x64. Other architectures are
not qualified by this change.

## Runtime crash recovery on Linux

The separate Node capability runtime uses a Linux abstract Unix socket, named
from the UID and canonical data directory. The kernel releases that endpoint
after a hard crash, so restart does not require unlinking a stale socket file.
Binding remains exclusive and precedes opening the runtime database. Every
request still requires the random per-launch bootstrap token. Windows continues
using its existing named pipe. A regression test covers duplicate writers,
unauthenticated requests and restart after `SIGKILL`.
See Node's [IPC support reference](https://github.com/nodejs/node/blob/v24.14.0/doc/api/net.md#ipc-support).

## Verification

Build with `--test-fixtures`, then run:

```sh
node --test --test-concurrency=1 test/native-worker-protocol.test.cjs test/native-worker-parity.test.cjs test/native-worker.test.cjs
node --test --test-concurrency=4 test/*.test.cjs
```

The codec probe is compiled from the same fixture against the worker codec.
Its golden output was captured from the original Framework serializer using
synthetic data, including Unicode, escaped characters and numeric edge cases.
Supported native platforms require a built probe; a missing build is an error,
not a passing parity result. Native tests execute real commands and verify
environment isolation, raw output, timeout, controller death and descendants.
Windows additionally exercises AppContainer, ACL/token guards and long paths.
Linux additionally reads actual cgroup limits, tests memory/task enforcement and
kills the outside worker to check cleanup. WSL execution is Linux worker evidence;
it is not physical Linux desktop or installer acceptance.

See the [qualification results](WORKER_NET8_QUALIFICATION.md) for exact suite
counts, preserved artifacts and the resolved Linux baseline failures.

Implementation references: Microsoft's [single-file deployment guide](https://learn.microsoft.com/en-us/dotnet/core/deploying/single-file/overview),
the [Framework serializer reference source](https://github.com/microsoft/referencesource/blob/main/System.Web.Extensions/Script/Serialization/JavaScriptObjectDeserializer.cs),
and systemd's [resource control reference](https://www.freedesktop.org/software/systemd/man/latest/systemd.resource-control.html).
