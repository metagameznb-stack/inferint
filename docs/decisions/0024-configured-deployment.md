# Decision 0024: configured deployment packages

Status: bounded implementation authorized by the owner's 2026-11-27 request to
implement the configured-deployment installer specification.

Retain the desktop/current-user boundary from decision 0002. Add a separate
packaged setup entry point using the shipped Electron runtime, a dedicated
sandboxed renderer/preload and allowlisted deployment operations. No network
management listener, privileged daemon, system service or arbitrary package script
executor is introduced. Installation stays in an explicitly selected user-owned
directory. Required unsupported prerequisites remain blocked.

Export a versioned data manifest, immutable hash-addressed payloads and a runnable
bootstrap. Providers map known local runner closures; configured remote services
remain explicit bindings. Unknown closures prevent a complete-package claim.
Installation consent applies to the shown components and scoped new instance;
source process IDs, approvals and in-flight operations do not transfer.

Verify files before materializing a new version directory, journal transitions,
and atomically select the verified version through a small installation pointer.
Keep the old version and snapshot before updating settings. Do not modify an
unrelated installation or an active target. Actual readiness requires the declared
runtime/workflow checks. Separate installation from verified workflow readiness.

Destination secrets use destination OS storage. Optional source secret transfer
uses a password-encrypted payload; the password is not written to the package or
journal. Selected knowledge is imported canonically under the destination key.
This decision does not select remote fleet orchestration or a Linux service model.
