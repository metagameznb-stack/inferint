# Visual co-work

Inferint 0.30.0 includes a Co-work workspace for guided web/PC assistance, sampled live observations, spoken answers and combined local video/audio evidence. All inference uses the existing Vision and Speech selections. No target opens or starts capturing automatically after restart.

## Start

Open Co-work and choose Enable visual co-work. Choose the conversation/model in Prompt; configure Automatic/resident/Gemma/custom sources in Vision and recognition in Speech. Unknown/offline resident capability still needs an explicit local choice. Models load on demand and retain the shared GPU-headroom checks and 30-second idle prompt / 60-second unanswered grace period.

## Browse together

Enter a public HTTPS URL and choose Open co-work browser. This opens a separate isolated Chromium window with a fresh session, not an attachment to your personal Chrome/Edge profile. Its session is cleared on close. The existing page-share browser helper remains available separately in Web research.

Refresh observation captures the selected browser view and bounded page structure. Ask about observation explains the captured state; Suggest next action returns one proposed action. Review its target and text, then choose Apply reviewed action and observe. You can also select an observed control and review a click, text entry or scroll yourself. Application-driven navigation is supported by proposals. Each action rechecks the page and observes the result; a changed observation is not proof the overall task succeeded. Manual input or page changes invalidate stale proposals. This first delivery supports one co-browser window and no automatic new tabs/downloads.

## Work with a PC window

List PC windows, select one and observe it. The Windows adapter uses UI Automation controls for reviewed clicks/text entry and captures that selected window. It checks the HWND, PID, process start, executable identity and fresh accessibility state. It uses bound accessibility patterns rather than global keyboard/mouse injection; foreground activation is best effort. Password controls are omitted/masked; actions in windows containing password controls are unavailable. Some applications expose no usable controls or do not support PrintWindow capture; this is reported rather than silently choosing another window. The native Windows adapter has controlled-fixture qualification, not a broad application success-rate certificate. Linux native PC control remains unavailable.

## Sampled live assistance

Start sampled observations explicitly, with a 2–30 second target interval and a session of at most 10 minutes. Inferint displays a persistent LIVE/Stop banner; the co-browser title also identifies live viewing. Live mode observes and answers; it never applies proposed actions. Unchanged images are suppressed and only the newest waiting frame is retained under load. Counts and timestamps show what was actually processed. Capture/model latency can exceed the requested interval. Speech takes priority: visual work yields and retries a fresh frame afterward, including an unchanged frame after speech ends. Stop ends scheduling and model analysis; a bounded OS capture already in progress can finish and be discarded. Hiding/minimizing the workspace stops live mode, and restarting never rearms it.

## Webcam and microphone

In Co-work, choose a webcam and Start webcam preview. This replaces the selected visual target and requests video only. Preview does not load a vision model; use Ask about observation, OCR, or Start sampled observations to analyse frames with the existing resident/Gemma/custom routing. Webcam observations have no control actions. The camera uses bounded 1280-pixel PNG snapshots, never records a video file, and ends after ten minutes. Stop webcam releases the device; Stop live assistance ends analysis while leaving the preview on. Stop selected target, leaving Co-work, hiding the app, revocation, disconnect and quit release the camera.

For voice questions, first enable recognition and microphone in Speech and choose its recognition source. Choose a microphone in Co-work, Dictate question, then Finish question. Transcription replaces the editable question (up to 1,000 characters); review it before asking or starting a new live session. The existing live session keeps its original question. Cancel discards dictation. Microphone and camera are independent, and speech takes inference priority. Chat dictation and spoken assistant replies remain available through Speech. Device/model choices persist independently; capture sessions never restart automatically.

Camera and microphone permission checks are bound to the main app document and active sessions. The isolated co-browser cannot request either device. OS device permissions and hardware availability still apply. The shared camera/microphone code uses Electron MediaDevices and AudioWorklet without a Windows-specific capture helper; Linux hardware/native-worker qualification remains pending.

## Spoken answers

Enable speech output and choose its source, voice, output device and speed in Speech. Choose Read aloud on a retained Co-work answer or video-frame result; Read transcript aloud reads the selected video's transcript. The Text being read section shows the normalized utterance with its source caption. Action proposals read their explanation. Playback never applies a proposed action or sends chat.

