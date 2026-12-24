# W3 AppContainer qualification blocker — environment note

**Date:** 2026-12-21
**Machine:** W3 (`thecomputer`, Tailscale `100.102.17.65`), Windows Home, RTX 5070 Ti 16GB
**Status:** Functional (endurance / real-model) qualification proceeds under the authorized
qualification-only `isolation=none` override. AppContainer **security** qualification remains
environmentally blocked on this machine. Deeper diagnostics are deferred until stabilization.

This note records observed facts only. It does **not** conclusively identify a root-cause DLL or
OS defect; see "Suspected causes" and "Not established" below.

## Exact OS build
- Product: Windows Home (EditionId `Core`)
- Build: `26300`
- UBR: `0x280b` (decimal `10251`)
- This is a dev-branch / preview build line.

## Observed error
- Any process launched inside a Windows AppContainer (zero-capability profile) by the native
  worker terminates during startup.
- Exit code: `3221225794` = `0xC0000142` = `STATUS_DLL_INIT_FAILED`.
- The process fails during DLL initialization, before any harness or model code executes.

## Reproduction conditions
- **Deterministic:** reproduces across tasks and across repeated runs.
- **Contexts:** reproduces in both interactive SSH and non-interactive batch / scheduled-task contexts.
- **Scope:** the entire AppContainer test family fails on this machine (platform gate tests + real-model smoke).
- **Control:** the identical harness and AppContainer tests are green on GitHub CI Windows runners
  ⇒ machine-specific, not code-specific.
- **Model independence:** the failure occurs at OS process-launch time. The same model output
  (Qwen3-8B) passes its checks when run outside the container (`isolation=none`), confirming the
  model is not a factor. A larger model would not change this failure.

## Suspected causes (not conclusively identified)
Two plausible contributors are under consideration. **Neither is confirmed:**
1. **AV/EDR DLL injection** — a security product injecting DLLs that fail to initialize inside the
   container sandbox. Installed AV products could not be enumerated: the `root/SecurityCenter2`
   WMI namespace is unavailable on this machine.
2. **Preview-build sandbox regression** — a defect specific to the `26300` dev-branch build.

## Not established
- The specific faulting DLL, and any definitive OS defect, are **not** established. Confirming either
  would require supporting evidence (container-API tracing / loader snap-in / ProcMon), which is
  deferred per direction until stabilization. No conclusive root-cause claim is made here.

## Qualification handling
- Functional endurance / real-model qualification runs with `INFERINT_QUALIFICATION_ISOLATION=none`
  (qualification-only override, commit `4ab411f`). Receipts record `isolationMode=none`,
  `networkMode=inherit-user`, `isolationOverride=true`.
- AppContainer-dependent security-qualification portions remain **environmentally blocked** on W3 and
  are reported separately — never marked as passed.
- Workspaces are disposable and non-sensitive; the run executes as a restricted standard user
  (`inferint-qa`), non-elevated.

## Resolution (2026-12-24)
Owner direction: "try 1 and fall back to 3." **Try 1 succeeded** — the AppContainer security
qualification is verified on a stable Windows build (GitHub Actions `windows-2022`, Microsoft
Windows Server 2022 `10.0.20348`, disposable non-elevated standard user). The native worker
helper (`src/native/InferintWorker.exe`) is built before the gate, the gate probes it (which
enforces its existence), and the dedicated AppContainer security tests in
`test/native-worker.test.cjs` run and pass as part of the green Windows job (run `51490193342`,
commit `253ef5a`). Full detail: `windows-appcontainer-stable-qualification-2026-12-24.md`.

This block is **not** resolved by waiver and is **not** marked as passed: W3 (preview build
`26300`) still fails every AppContainer launch with `0xC0000142`. It remains recorded here as a
machine-specific environmental condition, with no conclusive root-cause claim.