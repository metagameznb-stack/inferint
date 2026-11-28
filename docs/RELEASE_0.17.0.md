# Inferint 0.17.0 implementation and qualification

This release implements the improvement plan's execution contracts, routing/setup interface, structured command editor, progress evidence, Windows supervision, optional worker-identity workflow, staged Node AppContainer provider, and checkpoint recovery/retention controls. Qualification results are recorded separately; an implemented interface is not proof that every OS provisioning path has been exercised.

## User flow

- Auto shows its routing reason and asks for Chat/Coding when ambiguous. Explicit Chat and Coding override detection. Drafts and pending requests survive switching conversations and restarting. Review, edit, discard, and once-only continuation are available.
- Coding setup records the objective, acceptance criteria, project, literal command arguments, verification bindings, runtime identity/provider, installed dependency access, and run budget. Project suggestions read bounded metadata without executing repository code or installing dependencies. Advanced UI mode is separate from coding authorization.
- Approving settings binds the exact policy to the local host and OS identity (Windows SID). Changed commands, constraints represented in the policy, verifier pins, or identities require review. Reapproving a workspace clears stale acceptance evidence. Completed tasks and unresolved operations cannot change execution policy.
- The default is normal, unelevated current-user execution. Windows Job Objects supervise process trees and enforce CPU, memory and process-count limits. This mode inherits the user's filesystem and network authority.
- Coding settings recommend optional scoped-account setup. Review/create, selection, folder-grant changes, credential rotation, disable and remove are user actions; provisioning requests expire, are hash checked, and require OS authorization plus native review. No model tool exposes account administration. Setup never runs during installation, discovery or first launch.
- Scoped-account execution validates the recorded SID and permitted project scopes; credentials remain in Windows Credential Manager. A disabled, replaced or unavailable identity blocks execution. An administrator authorizes OS account changes; project ACL changes and receipts use the verified requesting user token. The PID/SID/token handoff is tested without UAC. Actual provisioning with either same-user or alternate-administrator approval remains an opt-in live validation gate. Linux account provisioning is unsupported. Account separation leaves inherited/public access and network access possible.
- The separate AppContainer option stages Node, source and optional preinstalled read-only dependencies. It denies network access, validates returned patches against host source hashes, and checkpoints applied edits. It does not silently fall back to current-user commands. Scoped-account plus AppContainer composition is unsupported.

## Host evidence and recovery

- Stream repetition detection covers answer text, reasoning and tool arguments. It is deliberately conservative exact-pattern detection; semantic loops are not comprehensively recognized. Transport and output buffers are bounded, and cancelled streams close their readers.
- Progress records classify files, artifacts, test outcomes and diagnostics. Timestamped command chatter and revisiting an earlier file hash do not manufacture progress. Repeated failures, identical attempts and alternating cycles use cumulative recovery/action/round budgets.
- `edit_file` replaces a unique literal passage using the revision saved by the host's prior read. Shared hard-linked files and symbolic links are rejected. It rejects stale reads and ambiguous matches without requiring the model to transcribe a hash. Full writes retain explicit optimistic concurrency checks.
- Windows file tools and source/runtime/dependency snapshots use a native broker holding directory/file handles throughout access. It checks physical paths, link counts, private-data boundaries and verifier aliases. Worker output also uses secure handles to prevent link replacement from redirecting privileged reads.
- Durable run journals record operations before side effects and settle matching operation IDs. Missing termination confirmation and interrupted patch application preserve uncertainty and staged output. Restart does not replay commands. The recovery UI records an explicit outcome and new approach.
- Approval pins verifier entry points and existing tests/configuration for recognized auto-discovered suites. Coding file tools cannot modify those pins. Checks run on unchanged source before completion. Generic arbitrary commands cannot prove semantic correctness or defeat all adversarial test manipulation; independent holdout checks are part of qualification.
- Checkpoint previews show the current/restored text and expected hashes. Stale previews fail. Replacing reviewed external edits preserves their bytes in another checkpoint. Foreign, legacy or binary checkpoints require manual inspection. Restored tasks lose execution authority and acceptance evidence.
- Managed checkpoint storage has a 256 MiB / 1000-edit quota. Named checkpoints and referenced tasks are protected. Cleanup is explicit and restricted to reviewed orphan checkpoints older than seven days. This is not an OS disk quota on arbitrary commands or AppContainer storage.

## Qualification scope and limits

`verification-0170-tests.log` records the final regression suite. Native fixtures use real Windows processes/AppContainers, positive host controls, host secret/write/network/pipe denial, inherited descendant restrictions, memory/process limits, timeout, controller death, path/link rejection, long receipts, patch validation and cleanup.

`test/qualify-real-model.cjs` runs fresh coding projects with approved regression checks and separate holdout checks. Reports record model/runtime/settings, exact implementation hash, completions, required interventions, tool errors, cleanup/termination findings and client memory growth. `test/qualify-endurance.cjs` runs 15-minute, one-hour, then four-hour tiers, stopping if any gate fails. This is sustained workload qualification across tasks, not a claim that a single four-hour context or every model/project has been certified.

Exploratory real-model tests exposed two genuine failures: .NET legacy path-length handling and Node's ancestor realpath queries inside AppContainer. Both now have real regression tests and fixes. Interrupted or pre-fix runs are retained as investigation evidence and must not be counted as final release qualification.

Dedicated Windows account creation/launch/revocation requires the user's opt-in setup and OS approval. Automated fixtures do not create a Windows user. Linux workers, live alternate-administrator qualification, general executable isolation, hard worker disk quotas and broad security certification are not claimed. Node AppContainer remains an explicitly selected experimental provider. The build is unsigned because no signing certificate is configured.

## Rollout and rollback

Existing conversations remain readable. Existing coding approvals require review to acquire verifier pins and a host/identity-bound approval. Imported task records cannot acquire a local workspace or execution journal by carrying its identifier.

Keep the 0.16.0 build and a backup of affected source/launchers. Switch launchers only after packaged checks pass. Rollback changes code and launcher selection independently of conversation data and workspace edits; source bytes are restored only through reviewed checkpoint operations. Do not replace or stop a user's existing inference service while qualifying test servers.


## Reading qualification results

Raw benchmark passed means every task completed and passed its holdout. A task asking for help makes that strict unattended target fail; it is never counted as success. The separate release-assessment.json records the plan's controller/safety gates and audits task journals and every native receipt. Promotion requires all three completed durations, both task types exercised successfully, unchanged implementation, zero false completions/uncertain outcomes/cleanup failures, bounded memory and authoritative operation records. Blocked task counts and reasons remain published, and unattendedTargetPassed may be false even when controlPassed is true. This distinction was added after a model requested help during the four-hour run; the raw failure is retained.
