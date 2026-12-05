# Windows/Linux feature parity plan

Status: P0 review package prepared; native GNOME/keyring feasibility evidence is
still pending. See [P0 results and open gates](../PARITY_P0.md). P1 engineering
implementation is under review; [P1 release foundation](../PARITY_P1.md) records
its preview scope and outstanding native install/update/remove acceptance.
P2's [profile/credential implementation](../PARITY_P2.md) is under engineering
review; native desktop/password-store and legacy installer acceptance stay open.
Two audit passes completed. This document does not authorize production promotion.
Baseline: `2014e93be1742aad877b53b377884303e6b93994`, Inferint source 0.54.4.
Existing results: Windows 1,516 passed / 4 Linux-only skips; Ubuntu WSL 1,498
passed / 22 platform skips; zero failures. These are the starting evidence,
not full Linux desktop, installer, hardware, or security-provider acceptance.

## 1. What equal support means

The same supported user workflows, saved data, capability controls, recovery
guarantees and default local services must work on both operating systems.
OS implementations may differ. Performance and available GPU backends must be
measured and reported rather than assumed equal. Missing Linux implementations
cannot be counted as parity merely because the UI hides them or their tests skip.

Initial target: Windows x64 and a pinned Ubuntu 24.04 LTS x64 desktop with GNOME
Wayland. Also qualify an available X11 session and a separately pinned KDE
Wayland environment before claiming support for those sessions. Record the exact
distro, kernel, desktop, portal, libc, driver and runtime versions for each lane.
Other Linux distributions, ARM64, macOS and every GPU vendor are not implicitly
qualified by this target. Expand the published matrix only with evidence.

CPU is the common baseline. NVIDIA/CUDA and Vulkan are independent qualification
lanes on each OS. AMD/Intel Vulkan support requires actual device testing.
An upstream server/model feature unavailable on an OS needs a documented exception
or an explicitly reviewed replacement; the harness must not invent equivalence.

## 2. Audit pass one: component and dependency inventory

The audit inspected native sources/build scripts, runtime guards, bundle
manifests, platform branches, launch/packaging paths and platform-specific tests.
Historical scripts and raw qualification fixtures are not automatically shipping
dependencies; identify which current release paths invoke them before porting.

