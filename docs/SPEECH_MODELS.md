> Included in packaged **Inferint 0.27.0**, with resident-first speech routing and local CPU/CUDA resources. Use `Start-Inferint.cmd`.

# Local speech preview

English recognition and read-aloud use replaceable local model profiles. Open **Speech**, enable local speech, select the recognition and speaking profiles, and warm the models. **Dictate** records until you finish or discard it. Finishing inserts text into the message draft; sending remains an explicit action. **Read aloud** appears on completed assistant answers. **Stop audio** flushes playback, and **Unload models** releases speech workers.

Fresh settings select **Automatic · resident first** independently for recognition and speaking. The selected conversation's live endpoint must advertise audio input for STT and audio output for TTS. Input capability does not imply output capability. Gemma 4 E2B, for example, can handle recognition while a local synthesis model still supplies read-aloud. A confirmed unsupported capability selects Nemotron recognition or Magpie synthesis on demand. Unknown/offline capability leaves automatic routing blocked; choose an explicit source to proceed. An inference failure remains visible and does not silently select another model.

Each source also offers **Use resident model**, **Use local fallback**, and **Use my own / another model**. The last option selects an imported compatible model or another bundled profile, including CPU Kokoro. Existing saved profile selections migrate to explicit custom selections, preserving their compute mode. Select Automatic to opt into resident-first behavior.

Local compute can be Automatic, CPU or GPU. Automatic checks measured NVIDIA GPU memory against the model/codec inventory, a 2 GiB working allowance and a 2 GiB reserve; insufficient or unavailable headroom selects CPU and reports why. Explicit GPU fails visibly if that check fails. A live GPU guard stops owned speech workers if the reserve disappears. These checks reduce contention; they cannot guarantee capacity during arbitrary concurrent model workloads. Kokoro uses CPU. Speech never evicts or reconfigures the resident model.

Owned speech workers prompt after **30 seconds idle**. Choose **Unload now** or **Keep until needed**. Without a response, they unload after another **60 seconds**, or sooner when another function requests their resources. Reusing a worker cancels its prompt and restarts the idle period after that work finishes. A keep response retains it until reused, explicitly stopped, or needed by another function. Active capture/playback retains its worker; cancellation, disable, source changes and manual Unload stop owned work. Resident adapters cancel requests and buffers without terminating the resident server. Resident recognition currently buffers up to **60 seconds**, then transcribes when you finish, without live partial text. Dedicated local recognition retains its streaming transcript. Both paths produce an editable draft that is never sent automatically.

