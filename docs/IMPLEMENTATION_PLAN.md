# Inferint improvement plan

Status: implementation requested. Application changes are authorized; worker-account creation remains an explicit opt-in action inside Inferint with operating-system approval.

Baseline: Inferint 0.16.0, 181 passing automated tests, packaged setup/continuation tests, and a deterministic eleven-request full-app coding fixture. These demonstrate harness behavior, not broad model quality or multi-hour reliability.

## Outcome

Make coding entry understandable, configuration practical, execution boundaries enforceable, progress measurable, and long runs recoverable. Preserve the existing portable conversation plus optional native-cache design. Model proposals never grant permissions or establish completion by themselves.

Default execution identity is the signed-in user with normal, unelevated permissions; installation elevation is not a runtime grant. Creating a scoped worker account is optional, recommended in settings, and never automatic during installation, discovery or first launch. Identity selection and isolation are separate controls.

Keep two explicitly named execution modes: **Approved commands on this computer** and **Isolated worker**, when a provider is installed and certified. A working directory, Git worktree, command allowlist, Job Object, or read-only tool API alone must never be presented as complete filesystem/network isolation. A failed isolation launch must not downgrade into host execution automatically.

## Delivery sequence

| Milestone | Deliverable | Depends on | Release gate |
| --- | --- | --- | --- |
| 0 | Execution/permission contracts and regression fixtures | 0.16.0 | Current flows preserved; authority boundaries documented |
| 1 | Routing visibility and recoverable setup | 0 | Clear route and reason before side effects; explicit overrides |
| 2 | Command editor and bounded project discovery | 0–1 | No handwritten JSON required; discovery executes no repo code |
| 3 | Typed progress, verification and recovery evidence | 0 | Unsupported completion/loop claims cannot bypass host checks |
| 4a | Worker protocol and stronger process supervision | 0, 2 | Processes and cancellation belong to a durable run identity |
| 4b | Optional dedicated-account setup and execution | 4a | Explicit in-app review, OS approval, identity/permission and revocation tests |
| 4c | One certified isolation provider | 4a–4b, provider spike | Filesystem/network/resource containment tests pass |
| 5 | Restore/rollback, storage management and endurance testing | 1–4 | Fault-injection and real-model benchmark reports pass declared gates |

Deliver small changes within each milestone. Run provider investigation in the design stage so it does not force a late rewrite of the command editor or evidence format. Do not assign calendar dates until that investigation resolves platform prerequisites and compatibility.

## Milestone 0 — shared contracts

Write a short architecture decision record and test matrix before changing the run loop:

- Define a run identity separate from task and conversation IDs, plus attempt IDs, operation IDs, workspace revision and execution-policy revision.
- Define an immutable local permission profile: workspace/staging roots, command recipes, environment-variable allowlist, network policy, resource limits, provider and approved capabilities. Bind it to a host and conversation. Imported transcripts/bundles must not recreate it.
- Separate policy checks, process execution and observation recording from the expanding main-process IPC file. The model may request an operation; the host broker validates it before execution.
- Retain explicit pending states for operations whose effects are unknown. Use versioned result envelopes for started, running, exited, cancellation requested, termination confirmed and outcome unknown.
- Define proposed schema migrations and startup recovery. Preserve old state files and checkpoints; old conversations must open without approving or running anything.

Likely code boundaries: `src/main.cjs`, `src/tasks/service.cjs`, `src/tasks/executor.cjs`, `src/tasks/workspace.cjs`; new execution-policy, run-journal and worker-protocol modules.

Gate: contract tests demonstrate that stale requests, restored IDs, model messages and failed migrations cannot acquire command authority or replay an unresolved write.

## Milestone 1 — visible routing and setup