| Area | Evidence in this checkout | Work required for parity |
| --- | --- | --- |
| Command worker and IPC | `src/native/InferintWorker.csproj`, `WorkerLinux.cs`, `WorkerJson.cs` | Retain Windows/Linux execution and byte compatibility; extend evidence to packaged native hosts and interactive child supervision |
| File operations and coding isolation | `src/tasks/workspace.cjs`, `src/execution/isolated-project.cjs`, `WorkerFiles.cs` | Linux currently uses portable Node files and lacks the Windows native file/ACL provider and AppContainer equivalent; implement and qualify equivalent boundaries |
| Scoped identities | `src/execution/account-manager.cjs`, `WorkerAccounts.cs` | Linux isolated execution and optional dedicated UID/provider require explicit grants, ownership checks and lifecycle management |
| Git workspaces and helpers | `src/repositories/git.cjs` | Native supervision currently routes only on Windows; include Linux Git, descendants, cancellation, bounded output and uncertain outcomes |
| Startup and watchdog | `src/lifecycle/service.cjs`, `LifecycleSupervisor.cs`, `scripts/build-supervisor.cjs` | Windows Scheduled Task/Framework monitor has no Linux counterpart; add user-service lifecycle and distinguish session startup from boot service |
| App packaging | `package.json`, `scripts/build-app-release.ps1`, `scripts/package-alpha.cjs` | Remove developer-machine paths, generate platform releases, select native artifacts and Linux dependencies; produce real Linux packages |
| Paths and launchers | `Start-Inferint*.ps1`, `.cmd`, deployment setup | Add Linux launch/desktop entry; define data/config/cache/log paths, executable permissions and upgrade migration |
| Protected storage | `src/runtime/vault.cjs`, `src/main.cjs`, `src/deployment/setup.cjs` | Existing asset vault rejects `basic_text`; audit every other credential caller and unify backend validation, locked/unavailable states and recovery |
| Speech synthesis | `SpeechHost.cs`, `MagpieHost.cs`, `scripts/build-speech.cjs` | Windows DLL names/loader calls and Framework build; Linux ABI/library resolution and verified engines must be supplied |
| Media process supervision | `SpeechSupervisor.cs`, `SpeechParent.cs`, `src/vision/native.cjs` | Windows Job Object servers need Linux descendant ownership, controller-death cleanup and streaming protocol compatibility |
| Speech defaults and conversation | `src/speech/deployment.cjs`, `native.cjs`, `resident-workers.cjs` | Target-aware Linux STT/TTS bundles; same default availability, voices/sample, hands-free turns, interruption and audio-device recovery |
| Vision and OCR | `src/vision/launch.cjs`, `compute.cjs`, `scripts/build-vision.cjs` | Linux supervisor/engine assets and CPU baseline; backend selection currently has explicit CPU/CUDA assumptions |
| Motion, camera, video/audio | `src/cowork/motion.cjs`, `motion-assets.cjs`, `speech-source.cjs` | Qualify browser/WASM assets, codecs, capture permissions, timestamps and media-worker cleanup on real Linux Electron |
| Embeddings and project memory | `src/memory/qwen-server.cjs`, `qwen-model.json` | Current verified Qwen runtime requires `llama-server.exe` and pinned DLLs; add Linux executable/shared-library manifests and resource control |
| Avatars and image generation | `src/sprite/local-assets.cjs`, `generators/klein.cjs`, `display-window.cjs` | `sd-cli.exe` and PowerShell Vulkan inventory must be replaced by platform artifacts/probes; qualify all three display modes and generation/resume |
| Desktop co-work | `src/cowork/pc.cjs`, `DesktopHost.cs`, `scripts/build-desktop.cjs` | Windows UI Automation is not a Linux desktop provider; add portal/session-aware capture/input and accessibility semantics |
| Browser co-work and web assistance | `src/web`, `src/cowork`, Chromium sessions | Shared logic still needs packaged Linux browser, consent, download, CAPTCHA handoff/resume and session persistence evidence |
| Notifications and tray | `src/main.cjs`, `src/lifecycle/desktop.cjs` | Linux desktop activation/profile routing, tray absence, notification delivery/clicks and recovery after UI exit |
| Server discovery and ownership | `src/platform.cjs`, `managed-runner-process.cjs`, runner adapters | Linux probes exist; qualify process identity, listener ancestry, permissions, service-owned servers, wrappers and owned restart per family |
| Optimization and hardware | `src/optimization`, `src/platform.cjs`, backend compatibility | CPU/GPU/driver inventory, shared memory, safe headroom, backend-specific controls and performance evidence must be native on Linux |
| Configured deployment | `src/deployment/contract.cjs`, `capture.cjs`, adapters and setup | Real manifest/install path remains Windows-only; existing portable tests explicitly simulate Windows targets, not Linux installation |
| Backup and portable restore | `src/backup`, `src/portable`, `src/sessions/native-slots.cjs` | Key rebinding, OS-specific artifacts, permissions, paths, conversations/projects/avatars and compatible KV restoration need destination checks |
| Remote portal and Tailscale | `src/remote/portal.cjs`, `tailscale.cjs`, portal client | Linux CLI lookup exists; qualify real HTTPS tunnel, complete chat modalities, files, mobile browsers and session ownership |
| Maintenance and release assurance | `src/availability`, `src/automations`, release checks, support matrix | Same repair/schedule/cancellation flows, signed/hash-verified artifacts, rollback, uninstall and honest native coverage ledger |

Documents/Office use bounded JavaScript extraction in `src/chat/office.cjs`;
do not add a Microsoft Office dependency to solve a nonexistent Linux blocker.
Likewise retain shared chat, adapters, project specs, workflow/skill definitions
and conversation schemas unless a concrete platform difference requires change.

