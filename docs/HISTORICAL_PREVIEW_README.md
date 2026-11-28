# Historical preview README

This is the earlier README, retained as a delivery record. Its installed-version
and planned-feature statements are historical. Use the current repository README,
user guide, feature reference and execution status for present behavior.

> Installed update: **Inferint 0.24.0** includes [resident-first vision with on-demand Gemma](VISION_MODELS.md), [local speech](SPEECH_MODELS.md), and opt-in topic memory. Use `Start-Inferint.cmd` or `Start-Inferint.ps1`. [Release notes and validation](RELEASE_0.24.0.md).

# Inferint — desktop harness preview

> Source snapshot: see [checkout instructions and current qualification limits](SOURCE_CHECKOUT.md).
> The historical installed-release notes below predate the current source snapshot;
> [execution status](EXECUTION_STATUS.md) tracks later work.

## Development direction

The six-stage [development plan](DEVELOPMENT_PLAN.md) is the forward roadmap. Development remains on Windows; Windows and Linux are product targets with shared code, OS adapters, and separate packages. Inferint 0.6.0 implements the Stage 1 Windows workflow. Real loaded llama.cpp on Windows is validated; native Linux acceptance remains pending; see [Stage 1 evidence and limits](STAGE1.md).

Inferint is an independent desktop harness for local or remote OpenAI-compatible Chat Completions servers. It runs alongside a model runner; it can run optional, bounded local vision, speech and embedding workers alongside the resident chat runner. Inferint is the project and application name.

## Run on this PC

Double-click `Start-Inferint.cmd` (or run `Start-Inferint.ps1`) for the packaged desktop app with your stable `desktop-data` folder. `Start-Inferint-Source.ps1` retains the development launcher. The current local Windows app is `dist-0.24.0/win-unpacked/Inferint.exe`; the previous 0.23.0 build is retained. Choose E: as its installation location on this machine. Source, caches, test workspaces, and build output are in this E: project.

Click **Discover environment** on first launch to inspect common **loopback-only** ports (8080, 8000, 1234, 5000, 11434, 3000, 8082). Discovery requires an accessible `/v1/models`; first-run key-protected discovery is not yet supported. Review and confirm the captured evidence to open Prompt and Dashboard. Manual port retry supports other loopback ports. Advanced preview features preserve the earlier settings, connections and tools. Generic API support is best effort: compatibility in the wild varies. API subpaths such as `/api/v1` are supported. Remote endpoints require HTTPS.

## What works

- Desktop chat with streaming, multiple conversations, stop, transcript export, and bounded tool loops.
- Strata and llama.cpp detection, model lists, and optional runner properties/health/slot readings.
- General HTTPS/loopback OpenAI-compatible Chat Completions connections, including API keys protected using OS encryption when available.
- Persistent interrupted outputs, atomic state snapshots, archives before conversation compaction, and JSONL action records.
- Independent OS CPU/RAM and supported GPU/VRAM/driver readings, evidence sources, timestamps and unavailable/stale states.
- Explicit launch profiles for executable runners: start, stop, restart, and up to four automatic crash retries with exponential backoff. Only process trees launched by Inferint are managed. Saved recovery profiles are considered only in explicit advanced mode when the matching approved environment is offline.
- File creation in the output folder, and reuse of this PC's existing web MCP connector. Capabilities are enabled explicitly.

## Important preview limits

- Runner properties are displayed as reported. The API does **not** expose every command-line flag; there is no promise to retrieve every setting from every runner.
- Launch profiles currently edit an executable and JSON argument list. Runner-specific forms, schema discovery, safe configuration-file editing, and change/restart rollback are planned.
- Discovery scans a documented small set of localhost ports, not all ports, networks, processes, or authenticated endpoints.
- Additional model installers and an extensible, signed third-party capability catalog are design work, not implemented features. The web capability currently reuses `E:/Strata-app/tools/web_search_local.py` and its Python environment.
- Compaction is lossy, uses conservative estimated token counts, and needs further long-context testing. Archives retain the source. Very large individual prompts are not silently truncated.
- Recovery supervises an owned runner **process** and restores saved state on next launch. A model that stays alive but hangs is reported by refresh errors, not automatically killed. Recovery of Inferint itself after a crash, Windows service supervision, auto-launch on login, and power-failure guarantees require additional implementation.
- This is an unsigned development preview, not an independently audited or production-hardened release. See `docs/SECURITY.md`.

## Development

`npm test` runs backend tests with Node's built-in test runner. `npm start` launches the desktop app. `npm run dist` builds the Windows installer. Set `INFERINT_DATA_DIR` to place durable state explicitly; otherwise packaged builds use a `inferint-data` directory beside the executable, falling back to the OS app-data folder if that is not writable.

Runtime data contains private chat transcripts and audit metadata. Output and archives live beneath that folder. API keys are excluded from renderer snapshots and action logs; runner stdout/stderr is a separate local diagnostic artifact and can contain whatever the runner prints.

## 0.2.0 update

The runner-schema milestone is now implemented for curated Strata and llama.cpp settings, including typed controls, provenance, review/confirmation, owned-process verification, archival apply, verified rollback, and interrupted-transaction reconciliation. See `docs/RUNNER_SETTINGS.md` for the supported fields and limits. The schema does not infer settings the runner does not report, and resource bytes remain unknown where there is insufficient model geometry.

## 0.3.1 dashboard update

Runner settings are now grouped into readable cards on the baseline Dashboard with runtime/default/launch/unknown provenance. See [Runner dashboard](RUNNER_DASHBOARD.md).

## 0.4.0 runner adapters

Four documented read-only schema skeletons now cover Strata, llama.cpp, LM Studio and Ollama, selected by native API fingerprints. All four passed real Windows inference/data checks. See [validation and limitations](FOUR_RUNNER_VALIDATION.md).

## 0.5.0 synchronized controls

Dashboard runner controls now support explicit scoped authorization, request overrides, supported setting changes, checkpointed model reload/process restart, conflict detection and rollback. See [control scope, validation and limits](RUNNER_CONTROL.md).

## 0.5.1 prompt framing

Casual chat no longer receives an unconditional hardware snapshot; relevant technical questions get clearly labelled logical-thread data. See [prompt framing evidence](PROMPT_FRAMING.md).

## 0.6.0 modular controls

Supported settings now use shared slider/toggle modules with exact-value inputs and staged changes. See [modular dashboard](MODULAR_DASHBOARD.md).

Context and memory dashboard: see [context controls and assessment limits](CONTEXT_MEMORY.md).

[YaRN controls and per-setting compatibility](YARN_COMPATIBILITY.md).

[Generation, output budgets and performance controls](GENERATION_PERFORMANCE.md).

[Setting names, support badges and explanatory tooltips](SETTING_HELP.md).