1. Show the intended route beside the composer: Chat, Coding, or Coding setup required, with a short reason and a one-click override. Preserve the selected mode and draft per conversation.
2. Add a route state between detection and execution. High-confidence explicit Coding requests can use existing approval; ambiguous Auto decisions require a route choice before side effects. Keep this choice distinct from permission approval.
3. Keep a visible pending-request card with the exact request, current setup step, and Continue/Edit/Discard controls. Navigation, cancellation, reconnect and restart must not lose it or submit it twice.
4. Make task definition, workspace selection, command checks and run start one coherent setup flow with visible progress. Editing an older completed task must preserve its historical evidence and distinguish a new goal from a follow-up.
5. Track coding permissions independently of the broad advanced-features UI flag. Approving coding should not incidentally expose unrelated capabilities.
6. Expand the intent test corpus: requests for snippets, explanations, quoted instructions, negations, mixed tasks, short follow-ups and common filenames. Keep routing uncertainty visible. A later model classifier is optional and cannot bypass the broker.

Acceptance: every corpus entry has a declared expected route or an explicit ambiguity label; all side-effecting ambiguous cases stop for a route choice. Setup cancellation/restart/retry tests preserve the exact request and execute it at most once. Normal chat does not reactivate task work.

## Milestone 2 — usable command configuration

Replace the JSON textarea with fields for name, executable, arguments, working-directory policy, timeout, expected outputs and criterion bindings. Keep JSON as an advanced import/export view.

Read project metadata as bounded data: package.json, pyproject.toml, Cargo.toml, go.mod, solution/project files and repository instructions as relevant. Suggest test/build/lint recipes without invoking scripts, importing project modules, resolving executable plugins or installing dependencies during discovery. Show the source of each suggestion.

Resolve and display the executable path, argument boundaries, execution mode, network/resource policy and what code the command can execute. Check prerequisites and platform compatibility. Let the user edit and approve the concrete recipe once; setup is not permission to install tools or upgrade the environment.

Store recipe revisions with explicit scope. Re-review permission-relevant changes. In isolated mode, changing project code must not change mounts, network grants, secrets or the host broker. In host mode, make changes to approved script entry points visible rather than implying an immutable executable path makes all invoked code safe.

Acceptance: configure Node and Python fixture projects without editing JSON; missing tools produce actionable manual setup instructions; discovery makes zero repository-code executions; model-supplied executable/argument/environment substitutions are rejected.

## Milestone 3 — progress and completion evidence

Introduce typed observations: file changes, diagnostics, test outcomes, artifacts, command results and proposed findings. Tie them to the operation ID, source revision, recipe revision and relevant files. Model prose is an assertion until corroborated.

Improve progress checks beyond output novelty: compare relevant test failures and diagnostics, recognize repeated edit/revert sequences, repeated no-op patches, repeated command outcomes and alternating cycles. Polling and a long-running process remain distinct from lack of progress. New output alone must not reset recovery budgets indefinitely.

Retain exact streaming repetition detection as an independent fast guard. Add deterministic tests for legitimate repetition, structured data, different chunk boundaries and non-English text. Evaluate semantic-loop signals in observation-only mode first; ambiguous similarity should trigger diagnosis rather than immediately kill a legitimate run. Explicit policy and hard budgets remain the stop mechanism.

Represent recovery attempts as structured records: failure signature, hypothesis, diagnostic, changed strategy and observed outcome. Permit bounded read-only diagnostics before asking the user. Never retry an unknown write merely because a new model response requests it. Questions must state what is missing and what decision would unblock work.

Make completion reports evidence-first: criteria, exact checks, artifacts/diff, source fingerprint, unverified requirements and exit status. Distinguish a generic command exiting zero, structured tests passing, manual acceptance and an independent holdout check. Bind all acceptance evidence to the final source/policy revision and invalidate it after relevant changes. Protect the integrity of host-controlled verification; a model must not satisfy a gate simply by editing the gate to always pass.

