# Inferint 0.30.0 — combined video/audio timeline

Analyse video + audio joins sampled visual findings and one audio-excerpt transcript from the same selected local video and 1–60 second interval. The timeline publishes completed frames before audio decoding/transcription finishes, sorts results by source time and retains source/model attribution. Existing standalone workflows, read-aloud and reviewed draft insertion remain available.

The coordinator verifies source identity across stages, bounds frame count to 1–12, uses a five-minute budget and cooperates with existing speech/vision worker priority. Stop, replacement, revocation, hiding or quitting abort the job and release its decoder/inference. Results from cancelled or replaced work cannot restore cleared evidence; transient encrypted image/audio assets are discarded.

Partial failures are explicit. A silent or unavailable audio stream keeps successful visual findings; a failed visual stage can keep the transcript. Requested but unprocessed frame times and uncovered audio intervals are disclosed. Decimal interval handling preserves exact decoder budgets and displayed end times stay within the source duration. Individual words and continuous motion are not timestamp-qualified by this release.

Technical provenance is retained in optional Evidence details. Add timeline to draft preserves the selected range, chronological evidence, model labels, job status and coverage notes for review, without sending a message or applying an action. Reading entries uses the same Speech routing, voice, output, GPU headroom and idle policy as other Co-work answers.

Qualification records live under `qualification-0.30.0`. They cover bounded/decimal intervals, incremental results, partial and mismatched evidence, cancellation during authorization/transcription/decoding, asset cleanup, silent-video behavior, source replacement, draft authority and read-aloud. Actual MP4/WebM tests also verify a 0.25-second start with exactly 1.5 seconds/24,000 samples of decoded 16-kHz audio. Controlled app tests use recorded/simulated inputs with speaker output muted.

Real Gemma GPU vision and CPU Nemotron recognition passed the combined 12-second clip with the Qwen3.5-4B resident present. Gemma read E42 and identified Q2 in the two generated scenes; Nemotron recognized the historical recorded speech. Qwen answered again after the combined job, and no transient assets remained. See `models-f98fe300/result.json` in the qualification directory. These controlled cases are not a general model accuracy or latency guarantee.

Physical-device, human listening-quality and native Linux qualification remain pending. No new model, downloader or platform-specific capture dependency is introduced.

Recorded checks:

- 688 regression tests passed (`qualification-0.30.0/tests-final.log`), with 57 focused checks passing during development.
- Final packaged Co-work acceptance passed with zero renderer errors (`qualification-0.30.0/cowork-c2508d2b/cowork-release.json`). Its timeline checks cover a common source/range, incremental findings, excerpt timing, draft review, read-aloud, no microphone use, the visible Stop banner, silent-video partial results, source replacement and cancellation during decoding.
- The archive matches all 188 source files; all 495 pinned model/runtime resources match and resolve through relocatable manifests. Exact hashes are in `qualification-0.30.0/package-integrity.json` and `resource-integrity.json`.
- Final packaged Vision/Speech/resident/GPU and idle-unload acceptance passed (`qualification-0.30.0/packaged-928d8ed8/vision-release.json`).

Installed and opened 0.30.0 after retrying an interrupted promotion. The normal launchers target the new release. Conversation and runner-setting hashes were preserved, 0.29.0 remains available, and `.change-backups/before-0.30.0-8f128fef` contains the profile/launcher backup. See `qualification-0.30.0/deployment.json`. The installed Analyse video + audio control and interval instructions were verified through the desktop UI with Co-work disabled and no physical device, selected user video or speaker output started.

See [usage](COWORK.md) and [plan](plans/2026-11-18-video-audio-timeline.md).
