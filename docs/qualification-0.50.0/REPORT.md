# Inferint 0.50.0 qualification: automatic server setup and local deployment

**Installed update completed 2026-11-30.** The exact final package, bundled media,
packaged discovery/settings/chat journeys and complete production backup passed.
Launchers and the owned notification shortcut now select 0.50.0. No reboot occurred.
See [deployment details and limits](DEPLOYMENT.md). The original source phase follows.

Date: **2026-11-30**. Final full Windows regression: **1,109 passed**, zero
failed/skipped, 195.5 seconds. Final affected checks: **20 passed**. Both include
default-HTTP-port normalization. Both actual source desktop journeys passed.

During source qualification production remained **0.40.0**. That phase installed or
loaded no real model/engine, promoted no package and performed no reboot. The desktop launch
test started and stopped a real, model-free Node HTTP child in an isolated profile.
Production `desktop-data/state.json` SHA-256 remains
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.

## Delivered scope

- First-run discovery starts automatically, without pressing Discover. Visible
  waiting setup retries every 15 seconds; ready candidates remain available for
  review. Approved environments retain their original reconnect behavior.
- Candidate endpoints combine saved local connections/profiles, known ports and
  Windows/Linux OS-reported TCP listeners, including IPv6 and wildcard bindings
  that can be reached through loopback.
- Checks deduplicate/normalize endpoints, limit the list to 128 and inspect at most
  eight endpoints concurrently. An explicit port remains a fallback.
- Known servers without a listed model are reported separately; they cannot be
  approved for chat until a model is listed.
- The first-run executable picker opens the existing managed profile editor in a
  dialog. It reuses saved profiles, resource preflight, confirmation and owned-child
  controls. Selecting/saving does not execute a file.
- llama-server filename hints suggest loopback arguments and a 2,048-token context.
  A native GGUF picker updates only model arguments. Ollama suggests `serve` and a
  matching loopback endpoint/environment. Other launch syntax stays explicit.
- Accepted Start checks the endpoint and automatically returns to discovery;
  cancelled Start keeps the profile without launching it. The shared editor returns
  to Managed runners when the dialog closes.

## Verification

| Check | Result |
| --- | --- |
| Complete final regression | 1,109/1,109; `tests-final.log` |
| Final affected checks | 20/20; `focused-final.log` |
| Added backend cases | Seven cases in `test/automatic-discovery.test.cjs` |
| Windows parser | Deduplicated loopback/wildcard IPv4/IPv6 listeners; remote-only and established sockets excluded |
| Linux parser | Both proc TCP tables, listening state and local addresses |
| Discovery targets | Saved custom ports, known defaults, OS listeners, list bound, explicit fallback and denied enumeration |
| Concurrency/authority | Custom-port server found with at most eight inspections; no saved environment or managed profile created by discovery |
| Empty server | Running known server reported; empty model list cannot be approved |
| Port 80 | Canonical endpoint retained while process/socket capture still uses port 80 |
| Source desktop setup | Automatic custom-port detection → no-server fallback → file picker → llama model picker → save generic executable profile → cancel Start → accept Start → real model-free child → automatic rediscovery → approval → stop child |
| Selection boundaries | Dummy llama executable/model were selected only; no profile saved or file executed/loaded for that branch |
| Shared editor | Restored to ordinary Managed runners after dialog close |
| Existing adapter/chat journey | Offline fit, researched proposal, all six chat checks, passive settings refresh, staging, fitted ordinary chat and persistence passed again |

The existing adapter/chat test now restricts automatic discovery to its own
fixture endpoints. It does not contact production servers. All test data and logs
are local and excluded from source control. SafeStorage deprecation notices were
present without feature failure.

Final desktop setup artifacts: `.cache/automatic-app-d5501ff441944c009c4f9c189089b3d2`.
Its actual Windows socket enumeration is filtered to the fixture port, and the
normal inspector rejects all other endpoints. Result flags included
`nativeSocketEnumeration`, `automaticCustomPortDetection`,
`executablePickerWithoutAdvancedMode`, `llamaHintsAndModelPicker`,
`cancelledStartDidNotRun`, `realModelFreeChildStarted`,
`automaticRediscoveryAfterStart`, `approvedConnection` and `sharedEditorRestored`.
All were true; actual models loaded: zero.

The adapter/settings/chat desktop journey also passed in
`.cache/automatic-compat-6c4638cfc1304bf894dab98937f133cf` with simulated server,
web and reviewer responses. These are isolated test profiles, not release assets.

## Qualification limits

The executable-launch acceptance uses an installed Node executable serving test
metadata, with no model weights. It does not qualify real llama.cpp/Ollama launches,
every server executable, dependencies/drivers, memory fit, native Linux/macOS or
an installed release. Linux listener parsing uses fixtures; macOS retains known
and saved endpoint fallback. Startup/recovery and native settings retain their
separate version/model/ownership qualification gates.

Discovery reads metadata and preserves explicit environment selection and existing
launch confirmation. It does not generate inference requests, turn external
processes into owned ones, change startup registration or bypass credentials.
See [usage, boundaries and primary references](../AUTOMATIC_SERVER_SETUP.md).
