# Security boundary and remaining risks

The intended attacker is untrusted server output, malicious tool/web content, a hostile webpage, or an unprivileged network peer. The preview does not defend against a compromised operating system, malicious administrator, or an executable the user explicitly chooses to trust.

Implemented controls:
- No harness HTTP listener; renderer CSP disallows network, inline scripts, remote frames/objects, and form actions. Node integration is off, sandbox and context isolation are on.
- IPC validates the originating webContents and exact application frame URL. IPC operations are explicitly enumerated in preload.
- Navigation, popups, and browser permission requests are denied. Endpoint text is inserted through textContent.
- Discovery is loopback-only. Manually added remote endpoints require HTTPS and disallow URL credentials/query strings. Fetch redirects are rejected so credentials are not forwarded to another origin.
- Credentials remain in the main process and use Electron safeStorage/OS encryption when available; otherwise they remain session-only. Known stored credentials and Bearer strings are removed from action metadata.
- Models have no terminal or executable-launch tool. File creation is scoped to the output directory, refuses overwrites, validates names/paths, and rejects traversed directory links. This is not an OS sandbox against a hostile local process racing path changes.
- Runner launch requires a selected executable, loopback host arguments, and a desktop confirmation. Only tracked owned process trees can be stopped; externally discovered Strata is never adopted.
- Action metadata and chat contents are separate local artifacts. Raw runner output is sensitive and inherits the runner's logging behavior. Logging is append-only by convention, not tamper-proof.

Before production: dependency review and scanning, code signing and signed updates, OS ACL/encryption review, secret scrubbing of runner output, IPC fuzzing and rate limits, schema validation for all settings, data retention and backup policy, tool cancellation and network-scoping policy, integrity-verified capability installation, full recovery tests, and independent penetration testing. The current preview must not be advertised as reliably hardened yet.