## 3. Audit pass two: user journeys and missing connections

Each journey below needs a Windows and a native Linux receipt, not just an API
unit test. Negative outcomes, cancellation and restart are part of acceptance.

| Journey | Connections and failure cases checked in this pass |
| --- | --- |
| Install -> first chat | Fresh unprivileged install, Chromium sandbox, desktop entry, keyring setup, profile location, default assets, resource admission, discover server, model selection, complete response |
| Discover -> optimize -> apply | Native process/port identity, launch selection, context/tokenizer evidence, TTFT/prefill/decode measurement, staged settings, verified restart/readback, rollback after failed startup |
| Main composer -> specialist workflow | Files/PDF/Office, image, camera/screen, STT/TTS, code/co-work, appropriate existing default route, same-thread evidence, saved attachments and reopening |
| Voice without push-to-talk | Voice list/sample, microphone permission, two automatic turns, speaker/headphone echo behavior, interruption, device removal, suspend/resume and remote-client ownership |
| Coding -> verification -> review | Native Linux file boundaries, isolated dependencies, Git operations, network denial, protected verifiers, milestone/evidence state, queued tools, cancellation and uncertain side effects |
| Memory -> project recall -> restart | Notebook scope, vector model startup, encrypted cache, dirty-file updates, no cross-project retrieval, missing keys and no fabricated recall after restore |
| Desktop observation -> action | Portal consent, accessibility access, selected target identity, stale screenshot/control rejection, multi-monitor/DPI coordinates, closed/replaced windows, session lock and revoked access |
| Avatar generation -> restore chat | Preset/static/sheet import, verified Linux generation backend, graceful conflicting-model unload, cancellation, sheet validation, main-model reload, context/conversation recovery, all display modes |
| Crash -> watchdog -> recover | Kill UI/core/worker/server separately, detached descendants, duplicate writers, partial output, uncertain tools, retry limits and explicit restored/rebuilt/interrupted states |
| Startup before login -> remote use | Systemd user manager versus desktop session, locked secret store, display/audio availability, credential unlock policy, headless operation and deliberate model-runner launch |
| Browser block -> human -> resume | Real page handoff, authenticated user-only continuation, challenge completion evidence, expired login, resumed task budget and preserved research history |
| Portal -> desktop takeover | Tailscale/Funnel HTTPS, iOS Safari/Android Chrome, uploads/downloads, spoken answers, vision/coding/web/co-work tools, disconnect/reconnect, stale grants and no remote model-administration exposure |
| Export -> five PCs/offices | Models, skills/workflows, prompts, projects, durable state, target OS binaries, permissions, new machine identity, credentials, target hardware adaptation and verifiable completeness |
| Upgrade/repair/uninstall | Side-by-side releases, verified assets, process ownership, interrupted installation, low disk, key/database backups, rollback, owned service cleanup and preservation of user data |

Second-pass additions that a worker/build audit alone would miss:

1. Linux Git currently bypasses the native command supervision path.
2. Valid JavaScript speech/vision/memory services do not supply Linux model
   engines, supervisors or binary dependency closure.
3. A boot service cannot assume an unlocked desktop keyring or a graphical/audio
   session. Repeated restart attempts do not solve either prerequisite.
4. Wayland needs a consent/session model, not simulated global window enumeration.
5. Linux Node file operations and cgroup limits do not equal Windows native file
   leasing or filesystem/network isolation.
6. Cross-OS deployment must resolve verified target artifacts and rebuild context;
   copying a Windows executable, protected credential or KV blob is not migration.
7. Executable/library symlinks, executable bits, case collisions and loader ABI
   dependencies need separate policies from untrusted project-file links.
8. A missing tray, lock/suspend, expired portal grant or disconnected mobile client
   must not leave hidden recording, model work or uncontrolled input running.
9. Resource semantics need their own contract: Linux `TasksMax` counts threads
   and includes helper overhead, while Windows Job Object process limits differ.
   Test multithreaded Node/Python workloads and expose truthful native budgets;
   do not label these different limits as identical process-count settings.

