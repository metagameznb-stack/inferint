# Live-inference evidence summary (2026-12-09)

Bounded summary per repository policy (raw qualification profiles/evidence stay
on the QA host). Raw artifacts: `~/.hermes/cache/scratch/inferint-linux/` on
the Tessera QA host (Ubuntu 24.04 / Strix Halo): `probe-live-discovery.cjs`,
`probe-live-discovery.out`, `qual-06b/`, `qual-3b/`, `qual-4b/` (each with
`report.json`), `qual-{06b,3b,4b}.log`, `suite-clean.log`.

## Environment

- Server: llama.cpp Vulkan build, `llama-server` b13032-845648f8a,
  127.0.0.1:18089, `-ngl 99 -c 4096/8192 --jinja`.
- Models (all sub-8B Qwen, local GGUF): Qwen3-0.6B-Q4_K_M,
  Qwen2.5-3B-Instruct-Q4_K_M, Qwen3-4B-Instruct-2507-Q4_K_M.
- Driver: the repository's own `test/qualify-real-model.cjs`
  (`INFERINT_QUALIFICATION_BASE=http://127.0.0.1:18089`) and a discovery probe
  using `src/core.cjs` + `src/environment-service.cjs` directly.

## Discovery / detection / approval (probe-live-discovery.out, verbatim)

```
INSPECT {
 "kind": "llama.cpp",
 "protocol": "openai",
 "version": "b13032-845648f8a",
 "context": 4096,
 "models": [
  "/home/zaibatsu/.cache/local-models/Qwen3-0.6B-Q4_K_M.gguf"
 ],
 "capabilities": {
  "telemetry": true,
  "properties": true,
  "modelList": true,
  "chat": true,
  "remoteRestart": false
 }
}
DISCOVER {
 "checked": 1,
 "found": 1,
 "cand": [
  {
   "kind": "llama.cpp",
   "id": "59eaac3b-3e8c-459a-90f4-9c0061ecc79d",
   "base": "http://127.0.0.1:18089"
  }
 ],
 "error": null
}
```

`EnvironmentService.approve()` then re-inspected the live server, re-captured,
verified identity match and persisted `approved.json` atomically (state keys:
`contractVersion, approved, connectionState, telemetry, observation, error,
backendCompatibility, settingsDashboard`).

Note: the live server is build **b13032**, while native KV-slot snapshots are
gated to the validated `llama.cpp.slot/b11960` protocol — the snapshot path
correctly refuses on this build (guard verified; snapshot capture not verified
on b13032).

## Coding-agent qualification (test/qualify-real-model.cjs, report.json metrics)

| Model | passed | verified completions | falseCompletions | unconfirmedWorkers | cleanupFailures | RSS growth | tasks |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Qwen3-0.6B-Q4_K_M | false | 0/2 | 0 | 0 | 0 | -9.7 MB | addition: blocked (3 tool errors, 8 rounds); deduplicate: blocked (3, 8) |
| Qwen2.5-3B-Instruct-Q4_K_M | false | 0/2 | 0 | 0 | 0 | 1.3 MB | addition: blocked (3, 10); deduplicate: blocked (3, 10) — repetition guard interrupted looping generations |
| Qwen3-4B-Instruct-2507-Q4_K_M | false | **1/2** | 0 | 0 | 0 | 1.3 MB | addition: **complete, holdout=true** (0 tool errors, 6 rounds, 11.7 s); deduplicate: blocked (4 tool errors, 11 rounds) |

Overall `passed=false` for every model because the script's pass criterion
requires all corpus tasks to complete. The `deduplicate` blockage was traced
to model behaviour, not an app defect: all 8 `write_file` attempts were
rejected by the read-revision guard (`src/tasks/workspace.cjs:62`) because the
model never presented the current `expectedSha256`. The `addition` completion
proves the full live loop: server attach → streamed tool-calling turns →
revision-pinned write → approved check command → `finish_task` → independent
holdout verification, with zero unconfirmed workers and zero cleanup failures.

## Reproduction

```
# server
llama-server -m <gguf> --host 127.0.0.1 --port 18089 -ngl 99 -c 8192 --jinja
# qualification (Node 24, .NET SDK per global.json, clean TMPDIR)
INFERINT_QUALIFICATION_DIR=<fresh-dir> INFERINT_QUALIFICATION_BASE=http://127.0.0.1:18089 \
  node test/qualify-real-model.cjs
# discovery probe
node probe-live-discovery.cjs   # raw script on QA host
```