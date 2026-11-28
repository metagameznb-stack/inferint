# Conversation states — Inferint 0.12.0

## Current recovery integration — 0.40.0 candidate

The original saved-state contract below remains the foundation. The new
[Recovery and startup guide](RECOVERY_AND_STARTUP.md) explains the unified report,
retained-data counts, context rebuilding/reuse evidence, interrupted output and
required reconciliation before continuing. Startup supervision restarts the app,
not an interrupted model/tool action. It is an opt-in current-user Windows sign-in
workflow; it is not a pre-sign-in system service. See the
[feature reference](FEATURES.md) for current scope and
[qualification](qualification-0.40.0/REPORT.md) for evidence.

## Using saved states

The chat toolbar has **Save state** and **Saved states**. Save state creates a named, immutable conversation checkpoint. The optional native-state checkbox is enabled only when the mapped runner, local process authority and storage configuration are available. Native caching requires a reviewed restart to enable **Native conversation state storage** in runner controls. A changed runner process can be re-authorized from the dashboard.

Selecting a conversation in the sidebar opens its restore review. **Current conversation** reopens the latest working conversation; named or automatic checkpoints restore as a new conversation. Later source messages remain intact. The dialog flags native state as compatible, incompatible or unavailable, explains the reason, shows saved message/summary evidence, and lets the user choose whether to load compatible native context. Unavailable or failed native restoration still opens the saved conversation data.

A status banner distinguishes conversation restoration, native state loaded with reuse pending, actual cached tokens reused, and rebuilt context. App restart resets any earlier claim that a native slot remains bound. No cache is silently restored at startup.

## Persistence contract

- Existing state.json remains the working conversation record, including periodic writes during generation.
- One latest automatic snapshot is updated after a chat turn or manual compression. Named snapshots are retained independently.
- Snapshots preserve messages (including partial/error and tool-result records), summaries, last system instructions, model/connection identity, request settings and observed runner-setting evidence. Restored branches retain the saved compression policy.
- Global runner flags, sampling overrides and tool permissions are not changed by conversation restoration. Changed settings are flagged; review configuration changes separately.
- Connection credentials are not copied into snapshot configuration. Referenced attachment/output/archive files are included in the portable session bundle where available; see SESSION_BUNDLES.md.
- Interrupted tool activity remains in the transcript. Incomplete API tool-call groups are represented as archived data when reconstructing context; they are never executed by restore.
- JSON envelopes have schema, size, path and integrity checks. Native files have SHA256 and byte/token-count checks before load. A failed native operation does not erase the committed conversation snapshot.

Files on this installation: E:/agent/inferint/desktop-data/sessions/<conversation-id>/auto.json and <state-id>.json; optional binary files in E:/agent/inferint/desktop-data/session-cache/ . A short hybrid-model snapshot can exceed 100 MB because it contains recurrent state/checkpoints as well as attention cache. Native files are not a substitute for conversation records.

## Native cache adapter

Validated adapter: directly identified, locally controlled **llama.cpp b11960**, text-only conversations with tools disabled and no active LoRA adapters. Other runners/builds remain explicitly unavailable and reconstruct context from conversation data. Windows native process control was tested; native Linux restoration is not certified.

Compatibility uses a conservative fingerprint of model/auxiliary/executable content, runner build, observed launch recipe, active context, chat template, instructions/policy and current request/tool settings. Unknown or changed identity disables native restore. File integrity is rechecked immediately before loading. The full conversation is still sent on continuation, so the runner validates the matching prefix; another client or a changed prompt can cause a rebuild rather than cache reuse. This does not promise identical sampled output or mid-generation continuation.

Native capture evaluates a template-derived shared prefix with n_predict=0, then saves the verified idle slot. It derives that prefix from two distinct future user turns, avoiding assumptions about how a template closes completed assistant messages. The saved token count must match the evaluated prefix. No answer or tool execution is appended to the conversation by saving a state.

## Validation

130 automated tests pass. The live Qwen3.5-4B CPU integration test passed: reviewed storage enable/restart, approximately 109 MB native snapshot, a second real runner restart, restoration as a branch with the original untouched, exact identifier recall, **122 cached tokens reused**, changed-configuration rejection and corrupted-cache fallback to saved conversation data.

Live reports: E:/agent/runner-lab/live-sessions-0120/result.json . Packaged UI evidence is saved in the session-native-ui and session-portable-ui test profiles. Live tests use an isolated loopback port and preserve the user-facing model server. Long-context/GPU stress, other model families, multimodal state and other runner-native cache APIs remain unvalidated.

Official API reference: https://github.com/ggml-org/llama.cpp/blob/b11960/tools/server/README.md (slot save/restore and zero-predict prompt evaluation).

## 0.12.1 restore provenance

Restore review displays Saved from and Restoring with: recorded model ID, runner type, reported runner version and server endpoint. Matching portable autosaves supply provenance even without a native cache. Missing historical fields remain unknown; a changed destination produces a warning. No server or model is switched automatically.


## 0.13.0 portable bundles

See [SESSION_BUNDLES.md](SESSION_BUNDLES.md) for ZIP64 export/import, attachment recovery, optional native state and the versioned restoration contract. Native cache telemetry that is absent now remains unverified.
