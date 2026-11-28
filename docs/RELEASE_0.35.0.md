# Inferint 0.35.0

Adds visual conversation in Co-work. Select a webcam, PC window or isolated co-browser, start visual conversation, then hold Talk and release to ask. Every utterance obtains a fresh image through the selected Vision route, attaches timestamped evidence to the conversation, and reads the completed conversation-model answer aloud. The panel shows source, microphone state, transcript, answer and evidence details. Ordinary Prompt voice remains available.

Subsequent questions can compare the current image with the preceding visual observation's reported summary. This is sampled assistance, not continuous video monitoring or a comparison of two raw frames. Model descriptions remain untrusted estimates. The pipeline withholds external chat tools and never dispatches computer controls; existing Co-work action review remains separate.

Interruption, Stop, source changes and relevant capability revocation cancel owned work and reject late results. Vision/STT/TTS routing, GPU reserve, model idle prompts and metadata-only diagnostics remain shared. Typed drafts and saved conversations are preserved. See [usage and limits](VISUAL_VOICE.md) and the qualification receipts in `qualification-0.35.0`.

Windows browser, PC and recorded fake-webcam/microphone flows are qualified independently from real local Qwen/Gemma and STT/TTS model execution. Linux native PC and end-to-end Linux qualification remain outstanding. Keep 0.34.0 for rollback.
