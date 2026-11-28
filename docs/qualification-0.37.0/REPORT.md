# Configured deployment: Windows candidate qualification

The 0.37.0 candidate passed local Windows qualification for the deployment
baseline described in [the usage guide](../CONFIGURED_DEPLOYMENT.md).
It is separate from the promoted 0.36.0 release.

- Full regression: **917/917 passed**, no skips. [Log](tests-final.log).
- Focused deployment suite: **18/18 passed** after the final startup resource guard. The 917-test full run
  included the snapshot/revision fixes; the additional startup test checks GPU loss,
  CPU fallback, workspace bounds and changed-model rejection. [Log](deployment-tests.log).
- Source/package: **261 source files and 8 schemas match** the candidate archive.
  [Receipt](source-check.json).
- Real export: **9,254,352,746 bytes, 679 files**, complete/offline. Includes the
  packaged harness and its default resources, a Qwen3.5-0.8B Q4_K_M model, CUDA
  and CPU runtimes, a skill asset and canonical shared knowledge. [Receipt](export.json).
- Real setup: verified integrity and destination capacity; installed into a
  fresh short-path root; started an owned llama.cpp process; matched model
  identity; received a model reply; imported settings/knowledge into a fresh
  capability runtime; verified the renderer bridge; committed **Ready**.
  [UI/plan receipt](install.json), [transaction](install-transaction.json),
  [screenshot](setup-preview.png).
- A real versioned upgrade retained the previous data/app pair. Rollback reopened
  the previous version, then reopened the latest version again.
  [Receipt](rollback.json).
- Fresh process restart verified the installed UI/runtime again.
  [Receipt](restart.json).
- Owned Ollama: a separate private daemon and copied model store passed real
  CPU-bounded inference verification. Source model hash was unchanged.
  This is provider verification, not a second full exported-app journey.
  [Receipt](ollama.json).
- Five isolated destination fixtures verified fresh identities, rebased paths,
  setting preservation and missing-account reporting. Further fixtures covered
  corruption, traversal, live port conflicts, protected RAM/CPU fallback,
  cancellation/retry, failed verification, update/rollback, private history
  defaults, encrypted transfer and fresh-key knowledge restoration.

The initial native attempts found Electron's virtual asar filesystem and deep
speech-resource path issues. The final implementation reads physical package
bytes and uses short version roots, with a path budget checked before install.
Repeated native upgrades also found an inherited snapshot marker; the fixed
version excludes transaction markers and validates snapshot completion against
both package identities. Three-version regression coverage passes. Automatic
startup applies its resource plan, including CPU fallback and bounded workspace.
The final candidate repeated export, setup and restart successfully.

All native checks ran on **one Windows/NVIDIA host**. Five physical PCs, different
GPUs/drivers, Linux, every model/workflow and additional local inference providers
are not qualified. Unknown required local closures block complete export; shared
services stay explicit external bindings. The installer does not execute arbitrary
package scripts, restore source command approvals or migrate native KV/in-flight
tasks. See the guide for further limits.

The production state hash matches its pre-task value, and the workspace launcher
still targets 0.36.0. [Machine-readable qualification](deployment-qualification.json).
