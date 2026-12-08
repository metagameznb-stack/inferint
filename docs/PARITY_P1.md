# P1: portable release foundation

Status: engineering implementation and local validation; **native Ubuntu 24.04
GNOME/Wayland install/update/remove acceptance is still required**. This is not a
production update or a claim of Windows/Linux feature parity. P0's physical
desktop portal and keyring gates also remain open.

## What changed

- `npm run dist` chooses a matching Windows/Linux x64 release path. It no longer
  depends on a developer's drive letter or installed Electron distribution.
- Build tools have explicit versions and upstream SHA-256/SHA-512 download pins
  in `resources/build-toolchain.json`. Downloads use HTTPS, verify existing cache
  entries, and reject mismatches. SDK preparation is private to the selected
  cache; it does not install a global SDK.
  `global.json` selects that SDK even on hosts with newer SDKs installed; runtime
  targeting alone does not select a build SDK.
- Release outputs must be new directories. Existing installers and the running
  production profile are not overwritten. Disk checks require 2 GiB free before
  tool preparation/build; allow extra room for extracted SDKs and archives.
- The self-contained worker has a build receipt and a target-specific manifest.
  Packaging verifies its real PE/ELF architecture, byte count and SHA-256, includes
  both .NET runtime notices, and checks the Electron/Chromium notices. Linux
  packages exclude Windows `.exe`/`.dll` payloads and set worker/launcher mode 755.
- Linux builds produce a **core preview** `.deb` and `.tar.gz`, with a desktop
  entry, generated icon sizes, explicit dependencies and a portable launcher.
  Its name, application ID and profile are separate from production Inferint.
- On Linux, a fresh installation uses `$XDG_DATA_HOME/inferint` (or
  `~/.local/share/inferint`). The preview uses `inferint-core-preview`. Explicit
  profiles and existing portable/legacy profiles retain their selection rules.
  Windows profile selection is preserved. Broader profile migration is P2.
- Chromium sandboxing remains enabled. The portable launcher checks that the
  whole package and desktop libraries exist before starting the app. It never
  creates a profile itself. The Debian package uses electron-builder's pinned
  install/remove and AppArmor templates; there is no custom privilege broker.

## Limits of the preview

The Linux core preview includes the application, starter avatars and command
worker. It deliberately excludes bundled speech, vision, motion and embedding
models/runtimes: Linux-native asset qualification is P5. Existing external-server
connections remain subject to their own capability and control checks. Packaging
does not make Windows-only capture, isolation or service providers available.

`--profile full-assets` is rejected on Linux until those native bundles exist.
AppImage is also rejected until native FUSE and Chromium sandbox launch tests
pass. Do not add `--no-sandbox` to make a failed launch appear successful.

These are engineering artifacts, not signed/public Linux releases. The Debian
preview has an intentionally non-deliverable preview maintainer address; a real
release contact and redistribution/signing review are required before public
distribution. The worker baseline has since migrated from .NET 8 to .NET 10
LTS (see docs/decisions/2026-12-08-dotnet10-lts.md); the original P0
support-policy/LTS distribution gate is thereby resolved.
Checksums establish byte identity, not independent publisher trust or a fully
reproducible signed build. OS toolchain/package dependencies are not hermetically
vendored.

The production-dependency audit on 2026-12-05 also reports a high-severity
[Zod resource-exhaustion advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)
through `@lmstudio/sdk` (two affected package entries, not two independent flaws).
Disposition (2026-12-08): the advisory is only patched on the zod 4.6.6+ line,
but `@lmstudio/sdk@2.1.0` — the latest release — fails at require time on
zod 4 (removed `.innerType()` API; `zod-to-json-schema@3.25.2` also renders
empty schemas for v4 objects), the underlying CVE-2023-54404 was rejected by
the CVE numbering authority, and no 3.x backport exists. zod is therefore
pinned to 3.25.76 via a direct dependency plus npm overrides, with
`test/dependency-zod-pin.test.cjs` failing loudly if the SDK stops loading or
the JSON-schema bridge degrades. Revisit when `@lmstudio/sdk` ships zod 4
support. The automated `npm audit fix --force` suggestion (a breaking SDK
downgrade to 0.3.0) remains rejected.

## Build on Linux

Use Ubuntu 24.04 x64, Node 24.14.0, a normal user and enough free disk space.
From the checkout:

```sh
npm ci
node scripts/build-platform-release.cjs --cache /tmp/inferint-build-tools \
  --output /tmp/inferint-new-preview --formats deb,tar.gz
```

The command prepares pinned Electron/.NET tools, publishes the worker, generates
icons/notices/manifests, builds both archives and writes their hashes to
`build-metadata/artifacts.json`. `build-metadata/electron-builder.json` is the
effective configuration. Use a new output directory for every build. A Linux
filesystem is required for final POSIX executable permissions; do not assemble
Linux archives on a Windows filesystem that discards those modes.

To use an already prepared **exact pinned SDK**, set `INFERINT_DOTNET` to its
executable and add `--existing-sdk`. That flag does not bypass version validation.
`scripts/prepare-build-tools.cjs --with-sdk --cache PATH` can prepare tools alone.
Downloads and SDKs are build-time dependencies, not app runtime dependencies.

For the portable archive, extract the whole directory and run
`./launch-inferint.sh`. Do not copy out only the executable. The `.deb` installs
under `/opt/Inferint Core Preview`, adds its own desktop entry and lists desktop,
SSL, ICU and .NET native dependencies. Package installation needs the normal OS
package-manager authorization; the harness itself must run as a normal user.
The preview does not enable startup services, change Tailscale or select a model.

