# Decision 0002 Service boundary and first run

Status: implemented for the bounded Stage 1 slice authorized by the owner's request to work on Stage 1, 2026-10-28.

Retain Electron and its existing allowlisted IPC transport. Extract a model-independent EnvironmentService (`harbor.environment/1`) and injectable PlatformAdapter; neither creates an HTTP listener. The service runs as the current desktop user. No elevated service account or new authentication boundary is introduced. A separately deployed daemon remains a later reviewed decision.

First run requires Discover environment, evidence review and explicit confirmation. Only Prompt and Dashboard appear in the baseline. Existing settings, extensions and runtime controls remain behind the explicit advanced-preview toggle. Old saved connections do not silently become approved machine profiles. Read-only approval never grants process control.

The approved profile is machine-specific and persists alongside current observations; requested disk configuration and observed process/API values stay separate. Unsupported metadata remains unknown. Monitoring reads OS/GPU providers independently of inference. The renderer cannot query the OS directly.

Linux ownership proof for management, daemon identity/transport authentication, authenticated first-run discovery and runner version compatibility remain open. Stage 1's Linux adapter has fixture coverage, not native acceptance. See ../STAGE1.md.
