# Conversational voice

Enable speech from the **Prompt** composer or **Speech**. Source/model, device,
voice and speed preferences are available in Speech settings. In chat, **Voice & sample** opens the voice picker without leaving the conversation. In Prompt, choose **Voice
conversation** to start through the existing service; **Voice controls and settings**
expands its controls. In **Push to talk**, starting checks permissions without opening the microphone. Choose **Hands-free** for automatic turns; Start then opens the microphone after preparing recognition. See the [hands-free guide](HANDS_FREE_VOICE.md).

The composer also has **Dictate**, **Cancel dictation** and **Stop audio**. Dictation
adds recognized text to the current draft for review; it does not send automatically.
Changing conversations cancels draft dictation. **Read aloud** on completed answers
plays through the existing synthesis service while remaining in the chat view.
Default speech models and compute preferences are unchanged. Hands-free listening requires an explicit, session-bound microphone lease.

Hold **Talk** until the status says **Listening**, speak, then release to send.
The microphone closes while transcription finishes. The host sends the recognizer's
transcript through the same Auto/Chat/Coding composer router as typed input, using
the queued files, image-analysis mode and explicit source-tool choice. Ordinary Chat
reads the completed assistant answer. The transcript and reply are saved as normal messages;
an existing typed draft remains unchanged. Coding follows the normal objective and
workspace/command approval. If setup is needed, the request is saved and **Review
saved Coding request** opens that workflow. After approval, the voice turn follows
the same execution and cancellation path and speaks a saved host status based on
actual task verification. Source changes while recording reject submission and
preserve the unsent transcript. The composer can restore that question for review.

Live visual sources selected in the composer work with both typed and spoken
questions. Selected webcams/windows/browsers get one fresh frame per question; video
uses explicitly labelled sampled frames. **Detach visual source** stops the selected
source. Webcam preview can remain in chat; leaving that view stops its tracks.
After restore/import/restart, capture requires explicit source reselection. Advanced
Co-work settings remain separate, while the question and evidence use the shared
composer/router. Uploaded audio files use STT without acquiring a microphone grant.

Hold Talk again to interrupt playback or cancel an in-flight reply and begin a new
utterance. **Stop voice** or **Escape** cancels recording, pending recognition,
the owned composer turn (Chat or Coding) and playback. Releasing before microphone startup completes
discards that attempt. Holding longer than 60 seconds discards the utterance.
Sessions expire after ten minutes and never restart automatically.

Talk supports pointer/touch holding and keyboard **Space** or **Enter** while
focused. Push-to-talk and optional hands-free modes are available. Hands-free supports
automatic turn endings and spoken reply interruption with the headphones option;
it is not a wake word or an automatically started background listener. The microphone indicator shows capture state. Leaving Prompt,
changing conversation/model, losing app focus, hiding the app, speech revocation or
renderer loss stops the relevant voice activity. Late results cannot resume it.

Recognition, synthesis and the resident LLM retain their existing routing,
CPU/GPU reserve and idle/unload policies. Recognition capture and synthesis remain serialized; the hands-free browser
monitor can remain active locally while they work. No extra voice model is introduced. The first turn can wait for cold model startup, and
synthesis starts after the assistant answer completes. A failed recognition sends
nothing; a synthesis failure leaves the text answer available.

Conversation/turn IDs bind host-owned transcripts and message IDs. The renderer
cannot supply arbitrary text to the voice-send or voice-speak endpoints. Voice
diagnostics use the existing metadata-only component logging; transcript and answer
content follow ordinary conversation retention instead.

Windows qualification uses a recorded fake microphone and controlled endpoints,
plus the saved local Qwen model and actual CPU recognition/synthesis. These checks
do not certify physical microphone/speaker quality or native Linux workers.

## Spoken-answer completeness

Spoken Chat answers are instructed to answer every part of the question before extra explanation, preserving requested identifiers, numbers and negations. For a requested **error/status code** explicitly identified with one unique value in the attached evidence, the shared chat executor checks that the final answer includes that literal. Missing or ambiguous source values are not guessed. This check covers prepared attachments and legacy visual-voice evidence.

If the answer omits that code, the executor retains a hidden failed draft and makes **one** tool-free correction attempt within the existing context/output/cancellation budgets. A second omission produces a visible voice error and withholds playback. Rejected drafts remain in protected checkpoints but do not become final conversation history or read-aloud answers. Transport interruptions do not trigger this repair.

English speech also spells explicitly labelled alphanumeric error/status codes (for example, **Error E42 → Error E four two**) to reduce ambiguous synthesis. The written answer keeps the original code.

This is a narrow completeness check, not general factual validation. Other requested facts and decision wording rely on the model and source quality. A code appearing in an answer does not prove the surrounding explanation is correct. Coding requests keep their existing verified task-status speech path.

## Choosing and hearing a voice

1. Enable speech, then expand **Voice controls and settings** in chat and choose **Voice & sample**. Speech settings also has **Choose voice & sample**.
2. The picker loads only the selected speaking model. It does not warm recognition, request microphone access or send a model prompt.
3. Choose a voice. **Play sample** reads a fixed local sample containing ordinary speech, an amount and a backup-preservation instruction. **Stop sample** interrupts it. **Done** or Escape closes the picker and stops the sample.
4. The selection is saved for that speaking model/provider. Samples, read-aloud and subsequent conversational replies use it; each playback keeps one speaker for all segments.

Use **Load voices** if the speaking model changes or unloads. Actual server-provided names are shown when available; otherwise voices are honestly numbered. A model exposing only one voice has one choice. A saved voice no longer exposed by the model falls back to its first available voice. Choosing a voice stops an active voice conversation before opening the picker; start the conversation again afterward. Existing typed drafts are preserved. Output device and speed still come from Speech settings.
