# Source checkout

This repository contains the Inferint application, tests, schemas, build scripts
and written plans. It does not contain a configured user deployment. Conversation
history, credentials, protected runtime databases, local workspaces, test profiles,
downloaded models, dependencies, native executables and packaged releases remain
outside version control. Qualification Markdown reports are retained; their raw
local evidence files are not uploaded.

## Snapshot status

The initial source snapshot uses package version 0.39.0. The local production
release is 0.38.0; the browser assistance candidate is 0.39.0. Crash recovery
reporting and reconciliation changes are in progress: focused backend checks pass,
but the new full application recovery test has not passed. This snapshot is not a
new qualified release. See [execution status](EXECUTION_STATUS.md).

## Development

Use Windows with Node.js and npm for the currently qualified development workflow.
Run `npm ci`, then `npm test`. Native workers must be compiled from the included
C# sources using the scripts under `scripts/`; the Windows .NET Framework compiler
is required. `npm run build:native` builds the protected worker. Optional speech,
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
