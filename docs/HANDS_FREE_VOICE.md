# Hands-free voice chat

Hands-free mode lets you speak, pause to send, hear the answer, then speak again
without holding Talk. Push-to-talk remains available and is the default after an
app restart. Nothing starts listening automatically on boot, restore or reload.

## Start a conversation

1. Open chat and expand **Voice controls and settings**.
2. Enable Speech and select your primary model as usual. **Voice & sample** lets
   you choose and hear a speaking voice before starting.
3. Set **Interaction** to **Hands-free**, then click **Start hands-free**. Allow
   microphone access if your browser or operating system asks.
4. Wait for **Listening hands-free**. Speak normally. A pause of about **1.4
   seconds** ends the utterance and sends the recognized text.
5. Inferint answers aloud and listens for your next question automatically.

The microphone indicator and activity meter show that the local microphone is
on. Voice controls stay expanded while a session is active so Stop is visible.
Your typed draft is preserved. Model, voice and device selection still use the
existing Speech services; no new model download is required for hands-free mode.

## Speakers or headphones

With **speakers**, audio detection pauses while the assistant is speaking. It
waits at least 650 ms afterward and requires 400 ms of quiet before accepting a
new utterance. If the room has not settled, the status says **Waiting for quiet
after the reply**. This avoids sending the assistant's voice back as a question.
Wait for Listening before asking the next question.

For spoken interruptions during a reply, use headphones and enable **Voice
interruptions (headphones)** before starting. Speak to stop playback and begin
a new question. You can also interrupt while the model is thinking. Existing
tool cancellation and uncertain-action reconciliation rules still apply; an
interruption does not undo an already completed external action.

Echo cancellation, noise suppression and automatic gain control are requested
from the browser. The browser controls what is actually supported. In particular,
`echoCancellation: true` does not guarantee removal of all local playback, which
is why speaker mode also pauses detection. See the
[Media Capture specification](https://www.w3.org/TR/mediacapture-streams/).

## Stop and privacy

**Stop voice** or **Escape** closes the microphone, cancels the owned voice turn
and stops playback. Changing conversation/model/view, hiding the page, losing
window focus, revoking speech permission or losing the microphone also stops it.
Errors and requests needing Coding setup pause automatic interaction; they do
not approve anything or retry automatically. Start a new session after review.

Sessions expire after **ten minutes**. A host listening lease expires after
15 seconds without a valid heartbeat. The client sends a heartbeat every five
seconds and closes its microphone if a heartbeat cannot complete within eight
seconds. A dropped portal connection therefore cannot keep a session alive
indefinitely. Reconnection does not automatically restart listening.

During silence, audio is examined locally in the browser. It is not continuously
uploaded for transcription. A detected utterance sends the microphone segment,
including up to half a second of preceding audio and its ending pause, to the
selected recognition service. Transcripts and replies are retained as ordinary
chat history. This feature does not create persistent microphone recordings.

## Other chat features and the remote portal

Each detected turn uses the same composer routing, selected attachments, visual
sources, primary model, saved voice and permission checks as push-to-talk.
Coding and tool actions retain their existing review and verification rules.
Visual conversations use a fresh selected-source sample per question rather
than continuous model vision. Changing sources while a turn is being prepared
still rejects stale input.

The full remote portal serves the same hands-free controls and local browser
microphone processing. Use a browser with microphone/AudioWorklet support and a
secure origin, normally the HTTPS portal URL. A remote browser must grant its
own microphone permission and remain in the foreground. Portal availability and
model capabilities still apply; no channel integration is required.

## Limits and troubleshooting

- The small activity gate uses audio level, an adaptive noise floor, crossing
  rate and timing. It is **not a neural speech or intent classifier**. Silence,
  brief taps and high-frequency hiss have regression coverage; sustained music,
  other people and noisy rooms can still trigger it. Use a close microphone,
  headphones or push-to-talk when necessary.
- Speech lasting about 45 seconds is ended automatically. The existing host
  recording ceiling remains independent. Very short/quiet utterances can be
  missed; wait for Listening and speak clearly.
- Buffered audio is bounded to about eight seconds. Slow recognition startup or
  network backpressure stops the attempt with an error instead of growing an
  unlimited queue. No rejected or stale utterance is automatically replayed.
- Recognition stays warm during an authorized hands-free session to preserve
  the first words. Stop releases that lease; existing resource/idle policies
  continue to manage speech models. Cold setup and model replies can still take
  time. Silence does not cause repeated model requests.
- Hands-free is a foreground conversation mode, not a wake word or a background
  assistant. Physical microphones, room acoustics and speaker echo still need
  acceptance testing on the user's hardware. Recorded/muted test success is not
  a guarantee for every room, language or browser.

## Implementation guide

`renderer/voice-activity.js` performs the local activity/timing decision.
`renderer/handsfree-voice.js` owns the browser stream, pre-roll, bounded frame
queue, heartbeat and automatic turn submission. It reuses `speech-capture.js`
for 16 kHz PCM. `renderer/conversation-voice.js` joins that controller to the
existing voice UI and playback events.

`speech/conversation.cjs` binds listener and utterance authority to a current
conversation/session. `speech/desktop.cjs` admits microphone access only for
that live lease or an existing capture grant. `speech/routed-service.cjs` warms
the selected recognizer and bounds its resource lease. Audio still travels
through the existing frame validation, recognition, chat executor and synthesis
paths. The same IPC actions are available through the authenticated full portal.
