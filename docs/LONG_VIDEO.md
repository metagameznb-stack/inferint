# Longer local-video analysis

Choose a local MP4/WebM in Co-work. For a range longer than one minute, enable
**Segmented analysis**, choose the range and up to 120 visual samples, then choose
**Analyse video + audio**. Segmented mode is selected automatically for files
longer than a minute. Existing file limits remain: 1 GiB, two hours and 16 million
decoded pixels. Standalone visual sampling still accepts up to 12 frames.

The runner alternates selected visual observations with bounded audio chunks.
Audio chunks stay at or below 60 seconds and share up to one second of boundary
context. Phrases may repeat across chunk boundaries; no uncertain deduplication
or word-level alignment is claimed. Decoding runs silently in real time, so long
ranges take time. Each chunk reuses the selected resident/local/custom recognition
route; frames reuse Vision routing. Work remains sequential and uses the existing
resource reserve and idle/unload policy.

Results appear incrementally. **Pause after current operation** waits for the
current frame request or audio chunk, then releases processing. **Resume analysis**
continues the same selected source without repeating completed evidence. Pause is
session-only: it does not survive app exit or source replacement. **Stop and close
video** cancels decoding/inference immediately and clears that source's results.

Search the timeline for literal words or phrases. Search uses Unicode-normalized
text, without another model, and shows 25 entries per page. **Preview at …** opens
a silent still frame at the timestamp from the selected video. Pause processing
before previewing because the decoder is shared. Preview is timestamp navigation,
not continuous playback or a motion-understanding claim.

Completed audio chunks can be read aloud. **Add timeline to draft** includes ordered,
attributed evidence for review and never sends a message. Results remain in this
session unless explicitly added to a draft. Source replacement, Stop, revocation
or quit invalidates old previews and resume requests.

Coverage distinguishes completed frames/chunks, failed intervals, pending frames
and exact decoded audio gaps. A codec tail can leave a short uncovered interval at
the end of a file; that remains a partial result rather than invented coverage.
Visual samples do not establish events between frames. Transcript timestamps apply
to chunks rather than individual words. One failed chunk does not discard earlier
or later successful evidence.

Jobs have a bounded time budget, at most 120 visual samples and 350,000 characters
of evidence. Exceeding the text budget stops further decoding/inference; oversized
drafts are rejected explicitly. No file is uploaded, downloaded, opened as code or
sent to a microphone. The shared JavaScript implementation remains portable;
native Linux worker/codec availability still needs native qualification.

Qualification covers two-hour planning/bounds, generated media longer than one
minute, real local recognition and routed vision, pause/resume, search, previews,
cancellation and source binding. It does not claim a two-hour human accuracy study.
