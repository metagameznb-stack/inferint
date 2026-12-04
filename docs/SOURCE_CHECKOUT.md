# Source checkout

This repository contains the Inferint application, tests, schemas, build scripts
and written plans. It does not contain a configured user deployment. Conversation
history, credentials, protected runtime databases, local workspaces, test profiles,
downloaded models, dependencies, native executables and packaged releases remain
outside version control. Qualification Markdown reports are retained; their raw
local evidence files are not uploaded.

## Snapshot status

The application manifest and current Windows package version are **0.54.4**.
The checkout also includes qualified performance source improvements that have
not been promoted into a new installed package. The latest source suite passes
1,505 tests, with separate actual desktop/portal/restart, native hands-free voice
and real Qwen4 coding qualification. Physical-device, independent-PC, pre-sign-in
headless service and native Linux acceptance remain separate work.
See [performance qualification](PERFORMANCE_PASS_2026-12-04.md),
[the user guide](USER_GUIDE.md) and
[the developer instructions](DEVELOPER_GUIDE.md).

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

The package is UNLICENSED. Repository visibility does not change its license status.