Acceptance: fixtures for semantic no-op activity, test tampering, stale checks, partial checks and repeated strategy changes cannot reach verified completion. A failing test, missing required artifact or changed source blocks completion. Benign code/table repetition and legitimate polling meet declared false-interruption targets on a labeled corpus; publish the corpus size and observed results.

## Milestone 4 — supervised and isolated workers

### 4a. Process supervision

Move command execution behind a versioned worker protocol. The host retains inference credentials, permissions, task state and final patch application. Workers receive only their project snapshot, explicit environment and approved operation.

For native Windows supervision, evaluate a small audited launcher that creates a process suspended, assigns it to a Job Object with appropriate limits and termination policy, then resumes it. Test nested jobs, child processes, breakaway attempts and launcher crashes. Job Objects improve supervision; they are not the filesystem/network boundary.

Start with sanitized environment inheritance, bounded logs, durable run/operation correlation, cancellation acknowledgements and resource accounting. Never recover ownership from a PID alone. If containment or termination is uncertain, record that explicitly and preserve pending work.

### 4b. Optional dedicated worker identity

Expose **Settings → Coding → Worker identity**. Default to **Current user (normal permissions)**. Recommend **Create scoped worker account** without creating an account, blocking normal use or requesting elevation merely because the page is opened.

The user-initiated wizard previews the exact account, project/staging folders, read/write rights, tooling access, runtime identity and network limitations. Only its final approval invokes a narrowly scoped provisioning helper through the OS authorization mechanism. The helper may create a Inferint-owned non-administrator identity, grant the reviewed access, configure the supported worker launch mechanism, rotate credentials, revoke grants and remove that owned identity. It must not expose a general elevated shell or execute model-provided commands as administrator/root.

Keep the UI/controller under the user account and coding processes under the selected worker identity. Use OS-protected credential/service mechanisms; never put passwords in model context, command-line arguments, logs, session bundles or repository files. No administrator/sudo membership or inherited user secrets for the worker. Capture SID/UID and ownership records to prevent username collisions, deletion of unrelated accounts or identity-reuse errors. Validate setup and runtime identities rather than inheriting the installer's elevated token. An elevated app launch must not silently turn ordinary tasks into elevated workers.

Effective permissions need inspection: default groups, inherited ACLs and world-readable data can grant more than the explicit project permission list. Show that distinction in the review. Account separation alone does not establish network isolation. Pair it with independently validated process/resource/network controls, or label the narrower account-separation capability honestly.

Provide in-app inspection, permission modification, credential rotation, disable/revoke and removal. Stop or reconcile owned runs before revocation; preserve external files and grants Inferint does not own. On Linux evaluate a dedicated service user and supported service-manager/authorization integration; on Windows evaluate supported credential/service launch mechanisms. The logon method must match configured logon rights. Do not promise a blanket deny-interactive policy alongside a launch API that requires local logon permission.

Gate: no user creation without explicit wizard approval; no installer elevation carried into task execution; commands run under the expected SID/UID; worker cannot alter broker policy or retrieve controller credentials; denied actions fail at the OS boundary; cancelled/failed setup rolls back owned changes; revocation prevents new runs; another account with the same name is not adopted or deleted; imported bundles never recreate identity authority. A selected dedicated identity that fails must not silently fall back to the current user.

### 4c. Isolation-provider spike and implementation

Evaluate AppContainer for native-tool compatibility, Windows Sandbox for a disposable Windows environment, and a VM-backed container worker for Linux-compatible projects where prerequisites already exist. Selection depends on the user's Windows capabilities, toolchain and required project semantics; no provider is pre-approved by this plan.

Compare startup cost, CLI/headless control, Node/Python/.NET/native-build compatibility, filesystem/ACL behavior, network denial, environment and credential isolation, resource limits, cancellation, logs, persistence, artifact export and cleanup. Record unsupported configurations. Do not automatically install or enable virtualization/container components.

