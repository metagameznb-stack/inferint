# Developer guide

## 1. Scope and prerequisites

Current native qualification is Windows x64. Use Node.js with built-in SQLite
support (the maintained workspace uses Node 24), npm, Git and the Windows .NET
Framework C# compiler. Electron and JavaScript dependencies are pinned in
`package-lock.json`. Optional media/model preparation needs additional disk,
download access and the dependencies named by the corresponding scripts.

The source repository is private and `UNLICENSED`. It does not contain model
weights, generated native executables, node_modules, local profiles or releases.
Third-party assets have their own licenses. Do not add downloaded binaries or
private runtime data merely to make a checkout look complete.

## 2. Install dependencies and build the protected worker

From the checkout root:

```powershell
npm ci
npm run build:native
```

`build:native` compiles the model-free startup supervisor and protected command
worker. Additional native adapters are built by:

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
