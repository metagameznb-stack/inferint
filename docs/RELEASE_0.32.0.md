# Inferint 0.32.0

Adds conversational voice to Prompt: start an explicit session, hold Talk, release
to send and hear the completed reply. Talk interrupts playback or an owned pending
reply. Stop/Escape, view or conversation changes and revocation cancel the session.
Typed drafts are preserved; transcripts and answers use normal chat persistence.

Uses existing resident/local/custom speech routing, CPU/GPU reserve controls and
idle policy. The microphone is active during recording; the first release uses
push to talk and synthesizes after answer completion. See
[CONVERSATIONAL_VOICE.md](CONVERSATIONAL_VOICE.md) for controls, bounds and scope.
