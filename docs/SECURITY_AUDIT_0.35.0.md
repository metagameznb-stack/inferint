# Inferint 0.35 security audit and hardening plan

The first priority is protecting the existing E: installation and profile from other local Windows accounts. The inspected folders grant **Authenticated Users Modify**, including the executable, application archive, saved conversation and protected-key envelope. The next small code changes should check Vision process ownership before sending its bearer token, bound model-discovery responses, and explicitly require the top-level IPC frame.

The audit left application code, installed binaries, dependencies, permissions and saved conversations unchanged. Hardening below is a staged proposal. Compatibility is established through separate candidate builds and rollback checks; no security change can be guaranteed to have zero regressions in advance.

## Scope and evidence

Baseline: Inferint **0.35.0**, Electron **45.0.0**, Windows, reviewed **20 November 2026**. The packaged archive matches all **205** source files, with SHA-256 `51da2e105746d817db7ded0d64095ef9541d8d486c18d1cd6614eabeb3dcf966`. The conversation-history and runner-settings hashes still match the installation receipt.

The review follows the paths from untrusted model/web/media/imported content through renderer IPC, the execution broker, credentials, local services, computer actions, native workers, persistence, logs and packaging. It includes actual Windows DACL inspection, executable fuse/signature inspection, controlled probes, dependency-advisory checks and **174 targeted tests**, all passing with no skips. Eight isolated probes record both demonstrated gaps and working protections; they are not eight claims of vulnerability.

Evidence is in [the audit directory](security-audit-0.35.0-2026-11-20/). `probe-results.json` distinguishes simulated policy observations from real loopback experiments. No real secret was decrypted, no physical microphone/webcam was activated, no user account was provisioned, and no production endpoint was attacked. The process snapshot found no matching running Inferint process; dynamic service behavior was exercised through isolated fixtures. Native third-party library/GPU-driver source review, live multi-account access, independent penetration testing and end-to-end Linux qualification remain outside this result.

