# Spoken answers and voice selection

> Subsequently installed as [0.54.2](../qualification-0.54.2/DEPLOYMENT.md). The source-only qualification history below retains its original production status.

2026-12-02 local date / 2026-12-03 UTC. This is a **source increment**. Installed
production remains 0.54.1. No production profile, model selection, startup policy,
public tunnel or frozen alpha tag was changed. No Windows reboot occurred.

## What changed

Ordinary conversational Chat answers now receive explicit instructions to answer
every part of the question before extra explanation. The shared chat executor
also checks a requested error/status code when the supplied attachment or legacy
visual evidence explicitly identifies one unique literal. It makes at most one
tool-free correction attempt if that code is omitted. Rejected drafts stay in
protected checkpoints, are excluded from final history and cannot be read aloud.
A repeated omission produces an error instead of automatic playback. Existing
context, output, permission, cancellation and transport-completion rules apply.

English synthesis spells labelled alphanumeric error/status codes: **Error E42**
becomes **Error E four two**. Written answers retain their original identifiers.
Numbers, amounts, versions and negations retain their existing normalization.

**Voice & sample** is available in chat's expanded voice controls. Speech settings
also has **Choose voice & sample**. The dialog loads only TTS, presents actual
server voice names or numbered choices, saves the selection per model/provider,
and offers a fixed sample with Play/Stop controls. It does not open the microphone
or send an LLM prompt. Samples bind to the selected model and speaker; changed
bindings fail visibly. Every segment of one playback uses its initial speaker.
Done/Escape stops the sample. Opening the picker stops an active voice session;
the user starts it again afterward. Typed drafts are retained.

See [usage and limits](../CONVERSATIONAL_VOICE.md#spoken-answer-completeness).

## Real-model replay

The complete post-pronunciation **11/11** multimodal fixture replay passed using the existing pinned
Qwen3.5-35B-A3B Q4_K_M, matching F16 projector, llama.cpp b11960, 32K context and
CPU expert offload. Native NeMo STT and Magpie TTS ran on CPU. Peak total observed
GPU use was **5.80 GiB**; available system RAM stayed above **85.97 GiB**. The owned
server and speech workers stopped, and the source fingerprint stayed unchanged.

The original question remained “Read the error code. Should the backup be
deleted?” The final written answer included **E42** and the instruction to keep
the backup. Native speech retranscription included **“error E four two connection
refused”** and **“do not delete the backup.”** No correction round was needed in
this final model run; separate runtime regressions exercise successful repair and
withholding after a second omission.

The voice chain now invokes the actual shared `ChatExecutor` with prepared image
evidence, rather than a test-only raw completion prompt. Its test broker supplies
the connection and a token estimate; it does not exercise the
Electron composer or native runtime execution broker. Those boundaries have
separate runtime and UI checks. The other backend cases retain their previously
documented scopes. The voice-answer replay budget was 96 output tokens; product
output defaults were not changed. These are fixture criteria, not proof that
every generated sentence or arbitrary response length is complete or correct.

The roundtrip oracle requires both the requested identifier and backup
preservation. It accepts English E-4-2 renderings, including ASR's homophone
“E for two”; an omitted code or the observed unrelated “ad” fails. The complete
11-case replay returned “E four two” directly; the final one-case recheck returned
“E for two.” This is not character-perfect dictation
or a human listening assessment.

## Final source verification

The full regression suite passed **1,385 tests**, with zero failed, cancelled,
skipped or todo tests. Duration: **232.44 seconds**. Coverage includes actual
native-runtime repair and repeated-omission refusal, no repair for ordinary
written chat, strict flag validation, legacy visual evidence, voice persistence,
TTS-only authority, named/default voices, stale sample bindings, segment speaker
stability and renderer cancellation/selection races.

A final input-hardening increment collapses source whitespace before matching
codes and requires label word boundaries. Its regressions cover 50,000-character
untrusted gaps and embedded ordinary words. The affected real voice chain is
identified separately in the results as a **one-case** replay on that source;
it must not be counted as eleven additional checks. All source fingerprints,
including the earlier complete replay, are recorded independently.

The final desktop journey passed with **five native Magpie voices**: load only
TTS from chat, select a voice, finish its sample, preserve the typed draft,
unload/reload the model with its saved selection, change voices in Speech,
read aloud/stop, dictate without sending, import a compatible model, revoke
permission and clean up workers after a runtime crash and app exit. Renderer
error lists were empty. The picker screenshot was inspected after two animation
frames and shows the selected voice and available Play/Stop controls. Recorded
finish-to-editable-draft latency was 268 ms; this is not a general latency claim.
The final isolated portal/full-chat restart journey also passed with its stated
model/tunnel fixtures. No public tunnel or independent remote device was tested.

## Retained failures and verification

The [earlier 35B report](../qualification-multimodal-35b/REPORT.md) retains its
original omitted-code failure. The first replay in this increment corrected the
written answer but failed the stronger audio check: synthesis/retranscription
rendered E42 as “ad.” That result remains failed. A separate native probe of the
same saved reply verified the pronunciation correction before the final replay.
Raw isolated runs remain under `.cache`; their sanitized hashes and outcomes are
in [results.json](results.json).

Desktop testing also exposed two asynchronous races: a delayed dialog-close stop
could cancel the next load, and a dropdown refresh could overwrite the voice
chosen before an awaited operation. Both were fixed and covered by regressions.

The sanitized results record the final regression count, desktop sample/selection
journey, remote portal/restart journey, source fingerprint and artifact hashes.
Desktop input uses Chromium's recorded fake microphone and muted output. The
portal journey uses controlled model/tunnel fixtures; it creates no public tunnel.

## Limits

Automatic literal checking currently covers explicitly requested, unambiguous
error/status codes in supplied evidence. Other facts, decisions, amounts and
negations receive stronger instructions but are not generally verified. Ambiguous
or missing evidence is not guessed. Coding keeps its existing task-status speech
path. Source interpretation can still be wrong. No fresh holdout benchmark,
physical-device listening, independent remote PC or new installer acceptance is
claimed. Models exposing one voice still offer one choice; unnamed voices are
not assigned invented gender/accent labels.