The current 22 Linux skips were also counted by behavior:

| Skipped Windows checks | Count | Linux evidence required |
| --- | --- | --- |
| Native worker tests | 13 | Existing Linux parity covers basic execution/limits/cleanup; add secure files, identity, IPC denial and long-path equivalents in P3/P4 |
| Isolated executor tests | 3 | Real isolated coding, network denial, instruction-only skills and validated patch return in P4 |
| Native settings process tests | 2 | Owned Linux Strata/generic child restart, native readback and failed-start rollback in P7 |
| Settings runtime ownership tests | 2 | Linux PID/start-time/listener evidence, model mismatch and foreign-process rejection in P7 |
| Native project batch reader | 1 | Linux descriptor-relative indexing with exclusions and bounds in P4 |
| Alpha launcher lifecycle test | 1 | Linux launcher stops safely before creating data if no UI has rendered, in P1/P9 |

Do not require literal Windows SID/Job Object/AppContainer implementations on
Linux. Require the corresponding guarantee and real native evidence. Portable
transaction tests simulating Windows targets are useful but do not fill these
Linux-native evidence requirements.

## 4. Architecture: share behavior, implement OS boundaries

Use small providers alongside the existing modules; do not replace the entire
main process, adapter system, composer or project engine with a new framework.

- **Target/runtime resolver:** resolve OS, architecture, libc/ABI, engine version,
  compute backend and pinned dependency files. Distinguish model assets from
  executables. Detect PE/ELF target mismatch before launch. Preserve audited
  bundle-relative library links and executable modes; reject escaping links.
- **Process supervision:** preserve the existing `harbor.*` command request and
  receipt bytes. Add an explicitly versioned interactive-launch operation or
  separate control channel for speech/vision/server workers. Their raw stdin,
  stdout, audio and status protocols cannot be mixed with supervisor metadata.
  Reuse resource, ownership, PID/start-time and cleanup policies for Git and
  background helpers as well as ordinary coding commands.
- **Filesystem/security providers:** retain Windows providers. Add a Linux
  descriptor-relative file provider and an actual isolated execution provider
  using qualified namespace/sandbox mechanisms, with cgroups for resources.
  Benchmark bubblewrap-based isolation first; it is a mechanism, not a complete
  policy. Define mounts, writable scope, networking, inherited FDs, IPC, proc,
  signals, environment and privilege restrictions explicitly.
  Include durable write/rename and parent-directory synchronization semantics
  and crash receipts. Detect read-only/noexec layouts and select an explicitly
  approved writable/executable runtime location instead of bypassing mount policy.
- **Identity provider:** preserve optional separate-identity semantics using a
  dedicated UID and narrowly scoped OS authorization where required. Any privileged
  broker must have a tiny reviewed operation set; models never receive sudo or
  administrator credentials. No automatic account creation from tool requests.
- **Secret provider:** centralize all stored credentials and asset keys, including
  main/setup paths, behind validated native storage. Refuse `basic_text`, handle
  locked/unavailable storage without replacing keys, and support audited rekeying.
- **Lifecycle provider:** keep Windows behavior; add Linux owned systemd units,
  bounded restart, pause/quit, truthful status and removal. Separate headless
  core/portal work from desktop-session functions where boot-before-login is
  required. UI permissions do not transfer to a service identity automatically.
- **Desktop provider:** retain the current observe/select/act safety model with
  opaque identities. Linux Wayland selection starts with the system portal;
  accessibility uses an AT-SPI provider where the target application supports it.
  Qualify X11 separately. Probe supported portal versions and methods; do not
  silently switch to unrestricted input injection when a grant is denied.
- **Deployment provider:** retain the source OS/ABI and semantic component roles,
  then resolve target-specific runtimes. Same-OS offline reproduction precedes
  cross-OS migration. Missing target artifacts block completion or require an
  explicit reviewed change. External servers remain connections unless owned.