Threats considered include malicious pages, model/tool responses, malformed local files, an unauthorized local peer, and another ordinary Windows account. A malicious administrator, compromised OS, or deliberately trusted malicious executable remains outside the protection claim. Windows DPAPI does not protect secrets from other processes running as the same user. [Electron safeStorage semantics](https://www.electronjs.org/docs/latest/api/safe-storage).

## Findings and priorities

Severity describes the demonstrated condition and its prerequisites, rather than an asserted remote exploit.

| ID | Priority | Finding | Evidence and limit |
| --- | --- | --- | --- |
| SEC01 | High | Other authenticated Windows users can modify private data and application files | All seven inspected paths inherit broad Modify and have no deny rules. This permits disclosure of plaintext conversations and tampering with code, configuration or backups by an account able to access the volume. Cross-account exploitation was not performed. |
| SEC02 | Medium | Vision health polling sends its worker bearer before checking listener ownership | `src/vision/native.cjs:11`. A fake supervisor and controlled loopback listener received a newly generated test bearer before the mismatched PID was rejected. This is an ordering gap in startup; reuse against a real worker was not attempted. |
| SEC03 | Medium | Co-browser DNS checks do not bind Chromium's eventual connection address | `src/cowork/browser.cjs:13`. Node performs a public-address preflight, then Chromium independently connects. The browser and connector classifiers also disagree on reserved IPv4 space. A mock reproduced the policy gap; a live DNS-rebinding/private-service exploit was not attempted. HTTPS certificate checks and the port-443 restriction still apply. |
| SEC04 | Medium | Model discovery parses unbounded response bodies in the main process | `src/core.cjs:14–20` calls `response.json()` without a streaming byte cap or model-count/metadata budget. A controlled loopback endpoint supplied a two-MiB metadata field that discovery accepted. No memory-exhaustion attack was run. |
| SEC05 | Medium | The release lacks several packaging defenses | Authenticode status is `NotSigned`. ASAR integrity enforcement and ASAR-only loading are disabled; RunAsNode, Node options, CLI inspection and extra file-protocol privileges are enabled. Existing package hashes detect drift during qualification, but do not enforce authenticity at every startup. These settings alone are not proof of remote code execution. |
| SEC06 | Medium | The shipped Electron runtime is behind the current supported-major candidate | Installed 45.0.0; 45.4.1 was available during the audit and includes upstream engine fixes. This is a maintenance gap, not a newly demonstrated application-specific CVE. Validate a 45.x update separately. |
| SEC07 | Medium build scope | One moderate minimatch advisory affects six dependency-graph entries | npm reports the minimatch amplification advisory through the build chain, including installed 10.2.6 and 9.0.9. Six affected graph entries do not mean six separate CVEs. Production-only npm audit reports zero advisories. Exploit reachability through the actual builder configuration was not established. |
| SEC08 | Low | IPC frame validation can be more explicit | `src/main.cjs:90` checks exact webContents and application URL, but does not separately require `webContents.mainFrame`. A synthetic same-URL child-frame object passed the function. Current frame-blocking CSP remains an important barrier; no real framed-page bypass was demonstrated. |
| SEC09 | Low | The older security overview understates current authority | `docs/SECURITY.md` says there is no harness HTTP listener and no executable-launch tool. The paired browser helper, authenticated model workers, and reviewed coding execution now exist. Their limits need to replace those historical statements. |

### Private data and executable permissions

`host-baseline.json` records the actual DACLs for `desktop-data`, `state.json`, the runtime key envelope, the diagnostic database, `Inferint.exe`, `app.asar`, and `.change-backups`. Each grants Modify to SID `S-1-5-11` (Authenticated Users); Users also receives read/execute access. Node's `mode: 0o600` on new files is not a Windows DACL repair.

Conversation state is plaintext by design in `src/core.cjs:4–8`. Runtime assets/queue records have a separate encrypted envelope and protected key. Protecting that key alone does not protect the plaintext conversation or stop replacement of a writable executable that runs later as the owner. First protect private data **and** application/launcher/resource paths. Keep the files on E:.

### Browser networking and local service authentication

The Node web/connector transports pin a validated public address into the actual socket lookup and reject unsafe redirects. The co-browser preflight lacks that connection binding. Reusing a stricter IP classifier is useful, but adding another DNS lookup does not close a resolver race. A browser solution must cover subresources, redirects, service workers, WebSockets and non-proxied UDP, while preserving ordinary public HTTPS browsing.

Vision startup currently performs the authenticated `/health` call before `owner()`. Speech requests and the Qwen embedding startup already provide useful examples of checking ownership before an authenticated operation. Move the Vision check earlier, preserve the later check, and explicitly test an occupied startup port. This narrows exposure; strong identity across a check/connect race may eventually require an authenticated local transport or process restriction.

### Release and dependency maintenance

The [45.4.1 release notes](https://releases.electronjs.org/release/v45.4.1) describe backported fixes in ANGLE, Chromium, Dawn, FFmpeg, PDFium and V8. A clean npm production audit does not cover those native components or the model runtimes. The [minimatch advisory](https://github.com/advisories/GHSA-g3hv-75wg-m249) identifies versions below 11.0.1 and the pattern/optimization conditions; it belongs in build-tool remediation, not a claim that the shipped app has that attack path.

Do not run `npm audit fix --force`: the current suggested resolution includes an electron-builder downgrade to 25.1.0, a major packaging change. Qualify a supported builder update or a narrowly scoped compatible dependency fix instead. Produce an SBOM for packaged JavaScript and native runtimes, retaining source/build identifiers, hashes and license provenance.

[Electron fuses](https://www.electronjs.org/docs/latest/tutorial/fuses) should be evaluated individually. ASAR-only loading and [embedded ASAR integrity](https://www.electronjs.org/docs/latest/tutorial/asar-integrity) belong together. Inspect and RunAsNode restrictions need packaged utility-process and tooling checks. Disabling Node options can affect custom certificate configurations. Changing file-protocol privileges can affect local audio worklets and assets. Cookie encryption has a one-way transition and should not be bundled into a reversible fuse experiment. Current co-browser partitions are ephemeral and cleared on close.

## Controls that held

| Boundary | Verified control | Residual condition |
| --- | --- | --- |
| Main renderer | Sandbox, context isolation, Node disabled, restrictive CSP; untrusted text uses textContent | A compromised trusted renderer would still have a large authorized IPC surface. Add per-channel contracts and budgets incrementally. |
| IPC and runtime broker | Preload method allowlist; sender/URL checks; random RPC token, constant-time comparison, bounded frames and deadlines | Add main-frame identity; keep internal RPC methods out of the renderer bridge. |
| Web and connectors | Public-IPv4 socket pinning, TLS checks, bounded decoded/encoded bodies, redirect credential stripping; MCP schema/tool identity checks | Chromium networking needs equivalent enforcement. Approved connectors can still have server-side effects. |
| Browser helper | Loopback host, bearer pairing, extension-origin checks, expiry, request/body limits | Pairing tokens are capabilities. Changes to Origin requirements or expiry need extension compatibility tests. |
| Imports and exports | Allowlisted archive entry names, hashes, duplicate/link rejection, stored ZIP entries only, byte/count limits; restored execution approval is suspended | Large legitimate cache copies need free-space/reserve checks. Do not lower the 64-GiB native-cache limit blindly. |
| Files and coding | Traversal/name checks; reviewed policy revisions; native handle/link protections; no silent network-denied fallback | Host mode intentionally runs with normal-user authority. A project path is not an OS sandbox. |
| Windows containment | Actual AppContainer canaries blocked host-secret reads, outside writes, loopback/pipe access; process/child limits and termination checks passed | No live alternate-account provisioning or Linux certification is implied. |
| Credentials | Asset keys and new API/connector credential writes reject Linux `basic_text`; secrets stay outside the renderer | Consolidate policy across remaining legacy readers and embedding settings. Plan asynchronous safeStorage migration before Electron 46. |
| Vision and speech | Source-bound grants, video/audio separation, expiry, cancellation and late-result rejection; visual voice offers no execution tools | A native inference process is supervised, but is not an OS filesystem/network sandbox. Vision inherits most of the parent environment. |
| Diagnostics | Metadata-only journal sanitization, bounded records, health state; privacy tests passed | Legacy action/error and raw runner-control logs can contain sensitive strings. The 512-MiB journal cap still needs an operational archive/rotation policy. |

## Staged hardening plan

### Batch 0 Preserve a reproducible baseline

Retain 0.35 and its profile proof. Save exact ACL descriptors before any permission change. Use a separate candidate directory/profile and a fresh owner-approved rollback receipt for each batch. Keep test accounts/devices, production data and candidate credentials separate.

### Batch 1 Protect private files on E

Implement a dry-run permission inventory and narrowly scoped repair for private app data, backups, launchers, installed binaries and packaged resources. Give the current owner, SYSTEM and Administrators the required rights; preserve explicitly approved backup/service principals. Do not recursively change all of E:, user projects, intentionally shared models, or unrelated folders.

Before applying, check owner identity, physical paths and active work. Snapshot original ACLs. Verify owner access, native worker staging and required explicit AppContainer/scoped-account grants before switching launchers. Reopen the app as the normal owner, verify DPAPI/key access and unchanged conversation/runner hashes. Restore the saved ACLs on failure. Never use a failed permission repair as a reason to silently create a new profile on C:.

### Batch 2 Apply small code guards

Check Vision listener ownership before transmitting a bearer during health polling, retain checks before inference, and reject occupied ports. Require the main IPC frame. Introduce a shared streaming byte limit for model-discovery/probe responses and validate model counts and metadata shapes before passing them to the renderer. Add per-channel request limits with explicit exceptions for camera/audio/chunked data rather than a single small global cap.

Use actual existing endpoint schemas to choose limits. Oversized responses should produce a clear error, preserving saved state and the selected model. Unify reserved-address rejection where doing so preserves supported public IPv4/IPv6 behavior. Update the security overview to match actual authority, listener and logging behavior.

### Batch 3 Qualify runtime and release defenses separately

Evaluate Electron 45.4.1 in a separate candidate build. Keep the current builder and fuses unchanged in the first runtime candidate, so regressions have a clear cause. Then evaluate the build dependency fix, followed by individual fuse changes and signed release/provenance checks. Preserve user-imported compatible model support; distinguish owner-approved custom assets from publisher-provided payloads.

Keep an intact rollback directory/profile for each experiment. Do not combine the Electron update, builder downgrade/upgrade, key-format changes and cookie migration. The synchronous safeStorage API is scheduled for removal in Electron 46; introduce a centralized asynchronous vault with legacy reads and key-rotation/recovery fixtures before moving to that major version. [safeStorage migration guidance](https://www.electronjs.org/docs/latest/api/safe-storage).

### Batch 4 Close browser egress gaps

Prototype a session-scoped transport that connects only to validated addresses while retaining hostname/TLS checks. Cover alternate DNS resolution, redirects, frames, service workers, WebSockets and WebRTC/QUIC egress. Require a local adversarial test network and public-site compatibility corpus before enabling it. Keep any incomplete prototype off the main release path. Do not replace co-browsing with a static reader or globally disable networking as an incidental hardening change.

### Batch 5 Reduce worker and storage exposure

Build an environment allowlist for each native model worker, preserving required CUDA/driver/runtime paths and explicitly supported custom profiles. Move stronger native filesystem/egress restrictions behind qualified providers, with clear unsupported states. Existing host coding approvals remain explicit; do not silently migrate arbitrary approved commands into a Node-only AppContainer.

Define retention and export policies for plaintext state, legacy errors, raw runner logs and backups. Add free-space checks before large imports and archives. Design diagnostic rotation to preserve sequence IDs, gap/health evidence and archive receipts. Optional profile encryption and cookie/key migrations require separate recovery/rollback design.

## Compatibility and promotion gates

Every candidate must preserve conversation and runner hashes, existing secret access, imported-session recovery, selected providers, CPU/GPU preferences and the resident LLM. Keep the two-GiB GPU reserve and the 30-second idle prompt plus further 60-second unanswered timeout.

Re-run the relevant security probes as rejection tests after each fix. Retain all 739 baseline regression checks and the packaged Vision/Speech, Co-work, long-video, motion and visual-voice flows. Exercise read-aloud, Talk interruption, Stop, source/model changes, capability revocation, no late result reuse, and both resident-first and explicit Gemma/custom routes. Native containment must still fail closed; physical camera/microphone testing remains an explicit owner action. Linux needs its own native, secret-store and packaging qualification.

Promotion requires matching source/resource hashes, no unresolved process ownership, healthy diagnostics, a successful rollback rehearsal, and documented behavior for unavailable security facilities. Deploy one batch at a time. The recommended first implementation is **Batch 1**, followed by **Batch 2**; the more disruptive transport, encryption and provider work follows only after those smaller changes are stable.
