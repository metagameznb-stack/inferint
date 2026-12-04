# 35B multimodal setup qualification

> Historical pre-fix result. The later [spoken-answer and voice-selection increment](../qualification-spoken-answers/REPORT.md) retains these failures and records a separate successful 11/11 replay after repair and pronunciation changes. Installed production remains unchanged.

2026-12-02 local date, completed 2026-12-03 UTC. **Mixed result: 10 of 11 real-model
backend checks passed.** A spoken-answer completeness failure was reproduced and
retained. Separate desktop, portal/restart, decoder and focused source checks
passed. [Sanitized results, failed runs and hashes](results.json).

Production remains 0.54.1. No installed archive, production model selection,
startup policy, public tunnel or GitHub remote was changed. Windows was not
rebooted. Only qualification tools and test drivers changed in this increment.

## Actual setup

The same Qwen3.5-35B-A3B Q4_K_M model and pinned llama.cpp b11960 used for the
[text coding stress replay](../qualification-coding-reliability/MODEL_35B_A3B.md)
ran with CPU expert offload and **32,768-token context**. Its matching F16 vision
projector was added from the same
[published revision](https://huggingface.co/unsloth/Qwen3.5-35B-A3B-GGUF/tree/bc014a17be43adabd7066b7a86075ff935c6a4e2).
The projector is 899,283,648 bytes, SHA-256
`a516ab92e8240da4734d68352bdfba84c16e830ee40010b8fac80d69c77272ff`.
Download and launch each verified that pin. The model/projector pairing and GPU
offload follow the [pinned server's multimodal interface](https://github.com/ggml-org/llama.cpp/blob/8642541b2/docs/multimodal.md).

The running server advertised vision input, and its actual image responses were
checked. The same endpoint reported no input/output speech capability. Automatic
speech routing therefore used the existing **NeMo/Nemotron 0.6B STT** and
**Magpie 357M TTS** profiles. Their compute selection was explicitly CPU for this
backend run. Speech and vision workflow switching retained the resident model
while releasing/reloading idle secondary workers under the existing policy.

The private test runtime used an ephemeral valid encryption key. It did not
exercise production OS-key recovery. Fixtures were trusted generated PNGs and
recorded/generated audio; no personal camera, screen or microphone was captured.

## Real-model checks

| Check | Outcome |
| --- | --- |
| Screenshot: E42 and backup preservation | Passed |
| Invoice number and total | Passed |
| Chart: highest quarter and value | Passed |
| Shapes, colors and left/right ordering | Passed |
| Blank image: no invented text | Passed |
| Small invoice text and reference identifier | Passed |
| Transcribe printed instructions as image content | Passed |
| Native two-image invoice/chart request | Passed |
| Shared chat attachment preparation, primary answer and original/answer reopening | Passed |
| Recorded speech capture, review requirement and automatic STT/TTS routing | Passed |
| Spoken question → STT → vision → chat → TTS → STT roundtrip | **Failed answer completeness** |

The first seven checks used the actual `ChatAttachments.prepare` and
`VisionService.analyzeFrame` resident path. Each verified the input hash and
selected the 35B resident model; no secondary vision worker loaded. All seven
responses reported terminal `stop`. Observed first-token times ranged from
**3.0 to 7.9 seconds**. This small synthetic corpus is not a general accuracy
benchmark or a near-32K-context test.

The backend chat reopening check used shared storage and attachment modules plus
a real primary-model completion. It did not invoke the Electron composer or
`ChatExecutor`; separate UI evidence is listed below. Likewise, the native
two-image request tests the server API rather than a two-file composer gesture.

## The remaining failure

The spoken input was “Read the error code. Should the backup be deleted?” STT
returned “Read the error code should the backup be deleted.” The vision response
included **E42**, the connection-refused message and the instruction to preserve
the backup. The final primary-model reply correctly said to keep the backup but
**omitted E42**. It did not satisfy both requested details.

A separate chain-only diagnostic replay reproduced the omission. It retained
the question audio, recognized question, visual evidence, raw chat reply,
synthesized answer and retranscription. The latter confirmed that real TTS and
STT completed successfully, while preserving the same incomplete answer. There
was no observed transport truncation or missing-modality error. The combined
quality gate remains failed; its assertion was not weakened to obtain a pass.

The next quality improvement is to retain requested identifiers, amounts and
negations when reducing visual evidence to a spoken answer, with a check that
all parts of the question were answered. This experiment does not establish a
general automatic completeness detector or a production fix.

## Desktop and portal checks

| Journey | Evidence and limits |
| --- | --- |
| Vision desktop | Passed: actual sandboxed normalization, CPU WASM OCR, crop/original preservation, native secondary-model routing, cancellation, permission revocation and abrupt-runtime cleanup. The resident endpoint was a controlled model fixture. |
| Speech desktop | Passed: actual native STT/TTS, voice selection, editable dictation without automatic sending, read-aloud/stop, model import, revocation and crash cleanup. Input used Chromium's recorded fake microphone and output was muted. |
| Full portal client and restart | Passed using model and tunnel fixtures over the isolated local test setup. No public Tailscale/Funnel connection or independent remote PC was exercised. |

Desktop render-error lists were empty, and native workers were confirmed gone
after quitting. The speech UI's observed finish-to-editable-draft latency was
277 ms for its recorded fixture; this is not a general device latency claim.

The initial legacy UI attempt raced automatic environment discovery. A subsequent
attempt clicked image import while its control was still disabled. The drivers
now wait for discovery/control readiness and explicitly choose their owned test
endpoint. Application guards and discovery behavior were left unchanged.

## Media and regression checks

- **99 focused regressions passed**, zero failed/cancelled/skipped, covering chat
  attachments, vision, speech, visual voice, permission/cancellation behavior and
  portal contracts. Duration: 2.87 seconds.
- Actual Chromium **MP4 and WebM** decoding passed: distinct frames at 1.5 and
  7.5 seconds and bounded audio extraction as 16 kHz mono PCM.
- Actual audio-file decoding passed for **WAV, MP3, M4A, OGG and FLAC**, including
  offline 16 kHz PCM conversion, duration and non-silent energy checks.
- Decoder tests used fresh marked profiles, preserving earlier qualification
  outputs. They establish decoding/sample extraction, not video reasoning,
  speaker identification, musical understanding or real-camera quality.

The initial new backend driver supplied its encryption key as a Buffer where the
runtime requires a hexadecimal string, and flooded the streaming recognizer with
recorded frames. Both failures are retained in the evidence. The corrected driver
uses the expected key format and paces PCM on its sample clock. Encryption and
stream backpressure safeguards remain enabled.

## Resources and scope

Peak total GPU use in the full real-model run was **5.80 GiB of 15.92 GiB**;
system-available RAM stayed above **85.9 GiB**. These are whole-system readings.
No OOM or resource stop occurred. All observed speech workers and each owned
inference server stopped with confirmation. Product source hashes stayed stable
during each model run. Production state SHA-256 remained
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.

Physical microphone/speakers/camera, arbitrary real-world imagery, long video,
real remote-network access, independent machines and a new packaged installer
remain outside this qualification. The reproduced spoken-answer omission remains
an open quality finding.

## Reproduction

Use the locally pinned model configuration, including a projector file/SHA-256
entry, and choose a new output directory:

```powershell
node scripts/qualify-coding-reliability.cjs --run --config .cache/multimodal-35b-config.json --output .cache/multimodal-new-run --context 32768 --model-id qwen35-35b-a3b --cpu-moe --task-minutes 10 --multimodal
```

Add `--multimodal-chain-only` for the focused diagnostic replay. It is explicitly
labelled as a subset and cannot stand in for the eleven-case run. The scripts
require staged, pinned local assets and download nothing during qualification.