Speech output uses the result's original conversation for resident routing and the existing local/custom fallback settings. It does not require the microphone or recognition to be enabled. Reading starts only on a deliberate click; sampled live results are never automatically spoken. Speech yields/reclaims resources through the shared worker policy.

A fixed Stop audio banner appears while loading or speaking, including when the answer is far down the page. Stop cancels model startup and queued/playing audio. Dictation interrupts speech before opening the microphone; leaving Co-work, removing the source, disabling its capability, hiding the app or changing speech settings also stops the relevant playback. Delayed responses and audio from cancelled requests cannot restart playback.

## Local video

Choose a local MP4 or WebM file (up to 1 GiB, two hours and 16 million decoded pixels), choose a time range and 1–12 samples, then Analyse sampled frames. The first delivery analyses still frames at disclosed timestamps; intervening events and continuous motion are not observed. Decoding stays in a network-denied Chromium sandbox with bounded seeks and a five-minute analysis budget. MP4/H.264/AAC and WebM/VP8/Opus fixtures were tested on this Windows Electron build; other codec/container combinations can be unavailable.

For an audio transcript, enable Speech recognition, choose a start and up to 60 seconds, and transcribe the excerpt. It decodes silently in real time, using local/resident STT without requesting microphone permission. Visual and audio coverage are separate. Stop and close video cancels its job and releases decoder/buffers. This version has no web-media downloader, playlist/DRM handling or full-motion video model qualification.

## Combined video/audio timeline

Choose a local video, select a 1–60 second range and 1–12 frames, then choose Analyse video + audio. Enable Speech recognition first. Visual findings appear incrementally, followed by a transcript decoded silently from the same video interval. Audio decoding runs in real time. The existing resident/Gemma/custom Vision and Speech choices apply; no microphone is requested.

The timeline sorts visual frame points and the audio excerpt by source time. Its status shows completed frames, audio availability, unprocessed sample times and any uncovered audio interval. A missing or failed modality leaves the successful evidence available as a partial result. Evidence details retain content hashes; source names, ranges and model labels remain visible. Frame sampling does not establish continuous motion, and transcript timing applies to the excerpt rather than individual words.

Read aloud works on completed timeline entries. Add timeline to draft inserts ordered, attributed evidence and its coverage notes for review; it never sends a chat message. The regular Add evidence to draft action also includes the combined timeline without duplicating standalone video rows. Stop and close video is always available in a fixed progress banner during combined analysis. It closes decoding, cancels inference and clears the selected video evidence. A combined job has a five-minute limit and waits briefly for active speech or vision work.

The standalone Analyse sampled frames and Transcribe audio excerpt actions remain available. Starting either returns to their separate result view.

## Evidence and scope

Add evidence to draft inserts attributed, timestamped, untrusted text for review; it never sends a chat message or imports topic memory automatically. Observation frames and audio excerpts use transient encrypted runtime assets for inference and are deleted after the request; session images/cookies/decoder handles close on stop, revocation or quit. User-added drafts follow normal conversation retention.

Actions require a deliberate review of one concrete step. There is no unrestricted autonomous desktop loop, arbitrary script/terminal action, automated credential entry, or automatic posting/payment workflow. Direct human use of the selected application remains separate from model proposals.

[Execution plan](plans/2026-11-18-visual-cowork.md), [spoken-answer plan](plans/2026-11-18-cowork-speech.md), [timeline plan](plans/2026-11-18-video-audio-timeline.md), [release qualification](RELEASE_0.30.0.md). The shared browser/media/session code uses Electron/JavaScript. Native Linux model workers and desktop input/capture qualification still need a Linux environment; Windows tests do not certify Linux.

## Longer ranges

[Segmented longer-video analysis](LONG_VIDEO.md) extends the combined path up to two hours with bounded overlapping audio chunks, session pause/resume, timeline search and timestamped frame previews. The short path above remains available. Standalone visual sampling accepts up to 12 frames; segmented combined analysis accepts up to 120. See [0.33.0](RELEASE_0.33.0.md).