- **Paths and shell integration:** shared profile/path helpers with explicit XDG
  locations, launch/desktop entries and notification activation. Preserve existing
  profiles and prose verbatim. Keep visible Stop/Quit controls without a tray.

Do not weaken sandboxing, credential storage or ownership checks to make an OS
look supported. Unsupported facilities remain explicit until their provider and
acceptance evidence exist. Native capability status distinguishes detected,
installed, permitted, controllable and verified.

## 5. Ordered milestones with concrete completion gates

### P0 — Freeze the parity contract and test lanes

- Turn this inventory into requirement IDs with Windows/Linux provider, status,
  evidence type and native test for every user-visible feature. Audit all 22 Linux
  skips individually; map each behavior to a Linux test or an explicit exception.
- Pin reference machines and CPU baseline workloads. Run early feasibility spikes
  for Wayland control, isolated coding, and boot/keyring behavior before promising
  release dates. Spike results must include a real grant denial/revocation.
- Set release/runtime policy. The requested .NET 8 port remains the qualified
  baseline; Microsoft records its support ending on 2026-11-10. Recommend an
  explicit .NET 10 LTS migration decision before broader distribution, retaining
  the golden IPC tests. Do not silently retarget the worker during planning.
- Verify the pinned Electron 45 storage API and upgrade policy. Current Electron
  documentation marks synchronous safeStorage APIs for removal in 46; isolate
  these calls before any future Electron upgrade.
- **Done:** accepted capability/evidence ledger, environment manifest and short
  feasibility reports; no unowned or untestable parity requirement.

### P1 — Reproducible Linux release and native asset foundation

- Establish Windows/Linux CI gates now; extend them with each later provider,
  rather than waiting until final qualification to discover platform regressions.
- Remove `E:/...` cache/Electron paths; isolate build tools and current release
  scripts from historical developer scripts. Build on clean Windows/Linux hosts.
- Produce a Linux `.deb` and portable distribution, then an AppImage once its
  FUSE/sandbox requirements pass. Add `.desktop` entry/icons/launch script,
  executable modes, dependency checks and separate per-target artifacts.
- Keep Chromium sandboxing enabled; do not solve launch errors with `--no-sandbox`.
- Add target-aware native bundle manifests and reproducible build/download pins,
  dependency/ABI checks, notices and license review for redistributed runtimes.
- **Done:** install/launch/update/remove on a clean native Linux desktop outside
  the checkout, without developer caches, global .NET or Windows binaries.

### P2 — Secure profile, credentials and daily desktop use

- XDG/profile layout, migrations, file dialogs, paths with spaces/Unicode, clipboard,
  notifications and profile-bound activation; usable status without a tray.
- Central secret provider across asset vault, connections, backup and deployment.
  Test GNOME keyring and KWallet, locked/missing stores, password changes, restore
  and authentication failure without plaintext substitution or data loss.
- **Done:** fresh user completes text/file/PDF/Office chat, closes/reopens and
  updates the app with preserved state and protected secrets on both OSes.

### P3 — Owned processes, watchdog and startup

Engineering implementation and remaining acceptance: [P3 checkpoint](../PARITY_P3.md).
P3 is partial until headless-core and native desktop/boot acceptance are complete.

- Interactive helper supervision and Linux Git supervision with confirmed
  descendant cleanup; finite cancellation/deadline behavior and exact protocols.
- Linux user units with explicit enable/disable/remove, executable/profile pins,
  retry exhaustion and separately authorized related inference-server launch.
- Support login startup first; implement real boot-before-login behavior through
  an unprivileged core with an explicit secret-unlock policy. A locked keyring
  must produce a stable waiting state, not a restart storm or unsecured fallback.
  The existing Windows monitor is session-oriented too: if pre-login operation
  is a release requirement, the shared headless core and corresponding Windows
  boot provider also need qualification. Do not treat that Windows guarantee as
  already established.
- **Done:** native fault-injection tests cover UI/core/helper/server crashes and
  duplicate startup; a separately authorized physical boot/logoff test proves
  the advertised startup mode. Do not reboot the user's PC during planning.

