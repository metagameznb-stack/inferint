# Conversational voice

Enable speech from the **Prompt** composer or **Speech**. Source/model, device,
voice and speed preferences remain in Speech settings. In Prompt, choose **Voice
conversation** to start through the existing service; **Voice controls and settings**
expands its Talk/Stop controls. Starting checks permissions without opening the microphone.

The composer also has **Dictate**, **Cancel dictation** and **Stop audio**. Dictation
adds recognized text to the current draft for review; it does not send automatically.
Changing conversations cancels draft dictation. **Read aloud** on completed answers
plays through the existing synthesis service while remaining in the chat view.
No default speech models, compute preferences or capture permission rules change.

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
focused. This release uses push to talk; it has no wake word or always-listening
speech interruption. The microphone indicator shows capture state. Leaving Prompt,
changing conversation/model, losing app focus, hiding the app, speech revocation or
renderer loss stops the relevant voice activity. Late results cannot resume it.

Recognition, synthesis and the resident LLM retain their existing routing,
CPU/GPU reserve and idle/unload policies. Speech stages run sequentially; no extra
voice model is introduced. The first turn can wait for cold model startup, and
synthesis starts after the assistant answer completes. A failed recognition sends
nothing; a synthesis failure leaves the text answer available.

Conversation/turn IDs bind host-owned transcripts and message IDs. The renderer
cannot supply arbitrary text to the voice-send or voice-speak endpoints. Voice
diagnostics use the existing metadata-only component logging; transcript and answer
content follow ordinary conversation retention instead.

Windows qualification uses a recorded fake microphone and controlled endpoints,
plus the saved local Qwen model and actual CPU recognition/synthesis. These checks
do not certify physical microphone/speaker quality or native Linux workers.
