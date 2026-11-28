# Decision 0001 Platform strategy

Status: accepted planning direction, 2026-10-28, based on the owner's clarification in this conversation.

Development stays on Windows. Target Windows and Linux from one codebase, with a shared service/core and frontend, narrow OS adapters, and separate packages. Linux Ubuntu/Strix Halo remains a reference validation environment. The attached spec's Linux-first ordering does not require moving this development environment or stopping Windows work.

Electron is already cross-platform; retaining it does not by itself make current process control, telemetry, paths, or startup portable. Current Inferint 0.2.0 ownership checks require Windows, the runner picker accepts .exe, and web tools depend on a hard-coded E: installation. These are tracked implementation gaps, not supported Linux features.

Proposed boundaries: ProcessDiscovery/Controller, HardwareTelemetry, CredentialStore, Paths/Workspace, Permission/ServiceIdentity, Startup/Watchdog and PackageInstaller. Native GPU/backend support remains the runner/driver's responsibility and needs independent validation.

Do not install Linux tooling, change permissions, migrate data, or deploy a remote service as a side effect of this decision. Linux package builds and OS acceptance should run in a suitable Linux CI/VM/native environment selected with the owner. Native Strix Halo behavior cannot be proven by a generic VM alone.

References:
- https://www.electronjs.org/docs/latest/
- https://www.electron.build/v26/docs/features/multi-platform-build/
