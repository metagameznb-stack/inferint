'use strict';
// Linux qualification for the staged speech bundle: proves the Magpie TTS host
// resolves libnemo_speech_tts.so from the archive's lib/ directory (the 0.3.0
// Linux layout ships it beside its GGML/llama dependencies, not in bin/) and
// that the Nemotron STT worker boots through its supervisor. Writes WAV and a
// JSON receipt under .cache/speech/qualification/.
const fs = require('node:fs/promises'), path = require('node:path');
const { KokoroWorker, NemoWorker, wav } = require('../src/speech/native.cjs');
const root = path.resolve(__dirname, '../.cache/speech');
const bin = path.join(root, 'nemo-cpu/nemo-speech-0.3.0-linux-x86_64-cpu/bin');
const modelRoot = path.join(root, 'magpie-models/nvidia/magpie_tts_multilingual_357m/19806879b16d3f2ccf28fb112b1bcd16a3c7923e');
const codec = path.join(root, 'magpie-models/nvidia/nemo-nano-codec-22khz-1.89kbps-21.5fps/fc00890b604aa2de298d2641ffc6c5f6caf8c4d7/nemo_nano_codec_22khz_1.89kbps_21.5fps.decoder.f16.gguf');
const out = path.join(root, 'qualification');

async function tts() {
  const audio = [];
  const worker = new KokoroWorker({
    worker: path.resolve(__dirname, '../src/native/InferintMagpie'),
    runtime: bin,
    model: path.join(modelRoot, 'magpie_tts_multilingual_357m.v2607.f16.gguf'),
    tokenizer: path.join(modelRoot, 'tokenizer'),
    codec,
    threads: 4, language: 'en',
  }, { onAudio: (row) => audio.push(Buffer.from(row.data, 'base64')) });
  const result = { kind: 'magpie-tts' };
  try {
    result.startup = await worker.start();
    audio.length = 0;
    const row = await worker.synthesize('Local speech is ready.', { speaker: 0 });
    const bytes = Buffer.concat(audio);
    await fs.mkdir(out, { recursive: true });
    await fs.writeFile(path.join(out, 'magpie-linux-0.wav'), wav(bytes, row.sampleRate));
    result.synthesis = { ...row, audioBytes: bytes.length, rtf: row.wallMs / 1000 / (row.samples / row.sampleRate) };
  } catch (error) { result.error = error.message; }
  finally { worker.close(); }
  return result;
}

async function stt() {
  const bundle = JSON.parse(await fs.readFile(path.join(root, 'bundle.json')));
  const profile = bundle.profiles.find((p) => p.id === 'english-stt-cpu');
  if (!profile) throw Error('english-stt-cpu profile missing from the staged bundle');
  const worker = new NemoWorker({
    supervisor: bundle.hosts.supervisor?.path,
    executable: path.join(bin, 'nemo-speech'),
    model: profile.model, vadModel: profile.vadModel,
    compute: 'cpu', threads: 4, language: 'en',
  });
  const result = { kind: 'nemo-stt' };
  try {
    await worker.start();
    result.info = worker.info;
    result.booted = true;
  } catch (error) { result.error = error.message; }
  finally { try { worker.close(); } catch {} }
  return result;
}

(async () => {
  const results = [await tts(), await stt()];
  await fs.mkdir(out, { recursive: true });
  await fs.writeFile(path.join(out, 'speech-linux.json'), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
  if (results.some((r) => r.error)) process.exitCode = 1;
})().catch((error) => { console.error(error); process.exitCode = 1; });