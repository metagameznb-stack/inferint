# Capability 4: accurate, low-latency speech input and output

Status: source increment in progress; [English implementation and open gates](speech-increment.md). Goal: reliable dictation, file transcription, readable spoken answers and interruptible voice conversation. Accuracy and latency are independently measured; fast but wrong transcription is not success.

Implementation research: [2026-11-18 local speech investigation](speech-investigation.md). Current owner scope is English first with user-supplied compatible models for other languages; preferred engines remain subject to native qualification.

## Modes and user experience

1. **Push-to-talk dictation:** select microphone, hold/toggle capture, see partial text, correct/finalize and submit.
2. **Transcribe a file/clip:** choose a local/approved web asset, language and optional speaker/timestamp options; preserve text and source times.
3. **Read an answer:** select voice/output device, speed and verbatim versus conversational rendering; pause/stop/seek.
4. **Voice conversation:** explicit session with endpointing, streamed response audio and barge-in. Show listening/thinking/speaking/paused state and a text transcript.

Wake-word/always-listening mode is opt-in and a later gate. Voice cloning, speaker-based authentication, unattended recording and automatic enrollment of other people's voices are outside the initial scope. Speaker labels, if offered, are diarization evidence, never proof of identity or authority.

## Provider architecture and candidates

Separate `ASRProvider`, `TTSProvider`, `VAD/endpointing`, audio capture/playback and conversation-turn control. The resident text model need not be replaced with a speech model. Every binding declares languages, sample rates, streaming semantics, timestamps, device requirements and exact runtime/model/voice hashes.

Owner constraint: another model remains resident on the GPU, and the shared core must remain feasible on Linux. CPU speech is the default resource lane; CUDA speech requires shared-workload qualification rather than isolated timings. Windows and Linux use the same service/protocols with separate native adapters and packages. See [resource and Linux requirements](../../decisions/2026-11-18-speech-resources-and-linux.md).

| Candidate | Proposed role | Friction to qualify |
| --- | --- | --- |
| whisper.cpp | First portable local batch/dictation ASR lane | Model-size/accuracy tradeoff, CPU/GPU backends, endpointing; its documented streaming example is not itself a production turn manager |
| faster-whisper/CTranslate2 | Optional throughput/GPU ASR lane | Python/native runtime packaging and compatible CUDA/cuDNN versions; isolate its environment instead of changing global dependencies |
| sherpa-onnx | Streaming ASR/TTS/VAD candidate lane | Pick and license each model separately; measure locale, timestamps and device/backend compatibility |
| OS speech voices | Basic local TTS fallback candidate | Installed voices/languages and quality vary; advertise as a basic fallback, not identical quality to neural voices |
| Kokoro-82M | Compact neural TTS candidate | Model, voice, phonemizer and implementation are separately licensed/qualified |
| Piper | Optional local TTS candidate | Current engine is GPL-3.0 and voices have their own licensing; distribution decision required before bundling |
| User-selected cloud speech | Optional quality/language lane | Credentials, consent, retention, per-minute/character costs and network latency; no silent fallback |

