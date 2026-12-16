# Linux speech M2 acceptance (2026-12-16)

Host: Evo X2 / Strix Halo, Ubuntu 24.04. Toolchain: .NET SDK 10.0.404, node v24.14.0.

## Staged bundle (.cache/speech, gitignored)
- sherpa-onnx v2.0.1 linux-x64 shared — sha256 532c45bbd41036d83cd70606797529aa8086c2053395a58967736c727625b120
- NeMo-Speech.cpp 0.3.0 linux-x86_64-cpu — sha256 255f12b722ab15b2a38a51cf125d56e3fa97058b528f7e895b39d6a473deb06e
- kokoro-int8-multi-lang-v1_0 — sha256 72c347230107ef8a31098ec4d468a605244beef5f1ed00db97efa13518800653 (identical pin to Windows)
- nemotron-speech-streaming-en-0.6b q8_0 — sha256 d9a01898d2a611c8764e23a1c2f45e70bbd5a425dc4de93692ac951dd603812d (identical pin to Windows)
- silero-v6.2.0.gguf — re-derived on Linux from documented provenance
  (ggml-org/whisper-vad @ 9ffd54a1 -> NeMo-Speech.cpp 20999cc9 convert_model.py,
  NumPy 2.5.5 + gguf 0.19.0): byte-identical to the Windows pin
  (1,240,224 bytes, sha256 7adbffd75f1de85b20a03c1c8960f2c43d8129995f0581b1c1804d50e39cb661).
- Magpie models pulled via `nemo-speech pull magpie` (same pinned revisions as Windows).
- bundle.json target linux/x64; profiles: english-stt-cpu, english-tts-cpu, english-tts-kokoro.

## Roundtrip acceptance (production worker classes)
- TTS: KokoroWorker + sherpa 2.0.1 -> 3.75 s @ 24 kHz, RTF 0.35 (tts-kokoro.wav).
- ASR: NemoWorker + Nemotron 0.6B q8_0 (CPU) transcribed the TTS output:
  "The easiest thing in the world is to lose touch with someone." — word recall 12/12, PASS.
- ASR startup 1.55 s, transcription 222 ms.

## Parity statement
Same engine versions (sherpa-onnx 2.0.1, NeMo-Speech.cpp 0.3.0) and identical
hash-pinned model files as the Windows bundle -> voice quality/perplexity parity
is structural, not approximate. Windows-side behavioral re-verification on real
hardware remains an owner step (TheComputer SSH currently refused).