Proposed isolated-worker policy: deny outbound network by default, do not inherit host credentials or the container-management socket, keep inference on the host, use disposable writable project storage, and expose only a controlled input/output channel. Do not assume container defaults enforce these requirements. A writable host project mount gives the worker authority over that mount and must not be called disposable isolation.

Return patches/artifacts through an untrusted-output boundary. The host validates paths, links, file sizes, expected source hashes and allowed changes before applying them, with pre-apply checkpoints. Test inside the worker and reconcile native-host compatibility where required. Network access needed for dependencies must be a separate explicit policy; prefer pre-provisioned images/caches and reviewed acquisition workflows.

Acceptance: adversarial fixtures cannot read host canary secrets, write outside designated exchange areas, contact forbidden network endpoints, acquire host runtime control, outlive the run unexpectedly, or exceed enforced quotas. Repeat with descendants, path variants and malformed patches. An unavailable or failing provider blocks isolated execution without falling back to host mode. Certification applies to the tested provider/configuration, not all containers.

## Milestone 5 — recovery and long-run qualification

- Add checkpoint inspection, source diffs and restore previews. Refuse restoration over external changes unless reviewed; preserve the external bytes. Consider optional Git worktrees for repository organization, while retaining checkpoints for non-Git projects. Worktrees are not security isolation.
- Add process/run reconciliation on restart without blind command replay. Show evidence for completed, not executed and outcome unknown. Restarting the app is not evidence that a command stopped.
- Add disk quotas, protected named checkpoints, retention policy, orphan detection and reviewed cleanup. Check that no active run or referenced checkpoint is collected. Fail safely on full disk and interrupted writes.
- Build a controlled benchmark corpus of coding tasks with independent acceptance checks, fresh workspaces and reproducible dependencies. Include failed tests, flaky commands, tool errors, model disconnects, output loops, exhausted context, cancellation and restarts.
- Test several representative tool-capable models; record exact model/runtime/settings. Count success only when holdout checks pass, not when the model declares success.
- Stage endurance runs at 15 minutes, 1 hour, then 4 hours. Extend the current two-hour UI limit only as an explicit policy change for that test tier. Measure time to valid completion, false completion, loop false positives/misses, recovery success, required user interventions, resource growth, disk growth and containment failures.

Release gates: zero observed false completion on the declared benchmark and zero containment failures in the certified adversarial suite; all crash-recovery cases preserve authoritative records; no unresolved operation is silently replayed; no growing unowned process population; resource/storage growth stays within configured limits. Finite test success is evidence, not proof that all failures are impossible. Publish failures and unsupported cases alongside successes.

## Rollout and rollback

Ship routing and configuration improvements first behind migration-safe UI changes. Keep new progress classifiers in observation-only mode until calibrated. Introduce isolated workers as an explicit beta mode, while labeling legacy host execution honestly. Do not silently change the active inference server, model, drivers, selected storage drive or approved command policy.

Back up affected state and retain the current build. Roll back code independently of user workspace changes. Restore workspace bytes only through a conflict-aware checkpoint operation. Permission/profile migrations must fail closed without making saved conversations unreadable.

## Source notes

Primary documentation checked when preparing this plan:

- Microsoft Job Objects: process grouping, child-process behavior, resource limits and termination. https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects
- Microsoft AppContainer: resource and credential isolation. https://learn.microsoft.com/en-us/windows/win32/secauthz/appcontainer-isolation
- Microsoft Windows Sandbox configuration: networking and mapped-folder settings; defaults must be reviewed. https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/windows-sandbox-configure-using-wsb-file
- Docker resource constraints: limits require explicit configuration. https://docs.docker.com/engine/containers/resource_constraints/
- Docker bind mounts: exposing host paths changes the worker's effective authority. https://docs.docker.com/engine/storage/bind-mounts/

The proposed broker/worker architecture, delivery order, evidence format and release gates are design recommendations, not capabilities guaranteed by those sources.
