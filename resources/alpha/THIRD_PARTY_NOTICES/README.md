# Bundled third-party notices

Inferint's private evaluation package contains third-party components with their
own terms. Do not remove their notices when copying the package. Inferint itself
has no public source license in this repository.

- Electron's license and Chromium notices remain in `app`.
- JavaScript dependency licenses remain in the packaged application's dependency
  tree. OCR/vision runtime assets are included with the application's pinned bundles.
- llama.cpp and LLVM OpenMP notices remain with the embedding/CPU runtime; the
  llama.cpp text is also copied here.
- NeMo-Speech.cpp's supplied LICENSE, NOTICE, THIRD_PARTY_NOTICES and vendored
  license directory are copied here during packaging, including third-party terms
  that differ from the top-level license.
- Sherpa-ONNX's Apache 2.0 license, Kokoro's supplied license, the Silero license,
  and the relevant model cards are retained here. Model cards and binary library
  licenses are separate; a top-level Apache license does not relicense dependencies.
- NVIDIA model and CUDA terms are saved in readable text, alongside the original
  retrieved HTML as `.source.txt` files. CUDA/Microsoft runtime redistribution is
  subject to the vendors' applicable terms.
- Motion model/runtime and embedding model notices remain in their asset folders.

`sources.json` records URLs, pinned model-card revisions, retrieval time and hashes
of downloaded notices. It is a provenance inventory, not a claim that current
upstream model-card versions identify every converted weight or a legal clearance
of every binary dependency. Original asset pins are retained by the app bundles.

This alpha is for private evaluation. A public redistribution review must check
the exact binaries and any corresponding-source obligations, including native
speech dependencies, rather than treating this notice collection as blanket
permission to redistribute every upstream component.
