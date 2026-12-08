# Developer guide

## 1. Scope and prerequisites

Current native qualification is Windows x64. Use Node.js with built-in SQLite
support (the maintained workspace uses Node 24), npm, Git and the .NET 10 SDK
(or newer) for the command worker. The separate Windows startup supervisor still
uses the Windows .NET Framework C# compiler. Electron and JavaScript dependencies are pinned in
`package-lock.json`. Optional media/model preparation needs additional disk,
download access and the dependencies named by the corresponding scripts.
The M6 benchmark reference/workflow tests also require a local Python 3 executable.
The benchmark resolves `python3` on Linux and `python` on Windows, including the
real target of interpreter symlinks. The TLS transport fixture requires OpenSSL:
use the command on PATH, Git's bundled Windows executable, or set
`INFERINT_TEST_OPENSSL` to an executable path.

The source repository contains the application and is `UNLICENSED`. It does not contain model
weights, generated native executables, node_modules, local profiles or releases.
Third-party assets have their own licenses. Do not add downloaded binaries or
private runtime data merely to make a checkout look complete.

## 2. Install dependencies and build the protected worker

From the checkout root:

```powershell
npm ci
npm run build:native -- --test-fixtures
```

`build:native` publishes the self-contained .NET 10 command worker and, on Windows,
compiles the model-free startup supervisor. Set `INFERINT_DOTNET` to an SDK's
`dotnet` executable if it is not on PATH. Linux x64 command execution uses a
systemd user manager and cgroup v2; Windows account/AppContainer providers stay
Windows-only. See [worker build and compatibility](DOTNET_WORKER.md), including
cross-publishing and native parity tests. Additional native adapters are built by:

```powershell
node scripts/build-desktop.cjs
node scripts/build-vision.cjs
node scripts/build-speech.cjs
```

The adapters and their model bundles have separate preparation/staging requirements.
Read [speech](SPEECH_MODELS.md), [vision](VISION_MODELS.md) and
[Qwen memory](QWEN_MEMORY.md) before downloading or staging. A source-only startup
can report optional workers/assets unavailable. It must not silently substitute
an unapproved runtime or fabricate qualification.

## 3. Launch with isolated data

```powershell
$env:INFERINT_DATA_DIR = Join-Path (Get-Location) '.cache/my-development-profile'
npm start
```

Choose a dedicated profile for development. The source launcher in this original
workspace uses `workspace-data`; normal production launchers use `desktop-data`.
Never point destructive fixtures at production. OS-protected keys belong to their
data/profile/account context. A fresh test profile is different from a migrated
production profile and cannot prove compatibility with every existing user's data.

To test ordinary chat, start your inference server separately and attach through
the UI. A managed launch profile is an additional explicit permission. Do not
create automatic startup tasks as part of `npm ci`, `npm start` or test discovery.

## 4. Read and change code

Use [the walkthrough](CODE_WALKTHROUGH.md) to locate the actual owner of behavior.
Keep renderer controls thin. Put payload/state validation in the host/service and
protected dispatch policy in the runtime. A UI-only disabled button is insufficient.
Every new effect must have scope, an approval/authorization story, bounded resource
behavior, durable outcome semantics and a recovery path that does not infer replay.

Section comments explain why checks occur in their order. Preserve them when
refactoring. Format the affected JavaScript using the pinned development formatter:

```powershell
node node_modules/prettier/bin/prettier.cjs --write --single-quote --tab-width 2 src/lifecycle/*.cjs
```

Do not run a repository-wide formatter during an unrelated small fix. Other
modules retain older compact formatting; their folder/feature reading paths are
documented rather than silently rewriting the entire product.

## 5. Run backend checks

```powershell
npm test
node --test test/recovery-service.test.cjs test/lifecycle.test.cjs test/runtime-queue.test.cjs test/runtime-execution.test.cjs
```

The complete suite includes native Windows process/permission/worktree checks;
restrictive execution environments may require an approved native test run. Do
not turn a permission failure into a passing mock result without labelling the
coverage change. Some explicit app/native fixtures are not `*.test.cjs` and are
run separately. Source code changes after a passing run need appropriate renewed
checks; a test count refers to the source and scope actually exercised.

The [M6 coding comparison](PROJECT_CODING_BENCHMARK.md) is a separate explicit
real-model command. It uses generated repositories and disposable data under
`.cache`, never the installed profile. Validate the 20 reference/holdout pairs
and actual component workflows with `node --test test/project-benchmark.test.cjs`
before running models. The source-app planning/milestone/map/memory/full-browser
journeys remain separate from the model-quality matrix.

## 6. Run recovery/startup application qualification

Choose a **new, nonexistent absolute directory** each time. The examples below
show the test entry points; launch Electron hidden with redirected stdout/stderr
when running unattended on Windows.

```powershell
$env:INFERINT_RECOVERY_APP_DIR = Join-Path (Get-Location) ('.cache/recovery-' + [Guid]::NewGuid().ToString('N'))
node_modules/electron/dist/electron.exe test/recovery-app.cjs

$env:INFERINT_LIFECYCLE_TEST_ROOT = Join-Path (Get-Location) ('.cache/supervisor-' + [Guid]::NewGuid().ToString('N'))
node test/lifecycle-native.cjs --task
```

