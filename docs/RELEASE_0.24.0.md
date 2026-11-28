# Inferint 0.24.0

Installed locally on 2026-11-18. The normal `Start-Inferint.cmd` and `Start-Inferint.ps1` launchers now open `dist-0.24.0/win-unpacked/Inferint.exe` with the existing `desktop-data` profile. The previous 0.23.0 directory is retained.

Open **Vision → Enable local vision**. Automatic description routing uses the conversation's resident model when its live endpoint confirms image input. A confirmed text-only resident uses Gemma 4 E2B on demand. Explicit Gemma and compatible custom-model overrides are available. Unknown/offline endpoints do not automatically load a second model; an explicit resident choice can try a reachable endpoint that does not advertise capability.

The package includes the pinned Gemma model/projector, English fast/best CPU OCR, CPU/CUDA vision runtimes and owned native supervision. Automatic secondary compute checks GPU headroom, preserves a 2 GiB reserve and explains CPU selection. Idle/clear/stop/source changes unload owned secondary workers. The resident runner is not reconfigured or terminated. Results remain untrusted evidence added to a draft only on user request.

CPU local dictation/read-aloud profiles and their runtimes are also included. The package's assets use relative manifests and reside under its own resources directory. It does not depend on development `.cache` paths or source files. Models remain unloaded until requested; image and microphone features remain opt-in. [Vision usage](VISION_MODELS.md), [speech usage](SPEECH_MODELS.md).

Validation:

- [637 regression tests passed](qualification-0.24.0/tests.log), with no failed/skipped/cancelled cases.
- [All 162 source files match the app archive](qualification-0.24.0/package-integrity.json).
- [471 packaged vision/speech resources match their hashes](qualification-0.24.0/resource-integrity.json), totaling approximately 5.42 GiB, plus the embedding payload.
- [Actual packaged executable acceptance](qualification-0.24.0/packaged-35e1758b/vision-release.json): OCR with word boxes, resident-first without a secondary worker, explicit Gemma CUDA, automatic text-only fallback, custom CPU selection, reviewed draft only, clear/unload and native CPU speech warm-up; no renderer errors or microphone recording. This is execution/lifecycle evidence, not a broad image-accuracy certificate. The original [model ranking](qualification-vision-ranking/README.md) retains its task-specific quality limits.
- [Deployment receipt](qualification-0.24.0/deployment.json): conversation-history and saved-runner-setting hashes are identical before and after the restart. Profile backup: `.change-backups/before-0.24.0-8dade946/desktop-data`.

The app was restarted and the new Vision page was visually confirmed in the user's normal profile. No user image was imported, no message sent and no model inference requested in that profile during installation. Windows x64 is validated; native Linux acceptance remains pending. This is the local packaged deployment, not a newly generated NSIS installer or a public release.

Rollback requires exiting the app, restoring the old launcher targets, and restoring the backed-up profile if its database schema has migrated. Keep the current profile separately before any rollback; do not run the older app against a migrated database without restoring its matching backup.
