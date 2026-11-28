# Live visual conversation

Enable Speech recognition, speech output and microphone access in **Speech**. In **Co-work**, select one source: open the isolated co-browser, choose a listed PC window, or start the webcam preview. Then choose **Start visual conversation**. Hold Talk until Listening, speak, and release. Each question requests one fresh observation after transcription, obtains a brief Vision analysis, sends the spoken question plus labeled evidence to the conversation model, and reads the completed answer aloud. The Co-work microphone selector applies to these voice turns.

The panel shows the selected source, microphone state, current phase, transcript, latest answer, and expandable timestamp/provider/hash evidence. The normal conversation retains the question and attached evidence. Typed drafts are left untouched. Prompt retains its ordinary voice conversation controls.

Vision follows the configured resident-first, Gemma fallback/explicit, or compatible custom route. STT and TTS follow their independent Speech routes. The shared GPU reserve and idle policy still apply. No extra permanent GPU model is added.

“What changed?” compares the current sampled image with the previous visual voice observation's reported summary, timestamp and image hash. It does not compare two raw images or monitor continuously. Model descriptions and changes can be wrong or incomplete; evidence is labeled untrusted. External chat tools are withheld for visual voice turns, and the pipeline neither proposes executable controls nor applies them. User-selected Co-work actions retain their separate observation-bound review flow.

Hold Talk again to interrupt an answer or pending visual turn. **Stop voice** ends microphone capture, analysis and speech. **Stop selected target**, changing the selected source, a relevant capability revocation, changing conversation/model/view, hiding the app, or losing focus stops the voice session or invalidates its in-flight result. Stop voice alone leaves an explicitly started webcam preview/selected target available; use its own Stop control to close it. Late frames and model answers cannot become a new turn. A stale or failed visual observation produces an error without silently sending a text-only question.

Sessions last up to ten minutes; utterances up to sixty seconds. Visual analysis has a ninety-second deadline. Evidence is sampled at question time, not while the microphone remains continuously open. A webcam must already be explicitly started; starting voice never enables a camera or changes the selected target.

Shared JavaScript orchestration supports portable browser/camera clients. Windows native PC capture has Windows qualification; Linux native PC adapters and end-to-end Linux execution remain unqualified. Automated acceptance uses local fixtures, a recorded fake microphone and a fake webcam; physical devices are not activated in the normal profile.
