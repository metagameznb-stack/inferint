# Visual co-working execution plan

Requested 2026-11-18: plan, implement and qualify web co-browsing, PC assistance, local video analysis and sampled live assistance. Preserve local inference, resident-first routing, compatible custom models, GPU headroom and the 30-second prompt / 60-second unanswered idle policy. Keep work, binaries, caches and qualification profiles on E:.

## Deliverable and milestones

1. Shared observation/session core: typed observations, session/target/epoch binding, bounded evidence and reviewed actions, cancellation, latest-frame queue and explicit coverage. Reuse the existing vision worker without replacing the still-image session. No model output grants control or starts capture.
2. Web co-browsing: an explicitly opened isolated Chromium window, page structure plus screenshots, observed element IDs, navigation/scroll/click/type, fresh-observation checks and post-action verification. Never attach to a personal browser profile. The existing Chrome/Edge page-share helper remains a separate path. Permissions, downloads, new windows and dangerous protocols stay unavailable in this window. External URLs and page text are untrusted.
3. PC co-working: explicit selected-window capture, Windows accessibility adapter with window/PID/process-identity checks and bounded native controls. Screen/window observation uses Electron capture; native input stays behind a platform adapter. Selected target only; app/window disappearance, changed observation requires another observation. Native PC actions use target-bound accessibility patterns instead of global keyboard/mouse input; activation is best effort and the target is rechecked afterward. Any future coordinate/keyboard adapter must additionally enforce foreground identity. Linux can report observation/control availability independently; no Windows tests count as Linux native qualification.
4. Video files: bounded local MP4/WebM decoding in a network-denied Chromium sandbox, timestamped sampled frames, per-frame visual observations, optional bounded local STT for selected audio intervals, coverage/gaps and cancellation. No external media URL, playlist/DRM downloader or claim that sparse frames establish continuous motion.
5. Sampled live assistance: user-started selected browser/window session, visible armed/stop state, changed-frame suppression, a newest-only pending queue, processing timestamps and gaps, bounded session duration. Capture never rearms after restart. Coordinate speech/vision scheduling without unbounded queues or preloading another model.
6. Qualification and deployment: deterministic policy/identity/cancellation tests; actual isolated Electron browser/page actions, capture, media decode and broker integration; real local-model observations alongside the saved resident LLM; bounded video/audio fixture tests; native owned-process cleanup; full regression, source/resource integrity, packaged acceptance and normal-profile backup/update. Preserve prior executable and conversation/runner hashes.

## Scope of this first delivery

User-guided local assistance with reviewed concrete actions and explicit capture sessions. Each proposed click/type/navigation is tied to a captured observation; applying an action always rechecks the target and observes the result. No unattended desktop sweep, credential entry, authentication automation, terminal execution, arbitrary script execution, public posting, payments, file deletion or background recording. The assistant can describe/guide when an action is unavailable. Live mode observes; it does not create an unrestricted autonomous action loop.

Initial bounds: one selected target and one analysis job, 10-minute live sessions, at most one waiting fresh frame, 2-second minimum sampling interval, bounded pixel/image sizes, at most 12 video frames per job and bounded audio excerpts. Model outputs and extracted page text stay untrusted and require deliberate draft insertion. State is session-only unless the user adds evidence to the chat.

## Acceptance criteria

- A controlled local page can be opened, observed, linked/scrolled/typed into through reviewed actions, and the changed page verified. Manual input/navigation invalidates old proposals.
- A selected fixture window can be captured and accessible controls observed. Native actions cannot escape its identity, operate password fields or act on stale bounds. A missing/unsupported adapter is reported accurately.
- A generated clip produces correctly ordered timestamps and visible sampled evidence; malformed media, decode budgets, cancellation and source changes are rejected. Audio transcription and visual evidence carry separate coverage.
- Live sampling drops stale work, reports changed/unchanged frames, stops promptly and never captures another window implicitly.
- Same worker routing/resource policies continue to apply; busy speech receives priority, with cooperative between-frame scheduling rather than accumulating work.

## Primary API references

Electron webContents: https://www.electronjs.org/docs/latest/api/web-contents
Electron capture: https://www.electronjs.org/docs/latest/api/desktop-capturer/
Electron scoped sessions: https://www.electronjs.org/docs/latest/api/session
Electron custom protocols: https://www.electronjs.org/docs/latest/api/protocol/

## Execution log

- Plan recorded before implementation. Existing base: Inferint 0.26.0, still-image OCR/VLM, page-share browser helper, local STT/TTS and shared idle manager. Full interactive browsing, PC control and video decoding are absent at baseline.

- Implementation finding: Windows restricts foreground activation by helper processes. The PC adapter therefore dispatches only bound UI Automation patterns, with exact identity and a second snapshot check; it does not inject global mouse/keyboard input when activation is unavailable.

- Shared sessions, isolated co-browser, Windows PC pattern adapter, bounded local video/audio decoding and sampled live assistance implemented. Source-app acceptance passed browser clicks/typing/stale-action rejection, reviewed suggestions, PC fixture actions, live sampling, sampled video and file-audio transcription without microphone access.
- Real Qwen resident and simultaneous Gemma secondary checks passed browser/PC/video fixtures; Qwen supplied the correct reviewed Increment action and remained responsive with Gemma loaded. Results: ../qualification-0.27.0/models-925edec3/result.json. Codec checks passed actual MP4 and WebM decoding/seeking.
- Packaged testing caught and corrected the unpacked executable path and Electron single-call protocol registration. Cooperative speech interruption/resumption is a separate final acceptance case. Native Linux PC control, webcam capture, unrestricted autonomous interaction and full-motion/web-stream analysis remain outside the delivered Windows first version.

- Delivered and installed 0.27.0. Final packaged Co-work acceptance includes real speech interruption/resumption and all four workflows. Full regression: 660 passed; final affected checks: 39 passed. Source/resource integrity passed. Normal-profile history/runner hashes preserved; prior release and backup retained. See ../RELEASE_0.27.0.md for exact evidence and platform/coverage limits.
- Delivered 0.28.0 webcam and microphone extension: selected video-only preview, on-demand/sampled vision, editable dictated questions, independent grants, track cleanup, startup cancellation and explicit microphone-off status. Final packaged device checks, 665 regression tests, 35 focused checks, real resident/Gemma simulated webcam cases and model/idle acceptance passed. Final status-only changes are bound to the accepted runtime through source/archive continuity. Normal-profile history and runner settings were preserved; see ../RELEASE_0.28.0.md. Physical-device and Linux qualification remain pending.
