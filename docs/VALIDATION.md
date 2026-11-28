# Validation — 2026-10-26

- Backend: 6/6 Node tests passed (endpoint validation, atomic/interrupted chat recovery, scoped output paths, malformed state preservation, hardware advisories, llama.cpp adapter plus fragmented streaming/tool arguments).
- Desktop source build: live Strata auto-discovery and live chat through Inferint returned `INFERINT_OK`; conversation status complete.
- Packaged desktop: six views rendered, IPC bridge available, Strata detected with one loaded model, no renderer console errors. Runtime: Electron 45.0.0, Node 24.22.0, Chromium 156.0.8078.48.
- Windows NSIS installer built successfully. This is an unsigned development build.
- The installer itself was not run; the packaged executable was smoke-tested directly.
- Runner crash backoff, hung-process recovery, power-failure recovery, and third-party capability deployment have not been validated end to end.

Detailed captures are in `self-test-data-v2/self-test.json` and `packaged-smoke-data/self-test.json`. Screenshot: `docs/desktop-preview.png`. Unit tests use local mock endpoints; only the Strata adapter/chat path was tested against a live loaded model.

## 0.2.0 — runner settings validation

23/23 tests passed. New tests cover schema provenance, unknown values, exact configuration archives, strict input validation, alias rewrites, commit order, ownership and busy guards, stale/expired plans, per-runner apply serialization, verified rollback, failed rollback, real owned process exit and model identity mismatch, wrong-process endpoints, private Strata config copies, interrupted transactions, and external-edit preservation.

The packaged settings editor reports seven rendered setting rows, visible settings controls, and no renderer console errors in the isolated smoke workspace. See `settings-packaged-smoke-data/self-test.json`. `dist-0.2.0` contains the unsigned installer and checksum. The existing Inferint 0.1.0 process and live Strata model were not replaced or restarted by these tests.
