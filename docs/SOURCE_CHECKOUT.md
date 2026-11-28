# Source checkout

This repository contains the Inferint application, tests, schemas, build scripts
and written plans. It does not contain a configured user deployment. Conversation
history, credentials, protected runtime databases, local workspaces, test profiles,
downloaded models, dependencies, native executables and packaged releases remain
outside version control. Qualification Markdown reports are retained; their raw
local evidence files are not uploaded.

## Snapshot status

The source candidate is 0.40.0; the local production release remains 0.38.0.
Crash recovery reporting/reconciliation and opt-in Windows user-session supervision
are implemented. The final backend suite passes 956 checks, with separate actual
desktop/runtime, native-supervisor/task and packaged-startup checks. Real reboot,
pre-sign-in headless service, power-cut and native Linux acceptance remain open.
See [qualification](qualification-0.40.0/REPORT.md),
[execution status](EXECUTION_STATUS.md), [the user guide](USER_GUIDE.md) and
[the full developer instructions](DEVELOPER_GUIDE.md).

## Development

Use Windows with Node.js and npm for the currently qualified development workflow.
Run `npm ci`, then `npm test`. Native workers must be compiled from the included
C# sources using the scripts under `scripts/`; the Windows .NET Framework compiler
is required. `npm run build:native` builds the protected worker and restart monitor. Optional speech,
vision and deployment workflows have their own preparation/build scripts and model
requirements; see their corresponding documentation.

Run `npm start` for source development with a fresh `INFERINT_DATA_DIR`. The root
packaged launchers target local release directories and do not work until the
corresponding release has been built. Some release settings and qualification
scripts currently reference the original development machine's paths or local
assets; adapt those before building on another computer. Optional models and
third-party runtimes must be obtained separately with their license requirements.

The repository is private and the package is UNLICENSED. No public redistribution
license is granted by this snapshot.
