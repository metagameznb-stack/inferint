# Linux speech M1 smoke evidence (2026-12-16)

Host: Evo X2 / Strix Halo, Ubuntu 24.04, .NET SDK 10.0.404, node v24.14.0.

- Runtime: sherpa-onnx v2.0.1 linux-x64 shared (sha256 532c45bbd41036d83cd70606797529aa8086c2053395a58967736c727625b120)
- Model: kokoro-int8-multi-lang-v1_0 (sha256 72c347230107ef8a31098ec4d468a605244beef5f1ed00db97efa13518800653)
- Worker: src/native/InferintSpeech (net10.0 linux-x64, self-contained)
- Result: ready {sampleRate:24000, speakers:54}; 3.75 s synthesis (90000 samples),
  22 PCM chunks, firstAudioMs 1323, wallMs 1332; waveform RMS 1751 (speech-like).
- Gate: 1582 tests / 1560 pass / 0 fail / 22 platform skips.
- win-x64 cross-publish from Linux: clean (SpeechHost/MagpieHost/SpeechSupervisor .exe).