## Build on Windows

```powershell
npm ci
node scripts/build-platform-release.cjs --profile core-preview --formats dir
```

This small preview is useful for packaging validation. The default Windows
`full-assets` profile runs the existing resource preparation/verification pipeline
and requires its previously staged model assets. It does not substitute the core
preview if those assets are unavailable. Historical qualified-release scripts
remain separate; do not overwrite a qualified output directory.

## Verify the actual package

```sh
node scripts/check-platform-release.cjs --app /path/to/extracted/app
node scripts/check-platform-release.cjs --app /path/to/extracted/app --smoke
```

The first command checks actual packaged bytes, notices, worker startup and, on
Linux, the absence of Windows native payloads inside `app.asar`. The optional
smoke run is restricted to core previews. It boots a disposable child outside the
checkout, enables a temporary loopback-only debugging endpoint, checks that the
composer and preload bridge render without renderer Node access, verifies the
writable profile, then stops only that child tree. It preserves an isolated OS
temporary profile for diagnosis. Debugging is not enabled in normal launches.
The smoke test makes no inference request and does not establish secret-store,
capture, audio, model-bundle or full workflow compatibility.

## CI gates

`.github/workflows/platform-gates.yml` defines Ubuntu 24.04 and Windows 2022
build/test gates with read-only repository permissions and no persisted checkout
credentials. They build the worker and codec fixture, require actual native
prerequisites, run the full source suite and build core-preview packages.

The Linux job prepares a user systemd manager on the disposable runner. The
Windows job creates a disposable standard account because hosted runners are
elevated; it grants that account access only to the checkout, removes credential
environment variables from the child, runs tests/builds, then removes the account.
These scripts do not weaken the worker's production elevation checks. They are
CI-only; they do not create users/services on a customer's computer.
Workflow definitions alone are not a passing CI run. GitHub execution must be
reviewed independently. These jobs cannot qualify physical GNOME permissions or
keyring unlock behavior.

The [reviewed clean CI run](https://github.com/metagameznb-stack/inferint/actions/runs/47485761666)
passed both platform suites and package builds on code commit
`628791f86bcf3c26011a1a1e0d509801a9548f8c`. The final documentation-only evidence
update does not change that tested code.

The first clean-checkout run exposed CRLF-versus-LF hashes in P0's text workload
catalog. Workload definitions now declare canonical UTF-8/LF hashes, with tests
that retain invalidation for actual content edits. This normalization applies
only to those text definitions; the worker IPC golden bytes are unchanged.

Clean CI also exposed a missing synthetic screenshot test fixture and a runner
test coupled to private historical benchmark artifacts. The screenshot is now
tracked; the synthetic runner/report test supplies its own frozen dataset
boundary. Actual benchmark baseline verification remains unchanged. Starter
assets retain their original byte pins across checkouts. During context assembly,
a read invalidated by a concurrent project-memory update gets one fresh validated
retry; persistent changes, revoked grants and cancellation still fail closed.
Windows process-metadata reads have a bounded 15-second cold-start deadline;
missing metadata remains unknown and executable/PID ownership checks remain
mandatory. This addresses a hosted-runner timeout without an identity fallback.

## Local evidence and remaining acceptance

Local Linux validation uses Ubuntu 24.04 WSL/WSLg, not the native reference
desktop. Both archive formats were extracted into paths containing spaces and
Unicode outside the checkout. Their actual packaged UI and worker passed the
smoke checks without a sandbox bypass or global .NET installation.

Full source suite and build results are recorded in the
[P1 review receipt](../resources/parity/p1-review.json).

| Check | Result |
| --- | --- |
| Clean GitHub Windows standard-user full gate, concurrency 4 | 1,530 passed, 4 platform skips, zero failures; preview build passed |
| Clean GitHub Ubuntu 24.04 full gate | 1,512 passed, 22 platform skips, zero failures; Debian/portable builds passed |
| Final focused release/profile/ledger checks | 17 passed, zero skips/failures |
| Actual Windows packaged UI/worker | Passed with isolated profile |
| Actual Linux portable and extracted Debian UI/worker | Passed under WSLg, Unicode/space paths, no sandbox bypass |

Initial
Windows tests inside the tool sandbox were invalid for native acceptance because
the sandbox denied junctions/isolation and fixture paths; the normal-user rerun
is the acceptance run. One unrestricted-concurrency native run had a smoke-test
baseline failure; it passed in isolation and in the final full concurrency-4 gate.
An overlapping Windows build also stopped on a locked
test worker; no installed artifact was replaced.

Before marking P1 complete, on a clean **native** Ubuntu 24.04 GNOME/Wayland PC:

1. Install the Debian package through the package manager; verify dependencies,
   desktop icon/window association, sandboxed launch and a writable user profile.
2. Close and reopen; test two users, paths with spaces/Unicode and a fresh account
   with no checkout, development caches or global .NET SDK.
3. Update and remove the package, checking owned shortcuts/AppArmor state and
   preserving durable user data; reinstall and verify that data is reusable.
4. Extract and launch the portable archive, test incomplete-package failure before
   profile creation and missing-library diagnostics. Verify no sandbox bypass.
5. Review actual CI runs, .NET support policy, notices/redistribution and a real
   Debian maintainer contact. Keep AppImage disabled until separately qualified.

Stop at this checkpoint for review. P2 is secure profile/credential and daily
desktop behavior; it does not retroactively close these native acceptance gates.
