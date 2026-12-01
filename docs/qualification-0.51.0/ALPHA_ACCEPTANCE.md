# 0.51.0-alpha.1 Windows acceptance

This is a private, unsigned portable evaluation package. Installed production
remains 0.50.0. No reboot, startup enablement, production promotion or message to
testers was performed.

## Package and integrity

- Artifact: `E:/agent/inferint/.cache/alpha-test-0.51.0/Inferint-0.51.0-alpha.1-win-x64.zip`.
- ZIP64 size: 6,295,655,587 bytes.
- ZIP SHA-256: `20df7bd2797a9708d0f557b6c79c608f2e2e3220eb825aa089697594453ef1c6`.
- App archive SHA-256: `edb119769736e84ae8452e0ea6f5ae0f3aa39a1297d8b8aedfc66dffef5806b7`.
- 315 source files, 40 schemas and 519 resource pins checked against source/pins.
- 646 payload files, 7,651,454,604 bytes; 648 ZIP entries including inventory/checksum.
- Independent staging and extraction used actual copies, with no payload hardlinks.
- All extracted payload hashes and the final ZIP checksum verified.
- Separate alpha launcher/data home, offline instructions, notices, support matrix,
  checksum verifier and optional acceptance script included. No personal setup,
  credentials, conversations or user chat-model weights were packaged.

The ready-to-run extracted copy is in
`E:/agent/inferint/.cache/alpha-test-0.51.0/extracted`.
Its `Start-Alpha.cmd` launches the preview with its own data home. The redundant
staging copy and two redundant test-model/runtime copies were removed after proof
was recorded. The final acceptance fixture, original model and receipts remain.

## Executed checks

The final full test suite passed **1112/1112**, with zero failures/skips. The initial
13 disk-related failures and the subsequent fragile native audit assertion failure
are retained in historical logs. The audit assertion now checks actual redaction
fields rather than scanning arbitrary IDs/timestamps for the digits `1024`.

The independent payload and independently extracted ZIP each passed two packaged
acceptance phases. Tests used a Qwen3.5-0.8B Q4 CPU model, 4 threads, 2048 context,
one sequence, zero GPU layers and a 64-token output preset. A fresh marked profile
and a distinct port were used for extracted acceptance. The target app's PATH was
limited to Windows system paths; the payload did not use checkout Node/Python.

Verified behaviors:

1. A wrong API credential is rejected; an explicit correct fixture key connects.
2. No-server fallback and missing executable rejection work through the UI/IPC flow.
3. GGUF selection and profile saving work; a cancelled Start does not launch.
4. An occupied endpoint is preserved; the unrelated occupant is not stopped.
5. Inferint launches its owned native CPU server, discovers/approves it and applies
   the mapped request preset before real inference.
6. Closing/reopening retains the completed reply and saved profile. A distinct new
   assistant reply finishes after restart before the owned server is stopped.
7. The checksum verifier accepts intact content and rejects a changed payload file.

Native file selections and confirmation responses were simulated. Windows device
permissions, physical microphone/camera interaction and other hardware/driver
configurations were not exercised by these onboarding recipes.

## Production protection

Production `desktop-data/state.json` remained at SHA-256
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.
The production launcher still selects 0.50.0. Alpha startup does not register the
production notification shortcut or enable startup supervision.

## Remaining external acceptance

This is a same-host isolated-profile and relocation qualification. An independent
clean Windows machine, missing system prerequisites, organization application/script
policy, real device permissions and a range of GPUs/servers/models remain for alpha
testers. No Linux/macOS, universal GPU, reboot/start-on-boot, every 2 GiB PDF, native
KV restore or MTP/speculative-decoding effect qualification is implied. See the
[support matrix](../ALPHA_SUPPORT_MATRIX.md) for precise scope.

The notices collection retains upstream terms/provenance. It is not a public
redistribution clearance for every native dependency. No public release was made.

## Local evidence

Machine-readable receipts/logs are generated and ignored by Git. Source-controlled
documentation preserves the binding and practical limits:

- `package-integrity.json`, `resource-integrity.json`, `alpha-package-manifest.json`.
- `unit-tests-final.log`, `native-settings-retest.log`.
- `alpha-staging.log`, `alpha-distribution.log`, `alpha-extraction.log`.
- `alpha-candidate-acceptance.log`, `alpha-extracted-acceptance.log`.
- `.cache/alpha-test-0.51.0/extracted-acceptance/profile/alpha-onboarding-{1,2}.json`.
- `disk-audit.json`, `related-disk-audit.json`, `alpha-status.json`.
