# Alpha step 1: source review checkpoint

Intended distribution build: **0.54.0-alpha.1**. Application source version:
**0.54.0**. This checkpoint freezes source for review; it is not a packaged or
approved tester release.

## Identity

- Review branch: `codex/alpha-0.54.0`.
- Immutable source tag: `v0.54.0-alpha.1-source`.
- Parent: `8c51e129d2fe382eecb521f3d05b3766018f89fb`.
- The commit targeted by the source tag is the exact review snapshot.
- The final distribution tag `v0.54.0-alpha.1` is reserved for the subsequently
  qualified package. Packaging changes must use new commits, not move this tag.

## Included changes

This snapshot adds the 0.54 avatar controls to the existing harness: three bundled
fictional starters; reference-image/static use; documented PNG/JSON import;
optional pinned CPU/Vulkan Klein setup and twelve-frame generation; authorized
model resource handoff, checkpoints and restoration; and durable recovery.

The display supports a frame beside the prompt, a separate resizable window with
sharp/smooth enlargement, and a proportional translucent conversation background.
The companion has an avatar-only bridge, follows the app lifecycle, saves its size
and receives state changes while the main chat is hidden.

Included source assets are the small original starter PNGs, manifests and
provenance. Private photos, generated user avatars, model weights, runtime
downloads, test profiles, credentials, installers and raw logs are excluded.

## Verification

The complete source-freeze run passed **1,145 tests**, with zero failures,
skips or cancellations, in **245.66 seconds**. Command:

```powershell
node --test --test-concurrency=4 --test-timeout=120000 test/*.test.cjs
```

The staged-file audit accepted 58 source/document/asset files and confirmed that
the four binary additions are original starter PNGs, totaling 1,202,241 bytes.
No release-preparation scripts or alpha-launcher files are changed. Production
data remains at SHA-256
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.

Earlier scoped evidence remains in [avatar acceptance](AVATAR_ACCEPTANCE.md) and
the [sanitized results receipt](results.json): actual GPU generation, native
llama.cpp checkpoint/restoration, and real source-app controls/restart. These do
not establish packaged or clean-PC qualification.

## Review boundary and remaining steps

1. **Source freeze:** this checkpoint and its commit/tag.
2. **Release packaging:** pending review. Add starter assets to the generated
   release resource list and integrity checks; correct alpha build/profile labels.
3. **Standalone candidate:** pending. Build, independently extract and verify it.
4. **Packaged acceptance:** pending. Exercise the supported workflows, including
   generation and model/context restoration inside the actual packaged app.
5. **Independent Windows smoke test:** pending. Include a CPU-only path.
6. **Tester documentation:** pending. Refresh the shipped support matrix,
   instructions, known issues and test checklist.
7. **Distribution and feedback:** pending. Prepare private delivery, checksums,
   notices and reviewed diagnostic/bug-report instructions.

Work stops after step 1 for user review. No release-preparation script, alpha
launcher, packaged build, installed production data or startup policy is changed
by this checkpoint. Production remains **0.50.0**.

This step creates a local source commit and annotated tag. It does not publish a
GitHub release or deliver an alpha package to testers.