### P4 — Coding security and identity parity

- Linux scoped filesystem operations with descriptor-relative paths, ownership
  checks, no link/race escapes, protected verifiers and mutation receipts.
- Isolated coding with denied network/host secrets, explicit dependencies,
  bounded resources and process-tree cleanup; optional dedicated identity with
  native confirmation and safe grant/revoke/remove behavior.
- Git, hooks, filters, skill imports and helper commands remain inside their
  approved boundaries. Canonicalize selected executable links with approval/hash
  binding; do not blanket-allow project symlinks to accommodate Linux packages.
- **Done:** equivalent malicious-fixture tests on both OSes: filesystem and
  network escapes, inherited sockets, privilege attempts, changed binaries,
  races, descendants, cancellation, stale approvals and uncertain writes.

### P5 — Default models and every composer modality

- Supply Linux CPU bundles for STT, default TTS/voices, vision/OCR, embeddings and
  optional image generation; port or replace their native wrappers behind the
  current protocols. Retain Windows implementations until replacements qualify.
- Integrate resident STT/TTS/vision routes, motion/video/audio, reference-driven
  avatars and GPU selection with the existing model-resource coordinator.
- Preserve shipped model identity and stable model/voice references where the
  upstream runtime supports them. An incompatible voice/model needs an explicit
  reviewed replacement and sample; never silently reuse another engine's speaker ID.
- Qualify CUDA and Vulkan per engine, not through one global 'GPU supported'
  flag. Shared-memory devices must not count RAM and GPU capacity twice.
- **Done:** real local main-chat tests exercise each modality, voice samples,
  two hands-free turns/interruption, source provenance, cancellation, device
  removal and restart. Embedding recall survives restart. Avatar generation
  unloads conflicts, validates output and restores the main model/context.

### P6 — Desktop co-work and graphical integrations

- Wayland portal/PipeWire selection, negotiated input grants and accessibility;
  separate X11 provider. Browser co-work stays shared and independently tested.
- Handle scaling/multiple monitors, selected-window identity, stale observations,
  focus changes, application exit, screen lock, suspend and revoked permission.
- Qualify microphone/camera/screen/audio routing and all avatar display modes:
  prompt-side frame, resizable/upscaled window, and aspect-preserving background.
- **Done:** native Windows and GNOME Wayland workflows complete against named
  test applications, with explicit permissions and safety checks. X11/KDE lanes
  receive separate evidence before broader claims. Missing accessibility is not
  misrepresented as full semantic control of every application.

### P7 — Inference discovery, control and measured optimization

- Qualify native Linux listeners, process identity, owned launch/restart, API/CLI
  configuration, readback and rollback for shared server families. Existing
  upstream schemas and adapters remain the source of setting semantics.
- At least three shared inference servers and three models including dense and
  MoE; start with llama.cpp, Ollama and LM Studio if the pinned upstream releases
  supply the needed Linux features. Qualify Strata and other families separately.
- Measure decode, TTFT, prefill and context sizing; test offload, KV formats,
  speculative/MTP and context-extension techniques only where supported.
  Use incremental resource admission, runtime logs, saved environment fingerprints
  and recovery evidence. Do not induce host OOM to discover limits.
- **Done:** real cross-OS result matrix with exact builds/model hashes, preserved
  quality/checks, readback, failed-start rollback and no ownership adoption of
  externally managed services. Do not equate field staging with runtime control.

### P8 — Remote access, backup and configured redeployment

- Real Linux Tailscale setup/ownership, authenticated HTTPS portal, complete
  composer workflows, scoped files and desktop takeover. Qualify iOS Safari and
  Android Chrome; do not promise background browser recording that OS policy
  forbids. Keep model administration desktop-only.
- Same-OS Linux export/setup for five isolated target instances, including native
  engines, model assets, workflows, skills, prompts, projects, avatars and state.