Choose **Voice & sample** from chat or **Choose voice & sample** in Speech to load the speaking model, select a voice and hear a stoppable sample. Recognition and the microphone stay off during voice browsing. Selection is saved per speaking model/provider and applies to samples and subsequent replies. Actual names are used when exposed; otherwise choices are numbered. Playback speed and available input/output devices remain in Speech. See [voice selection and spoken-answer checks](CONVERSATIONAL_VOICE.md#spoken-answer-completeness).

The current native speech bundle targets Windows x64. The shared service is designed for Windows and Linux; Linux native hosts, staging and desktop acceptance are still required. See [resource policy and Linux boundary](decisions/2026-11-18-speech-resources-and-linux.md).

To stage a CPU-only Windows bundle without exposing CUDA profiles:

```powershell
node scripts/prepare-speech.cjs --cpu-only
node scripts/build-speech.cjs
node scripts/stage-speech-profiles.cjs --cpu-only
```

Omitting `--cpu-only` from staging includes optional CUDA profiles. Restaging does not override saved profile selections; choose profiles explicitly if replacing a previously selected CUDA bundle with a CPU-only one.

## Import a model

Put a small JSON manifest beside the model assets, then choose **Import model profile…**. Importing runs a bounded compatibility probe. Select the new profile afterward. Compatibility probing does not certify language accuracy or voice quality.

Example recognition profile:

```json
{
  "schema": "inferint.speech-profile/1",
  "label": "My French recognizer",
  "modality": "stt",
  "engine": "nemo",
  "compute": "cpu",
  "language": "fr-FR",
  "threads": 4,
  "model": "my-compatible-multilingual-model.gguf"
}
```

The `nemo` adapter requires an ASR architecture supported by the installed NeMo-Speech.cpp runtime. A multilingual Nemotron profile can use a supported locale; an English-only model remains English-only even if its manifest names another language. The UI displays the declared language. Model quality needs a real language-specific check.

Example synthesis profile:

```json
{
  "schema": "inferint.speech-profile/1",
  "label": "My compatible Magpie voice",
  "modality": "tts",
  "engine": "magpie",
  "compute": "cuda",
  "language": "fr-FR",
  "threads": 4,
  "voice": 0,
  "model": "magpie.gguf",
  "codec": "nanocodec.gguf",
  "tokenizer": "tokenizer"
}
```

The `kokoro` adapter accepts a compatible ONNX bundle with `root`, `modelFile` and a speaker index in `voice`. That folder must contain `voices.bin`, `tokens.txt`, `lexicon-us-en.txt`, and `espeak-ng-data` along with the model file. It currently uses the installed CPU runtime.

All asset paths are relative to the manifest and stay inside its directory. Imports reject executable code, links and unsupported fields. Runtime, model and supporting assets are pinned and checked before use. A file extension alone does not establish compatibility. A model using a new architecture needs a new adapter. Cantonese support requires a model that explicitly supports Cantonese.

## Preview limits

This increment covers dictation and manual read-aloud. Full-duplex conversation, wake words, file transcription, automatic reply reading and cloud speech are outside this increment. Raw microphone audio is not retained. Transcripts become saved conversation content only through the ordinary draft/send workflow.

English read-aloud normalizes common numbers, dates, money, decimals and version strings before synthesis, and shows the exact spoken text. Number/date normalization is an Inferint layer because the native Magpie Windows runtime lacks its optional Sparrowhawk normalizer. Domain-specific pronunciation and ambiguous written formats need listening tests.

The engineering evidence uses one historical recording, generated speech, controlled negative inputs and a recorded Chromium microphone. Physical microphones, output devices, broad accents/noise, human naturalness and representative maximum-context chat workloads require independent qualification. No release WER or end-to-end latency guarantee is established by these checks.

## Routing implementation and evidence

Resident routing uses bounded authenticated loopback requests, matched model identities, live capability rechecks and cancellation. It supports llama.cpp input-audio chat and its native /tts float PCM stream, plus NeMo-compatible transcription/synthesis endpoints advertised by /v1/models capability entries. Arbitrary OpenAI-compatible servers that omit this metadata require explicit resident selection and a compatible audio API. The shared routing and HTTP audio code is platform-independent; the bundled local native workers remain Windows x64. Linux workers and desktop acceptance remain pending.

[Real routing qualification](qualification-speech/routing-813e6a6d/result.json) verified GPU Nemotron/Magpie beside Qwen3.5-4B, successful resident chat with speech loaded, 30-second idle unloading without stopping Qwen, resident Gemma transcription without a secondary recognizer, and real resident Magpie HTTP synthesis. This is a small execution sample, not a broad accuracy/latency guarantee. The Gemma recording finalized in about 349 ms in that run. [Desktop acceptance](qualification-speech/app-9cc360a7/result.json) verified native CPU recorded-microphone dictation, voice selection, streaming playback, editable drafts, revocation, compatible-model import and crash cleanup (about 319 ms finish-to-draft in that run). Physical audio and human voice-quality testing remain separate.

Co-work can transcribe a selected local-video audio excerpt without a microphone grant. It uses the same STT routing, compute and idle policy. Excerpts are limited to 60 seconds and decode silently in real time; see [Co-work](COWORK.md).