The recovery fixture uses real desktop/runtime code and a simulated model. Its
startup UI test prevents the monitor from relaunching the test itself. The native
fixture compiles a disposable probe, kills only its recorded fixture process,
verifies two retries/exhaustion and optionally registers/inspects/removes a
temporary current-user sign-in task. It does not enable production startup.
Check `result.json`, `error.txt` and any `cleanup-error.txt` in the chosen directory.
An interrupted fixture may need explicit inspection of its named temporary task;
never delete another Inferint profile's task by wildcard.

For web regression, run `test/web-auto-app.cjs` and `test/web-app.cjs` through
Electron with fresh `INFERINT_WEB_APP_DIR` directories. The DOM helper fixture is
separate. Their transport/site/model simulations must remain labelled.

## 7. Build and verify a release candidate

Prepare the pinned resource bundles first. The full local Windows candidate path is:

```powershell
powershell -NoProfile -File scripts/build-app-release.ps1
node scripts/check-package.cjs
node scripts/check-release-resources.cjs
```

The release script compiles the supervisor, prepares relocatable manifests and
builds `dist-<version>/win-unpacked`. It requires several GiB of resource payloads
and staging space. It refuses to overwrite a qualified release. The generic
`npm run dist` NSIS path is not a replacement for the full release-resource and
acceptance workflow. Existing package settings can contain original-machine
Electron/cache paths; adapt them explicitly on a different build computer.

Verify the actual packaged executable using a fresh `INFERINT_DATA_DIR`, source/
schema/archive hashes, resource hashes and relevant native fixtures. Preserve the
qualification report and exact limitations. Source success is not installer,
physical cross-PC, power-cut or native Linux acceptance.

Production promotion is a separate operation: back up and hash the current data,
validate the candidate's acceptance evidence, update the intended launcher/shortcut
and preserve rollback. Do not change production startup policy while qualifying
a candidate in an isolated profile.

For the 0.40 recovery qualification, use
`node scripts/qualify-startup-release.cjs --prepare <completed-journey-directory>`
to open the real packaged startup confirmation in an isolated profile. When
desktop automation is unavailable, `--prepare-backend` installs the same scoped
test policy through the backend service and records that the native confirmation
was **not** verified. Neither option configures production startup.

Run `--crash <startup-lab-directory>` to test actual packaged process termination,
native monitor restart, fresh real-runner launch, retained streaming output and
either preservation of a surviving runner or one admitted replacement after it
exits with the parent. The recorded outcome identifies which path actually ran.
The script uses a private loopback debugging
port only in the marked lab; production launchers never receive that option.

After convergence acceptance and verified ZIP creation, run
`powershell -File scripts/promote-convergence-release.ps1 -PrepareOnly`. This
backs up every production data file and the launchers, verifies all copied bytes
and prepares promotion without switching versions. With the lab still running,
`--arm-boot <startup-lab-directory>` registers a temporary verification task and
pins the verifier/promoter scripts. It **does not restart Windows**.

Save other work, restart Windows normally, then sign into the same account.
After a 45-second task delay, the verifier checks that Windows boot time changed,
the actual app and selected runner are ready, saved interrupted output remains,
and no conversation was replayed. Success removes the lab tasks/processes,
restores the notification shortcut, then runs the guarded promoter. A changed
package, failed check, open production app or changed production data holds
promotion. Read `startup-acceptance.json`, the lab's `boot-result.json` and
`promotion.log`; only `deployment.json` proves launcher promotion occurred.
`--cleanup <startup-lab-directory>` disables and removes the lab setup if the
reboot is cancelled. It preserves the diagnostic files.

## 8. Add an inference adapter

Start with the registry and [adapter contract](RUNNER_ATTACHMENT_ADAPTERS.md).
Implement conservative fingerprints, model/native metadata and a setting catalogue
with source/version provenance. Common compatible API behavior belongs in shared
code; only differences belong in the adapter. Unknown capability is a valid result.

Add native controls only where their effect/readback and authority are mapped.
Add a deployment facet only when the backend's dependency/model/config closure,
destination plan, preparation/startup and verification are implemented. Supplying
a catalogue does not implement those operations. Add tests for malformed/missing
metadata, version changes, ignored settings and real behavior where available.
Never infer a native capability merely from `/v1/models`.

## 9. Maintain documentation and evidence

Private backup-destination setup is documented in [GITHUB_BACKUP.md](GITHUB_BACKUP.md).
Its GitHub write boundary permits only explicit private repository creation; the
review is tied to the selected account and local state. Do not make destination
selection imply an uploaded snapshot, or reuse metadata checks as proof that an
upload/restore operation succeeded. The real app fixture uses simulated GitHub
transport and native confirmation responses and creates no remote repository.

For every user-visible change, update the user workflow, feature limits, relevant
component manual, code comments and qualification summary. Update release/milestone
status from actual results, not from planned work. Keep raw profiles/logs/databases/
credentials/models out of Git. Only curated source, fixtures, notices, guides and
portable report summaries belong in the source commit.

Before publishing, inspect the staged file list and scan for actual credentials.
Test placeholder credentials are different from real account secrets. Build
artifacts are distributed separately from source. A private GitHub repository is
still a copy outside the local machine, so it is not a suitable place for raw
production data or OS-protected runtime keys.
