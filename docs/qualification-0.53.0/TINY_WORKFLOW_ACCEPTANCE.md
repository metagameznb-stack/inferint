# Tiny sprite workflow acceptance — source 0.53.0

Checked December 1, 2026 on Windows, RTX 5070 Ti 16 GB, using the existing
ComfyUI Python environment. Installed production remains **0.50.0**. No new
installer, production promotion, reboot or inference-server replacement occurred.

## Implemented scope

The previous display/generation boundary now has four ready profiles and a real,
pinned local BK-SDM-Tiny workflow. One reference-conditioned anchor is generated;
an authored offline rig supplies six animation states/32 frames. One to four
references are accepted, with one chosen anchor rather than identity fusion.
The supplied safety checker is retained and enforced. Model files are pinned
at revision `0364108e53b7f7f4d2585e817a0b7a83dc261cfa` and verified by size/hash.
The complete 16-file download is 1,669,918,123 bytes. The core has approximately
0.53B tensor elements; including the supplied checker, approximately 0.834B.

## Automated checks

- Full JavaScript suite: **1,125 passed**, zero failed/skipped, about 201 seconds.
- Pure CPU Python rig tests: **3 passed**, checking atlas/frame movement,
  transparency/palette, invalid guides and matte/fallback behavior.
- Targeted workflow checks cover all four profile graphs, explicit reference
  mappings, budget/strategy rejection and anchor-prompt transport.
- Real generated PNG imported through `SpriteService` and decoded by Electron
  nativeImage: 1024×512, transparency present, active asset created successfully.

Raw logs and JSON receipts remain local under this qualification folder and
`.cache/sprite-generator`. The portable evidence summary is this document;
model weights, generated pictures, process records and raw logs are excluded
from the private source repository.

## Actual model requests

Both requests ran through Inferint's service and the shared ComfyUI adapter,
using real local weights rather than a simulated image response. The reference
was an authored procedural blue robot. The second reference was a smaller
version of the same character, not an unrelated identity or a real photograph.

| Measurement | Final one-reference run | Two-reference run |
| --- | --- | --- |
| Whole service request | 7,128.49 ms | 5,029.28 ms |
| Model denoising pass | 1.045 s | 0.466 s |
| Node total, including load/rig/unload | 3.741 s | 3.153 s |
| Peak CUDA allocation | 2,341,115,462 bytes | 2,341,115,462 bytes |
| Peak CUDA reservation | 2,684,354,560 bytes | 2,483,027,968 bytes |
| Allocated after unload | 33,554,432 bytes | 33,554,432 bytes |
| Reference chosen, zero-based | 0 | 0 |
| PNG bytes | 21,681 | 21,681 |

The same selected anchor and seed produced byte-identical sheets, SHA-256
`6a3b2273667688c3e5b9399d5443827d599a15ca8b2bb9ae4dbc2b5bf32399bc`.
An earlier one-reference sheet was visually inspected for retained robot
appearance, talking/blinking, thinking effects, success/warning and transparency.
This establishes the pipeline on a simple character, not universal artistic quality.

Model modules moved off GPU after each request. A warm 32 MiB CUDA workspace
remained while the generator process ran, with no measured growth in the second
request. The owned isolated generator was stopped after qualification. No
out-of-memory failure occurred in these runs. GPU admission still requires
4.5 GiB free VRAM and 7 GiB free host RAM, and is not an OOM-proof guarantee.

## Preservation and remaining limits

The dedicated generator used loopback 8190 and its workspace-owned base directory.
Other ComfyUI model directories/custom nodes/configuration were not edited.
Existing inference servers were not stopped or loaded with test models.
Production `desktop-data/state.json` retained SHA-256
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.
The four retained numbered builds remain 0.51.0, 0.50.0, 0.40.0 and 0.38.0.

Three/four-reference graphs passed validation/transport tests but have not had
live model runs. CPU execution, real-person identity fidelity, complex scenes,
arbitrary face-guide placement, cross-machine performance and a packaged
installer are unqualified. Complex backgrounds may retain a portrait window;
manual reference cleanup/guide adjustment can be needed. Motion is a simple
offline rig, not independently generated poses or phoneme-level animation.
The selected model is a small tested candidate, not a proven global minimum.

See [setup and usage](../TINY_SPRITE_WORKFLOW.md) for reproducible commands,
model/license sources and troubleshooting.