Primary research: [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [faster-whisper requirements](https://github.com/SYSTRAN/faster-whisper), [sherpa-onnx](https://k2-fsa.github.io/sherpa/onnx/index.html), [Kokoro model](https://huggingface.co/hexgrad/Kokoro-82M), [Piper engine/license](https://github.com/OHF-Voice/piper1-gpl). Kokoro's example pipeline installs eSpeak NG; permissive model weights alone do not settle transitive distribution licensing. Inferint's current package is UNLICENSED, so a redistribution/license decision is a real release prerequisite.

## Capture and STT pipeline

```text
authorized device/asset -> bounded PCM conversion -> echo/noise handling
 -> VAD/endpointing -> provisional ASR -> stable/final segment
 -> user correction/turn commit -> typed user input
```

Capture at a device-supported rate; normalize in a trusted audio worker to the provider's required rate/channel count. Record the source and transform. Initial mic buffer: 30 seconds in memory; session up to 10 minutes before explicit renewal, adjustable by user policy. File jobs can be longer within configured byte/duration limits and resumable segments.

Utterances have a stable ID, ordered segment sequence, start/end times, language, partial/final state and revision. Partial hypotheses are displayed but cannot launch an agent action. Committing a final utterance creates one input envelope; duplicate callbacks/reconnects cannot submit it twice. Do not label translation as transcription. Low-confidence proper names, numbers or command-like text get an edit/review path; confidence values are provider-specific and must not be compared as if calibrated identically.

Whisper-style buffered decoding and true streaming encoders have different semantics. Implement a common transcript contract without claiming that repeatedly transcribing overlapping audio yields exact word timing or zero duplicate text. Deduplicate overlaps using audio time/segment IDs and measured reconciliation. Preserve original-language text if translation is separately requested.

Silence/noise/music can produce spurious ASR output. Use VAD, no-speech checks and held-out noise tests; do not send an invented phrase as a user command. Accents, code-switching, domain vocabulary, background speech and microphone distance are benchmark strata. Optional vocabulary hints are scoped to the selected topic and never contain hidden instructions or credentials.

## TTS and output rendering

TTS consumes committed assistant output segments or an explicitly chosen verbatim selection. Segment at stable sentence/clause boundaries, preserve utterance order and begin synthesis before the full response finishes. Backpressure limits queued audio and supports stop/revoke.

Conversational rendering can omit Markdown markers, summarize large code/tables and pronounce URLs/numbers appropriately, but must show the exact spoken text. Verbatim mode reads the chosen text without a second generative paraphrase. Names, dates, decimal numbers, currencies, abbreviations and mixed-language text require normalization tests. Do not speak tool secrets, hidden reasoning or private channel content automatically. The user chooses whether output goes to speakers, headphones, a remote device or a channel attachment.

Use versioned voice IDs, language/locale, pronunciation settings, rate and audio format. Provider changes must be visible. If the selected voice/language is unavailable, offer a labeled alternative; do not silently switch to a different person's voice or a cloud service. Voice asset provenance/consent and license are retained with the provider binding.

## Conversation state and barge-in

State machine: `idle → listening → finalizing → generating → speaking`, plus `interrupted`, `waiting_user`, `device_lost` and `closed`. Capture and playback can overlap only in the explicit voice-conversation mode with tested echo handling.

Barge-in stops playback/queued audio promptly. It can also cancel response generation after the turn controller confirms a new user utterance, but it cannot reverse an already dispatched external action. Separate spoken-response interruption from task cancellation. Preserve which text/audio was actually delivered; do not pretend the user heard unplayed text or silently mark a side-effecting task cancelled.

The assistant's own TTS must not become a new authenticated user request through microphone echo. Use output-aware VAD/AEC, session correlation and loop guards. Explicit stop/cancel controls are always available in the UI; voice stop is a convenience path whose accuracy is separately tested, not the only emergency stop.

## Permissions, privacy and cross-feature use

Mic access is explicit per device/session and uses the shared device broker/OS prompt. Local file transcription and live capture are independent grants. Raw audio retention defaults off; transcripts are saved only under the selected conversation/source-retention policy. Topic-memory ingestion is separate. The user can inspect/delete utterances and recordings subject to stated export/backup limitations.

Remote web audio uses an authenticated HTTPS session with bounded streaming uploads. It identifies the paired user/session, not the speaker's voiceprint. Incoming Discord/Telegram/email voice notes are untrusted attachments until their transport actor is authenticated under channel policy. A transcription cannot grant more authority than that source actor already has.

Cloud processing requires approval for the provider, data class and output audience. Preserve language and stage timing without recording raw audio in routine telemetry. Device loss or permission revocation stops capture and clears unsent buffers. On restart, do not automatically resume an armed microphone.

## APIs and persistent records

```text
speech.capture.start(deviceId, sessionGrant, mode) -> CaptureSession
speech.capture.stop(sessionId) -> stop receipt
speech.transcribe(assetId | streamRef, language?, options) -> TranscriptJob
speech.synthesize(textSegmentRefs, voiceBinding, renderingMode) -> AudioStream/Asset
speech.play/stop(playbackId, deviceGrant) -> playback receipt

TranscriptSegment: utteranceId, sequence, audio time range, revision,
 text, language, partial/final, uncertainty, speakerLabel?, provider receipt
SpokenSegment: sourceMessage/range, spokenText, voice/version, audio range,
 generated/queued/played/interrupted status
```

Partial ASR and ephemeral streams need not be conversation exports. A retained final transcript links to original audio if retained, otherwise notes that the source audio was intentionally not stored. Existing text histories remain readable; binary audio is referenced through the asset store, not stuffed into a generic text tool response.

## Proposed latency/quality gates

All targets are profile/language-specific and measured warm/cold, with the resident model running:

| Measure | Initial target |
| --- | --- |
| ASR final text after end-of-speech | p95 ≤700 ms on qualified G8 lane; ≤2 s on C lane; includes configured endpointing |
| First TTS audio after stable text segment | p95 ≤350 ms G8, ≤800 ms C |
| Sustained synthesis | Real-time factor ≤0.5 on the qualified lane, with no playback underruns in the standard test |
| Barge-in playback stop | p95 ≤250 ms after confirmed interrupt signal |
| Voice turn to first response audio | p95 ≤3 s only where measured ASR, model TTFT, TTS and device buffering jointly satisfy it |

The end-to-end target is not promised for an arbitrarily slow local LLM or network. Report per-stage timings and degrade with a visible reason rather than hiding latency in endpointing.

Qualification corpus: consented speech with at least 20 speakers, 5 hours across clean/noisy/accent/domain strata for the initial locale, plus silence, music, echo and adversarial “background command” cases. Proposed English launch targets: WER ≤8% clean and ≤18% on the defined office/noisy set; at least 95% critical entity accuracy on a separately scored names/numbers set. Publish per-stratum results; other languages need their own receipts.

TTS tests include at least 200 normalization phrases, blinded intelligibility/naturalness review and long-playback stability. Proposed intelligibility target ≥98% correctly transcribed words and mean naturalness ≥3.8/5 on the defined panel, with uncertainty/sample size reported. No output-clipping, unexpected speaker switch or missing negation in critical prompts.

Finally test: exactly one committed input per utterance under reconnect/restart; no execution from partial ASR; silence does not create a request; no TTS-to-ASR loop; stop/revoke prevents later uploads; offline mode produces no cloud requests; background embedding/video work respects the voice latency budget.
