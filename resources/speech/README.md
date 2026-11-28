# Speech assets

The small `silero-v6.2.0.gguf` sidecar is derived from the MIT-licensed Silero VAD model. Its SHA-256 is `7adbffd75f1de85b20a03c1c8960f2c43d8129995f0581b1c1804d50e39cb661` (1,240,224 bytes; verify the actual byte size when restaging).

Source: `ggml-org/whisper-vad`, revision `9ffd54a1e1ee413ddf265af9913beaf518d1639b`, file `ggml-silero-v6.2.0.bin`, SHA-256 `2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987` (885,098 bytes). Conversion uses NVIDIA NeMo-Speech.cpp v0.3.0, commit `20999cc921d2b14aa58708f61756a8b2e787ba20`, `convert_model.py silero --outfile silero-v6.2.0.gguf --from-whisper-ggml silero-v6.2.0.bin`. The development converter used NumPy 2.5.5 and gguf 0.19.0 in an isolated workspace package directory. The desktop runtime requires neither Python nor these conversion dependencies. Keep the accompanying Silero license.

Larger models and native dependencies are staged privately under `.cache/speech` by `node scripts/prepare-speech.cjs`. That script verifies publisher-pinned archive/model hashes and uses the verified native runtime's pinned model index for Magpie. It does not enable speech, grant microphone access, or change machine PATH settings.

Complete source setup on Windows:

```powershell
node scripts/prepare-speech.cjs
node scripts/build-speech.cjs
node scripts/stage-speech-profiles.cjs
```

Launch the source app with `Start-Inferint-Source.ps1`, open Speech, enable local speech, then warm the selected models. Model setup remains a source preview. An installed release requires a portable asset bundle, notices/model-license inventory, clean-machine qualification, and a separate release decision.