- Cross-OS recipe-based migration with verified target binaries, fresh machine
  identities, destination credentials/permissions and resource adaptation. Online
  resolution requires approved pinned sources; offline mode requires bundled
  target artifacts. Never transfer Tailscale device identity by copying secrets.
- Restore compatible native KV only with ABI/model/runtime evidence; otherwise
  rebuild context and report it. Check case collisions, executable bits, loader
  dependencies, interrupted transfers, disk budgets and rollback.
- **Done:** destination workflows reproduce with an explicit completeness report;
  backup/restore, failed verification, cancellation, upgrade and rollback pass.

### P9 — Independent native acceptance and release gate

- CI: common tests on both OSes; platform-native equivalents for protected files,
  isolation, lifecycle, real helper protocols and controlled process failures.
- Native graphical machines: packaged setup, keyring, permissions, physical
  microphone/speaker/camera, capture/control, inference and GPU lanes. WSL and
  Xvfb may supplement but cannot replace hardware/desktop evidence.
- End-to-end combinations: offline launch, poor resources/low disk, locked
  credentials, revoked portal grants, disconnect/reconnect, power/session changes,
  failed engine start, partial tool results and unattended scheduled work.
- Existing Windows acceptance must remain green throughout. Mark evidence as
  source, simulated, packaged or physical/native; comparable behavior matters
  more than identical test counts. Every supported requirement needs evidence.
- **Done:** no unresolved critical parity/security requirement, published feature
  and hardware matrix matches delivered artifacts, and independent clean-machine
  acceptance succeeds. Promote only reviewed artifacts; this plan does not update
  production, enable services, publish tunnels or authorize a reboot.

## 6. Sequencing and scope control

P0 first. P1/P2 establish the install and secret foundations; P3 establishes safe
background ownership. P4 and P5 then enable coding and native modalities; P6 and
P7 validate desktop/server behavior; P8 integrates remote use and reproduction;
P9 is the release gate. Investigate the P3/P4/P6 risks during P0 rather than
discovering an infeasible desktop or service promise at the end.

Review after each milestone. Publish usable Linux stages truthfully, but do not
label a partial stage 'equal support'. Do not bundle unrelated model/agent
features, add messaging channels, rewrite the adapter framework or replace all
historical qualification scripts. Keep existing protocols and durable data
schemas unless a versioned migration is necessary and tested.

First implementation slice: P0 acceptance ledger plus P1 portable build/runtime
resolution, with a genuine packaged Linux first-launch check. The highest-risk
feasibility spikes run before that slice can be called a credible parity path.
Do not give a precise schedule/line-count estimate before those spikes; desktop
automation, native security and pre-login credential handling determine the
critical path, not the already completed worker compile.

## 7. Primary documentation consulted

- [Electron Linux targets](https://www.electron.build/v26/docs/linux/) and
  [AppImage packaging](https://www.electron.build/v26/docs/appimage/): packaging
  formats are available; native dependency and sandbox qualification remains ours.
- [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage):
  Linux secret-store behavior, insecure fallback identification and API lifecycle.
- [Electron desktop capture](https://www.electronjs.org/docs/latest/api/desktop-capturer):
  PipeWire selection differs from Windows source enumeration.
- [XDG RemoteDesktop portal](https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.RemoteDesktop.html):
  consent/session lifecycle, negotiated devices, capture integration and input APIs.
- [systemd loginctl](https://freedesktop.org/software/systemd/man/latest/loginctl.html):
  user lingering permits a user manager before login; it does not create a desktop
  session or unlock an application's protected credentials.
- [bubblewrap upstream](https://github.com/containers/bubblewrap): sandbox mechanism
  to evaluate with an explicit application policy and distribution constraints.
- [.NET lifecycle policy](https://dotnet.microsoft.com/en-us/platform/support/policy/dotnet-core):
  .NET 8 end of support and the supported LTS decision for a future release.

Latest upstream documentation is planning evidence, not proof that a method exists
in every pinned binary. Recheck API versions, Linux distributions, engine releases
and redistribution licenses when implementing each milestone.
