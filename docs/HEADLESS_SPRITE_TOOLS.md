# Headless Sprite Tools

Host-side drivers for the pinned FLUX.2 Klein generator (`stable-diffusion.cpp`
master-1163-0915ceb, see `src/sprite/assets.json`), used to produce and qualify
sprite sheets **without Electron**. These tools complement — they do not replace
— the in-app generation path (`sprite-generate` IPC → `src/sprite/service.cjs`),
which remains the only supported way to generate inside the harness.

Qualified on Linux (Ryzen AI MAX+ 395, RADV GFX1151 Vulkan, ~5–9 s per 512×512
4-step frame; 1024×1024 masters ~30 s). The CPU backend works as a slow reference
path (~90 s/frame). The prebuilt ROCm Linux binary is pathological on gfx1151
(sampling never completes); use the source-built Vulkan `sd-cli` (cmake
`-DSD_VULKAN=ON`, build with `-j4` under memory-capped workers).

## Tools

- `scripts/avatar-sheet.cjs` — runs the repo's exact 12-case avatar recipe
  (`src/sprite/workflow.cjs` prompts + edit-template chaining, frame 0 from the
  character reference + bundled `resources/sprite/starters/style.png`, frames
  1–11 chained on `0.png`). Optional extra cells via a cases JSON reuse the same
  edit-template so identity stays locked.
- `scripts/motion-sheet.cjs` — body-motion loops: one animation loop per
  mood/action, 5 stages each (grid = STAGES columns × MOODS rows so each row
  reads as one loop). Starter template:
  `resources/sprite/cases/motion-6moods-5stage.json`. Frame count is exactly
  STAGES × MOODS — the anchor prompt doubles as idle stage 0.
- `scripts/sprite-postprocess.py` — deterministic post-processing (below). Requires Pillow.

Common env: `INFERINT_FLUX_ASSETS` (model dir, default
`~/.cache/local-models/flux2-klein`), `INFERINT_SD_CLI` (sd-cli binary; default
`sd-cli` on PATH — pass an absolute path for the Vulkan build),
`GEN_SIZE` / `CELL_SIZE` / `COLUMNS` / `ROWS` / `STAGES`.

All three emit `manifest.json` in the repo's `inferint.sprite-sheet/1` format.
**Always validate with the repo's own validator** (never eyeball):

```bash
node -e "require('src/sprite/manifest.cjs').manifest(require('<out>/manifest.json'), {width: W, height: H})"
```

Format budget (enforced by `src/sprite/manifest.cjs`): cells ≤ 512×512,
columns/rows ≤ 32, ≤ 128 frames, sheet ≤ 4096×4096, sheet PNG ≤ 5 MB.

## Canonical-first workflow (preferred for character sheets)

Sheet-chaining the 12-case recipe works, but for a custom character the
canonical-first path produces visibly better sheets:

1. **Canonical**: generate ONE neutral character from the reference photo
   (flat magenta background so results are chroma-keyable). Generate 3–4 seeds.
2. **Characteristics checklist QA per candidate** — before any bulk work:
   glasses, hair/bangs, wardrobe colour + cut, chest shading, figure, background,
   no text/glyphs. Seed choice silently drops characteristics; pick the seed
   that passes ALL items, not the prettiest. Inspect at FULL resolution (or a
   16× zoom for small details) — downscaled montages hide artifacts, and vision
   review at 512 px hallucinates small metallic details (see fidelity notes).
3. **Frames**: generate each animation frame INDEPENDENTLY with the canonical as
   the `-r` reference; only eyes/eyebrows/cheeks/mouth + small head/shoulder
   motion change. Do not attempt single-pass multi-cell strips (placement/scale
   drift and garbled cells on this model).
4. **Deterministic post-process** (`scripts/sprite-postprocess.py`): palette snap
   to the canonical's 32 colors (no dither), chroma key of the canonical bg with
   a soft edge, block-MODE downscale to the native cell (default 128) — never
   nearest-neighbour, which muddies details when the model's pixel grid is not
   exactly cell-aligned. Prefer these deterministic steps over prompt engineering
   for consistency.

## Fidelity gate (noted characteristics must survive)

- **Bold characteristics** (glasses, hair shape, wardrobe colour/cut, cleavage
  shading, figure) generate reliably and are confirmed by the checklist.
- **Small metallic details** (e.g. septum piercing) are NOT reliably generated at
  this scale — the model renders a soft pale blob, not a metallic ring, and
  512 px review hallucinates a piercing from it. Verify at 16× zoom; for
  must-have small details use a deterministic overlay asset or omit (subpixel at
  128 native anyway).
- **Wardrobe readability**: black V-necks shrink into a dark blob at 128; a
  medium gray V-neck stays legible while chest shading still reads. Prefer mid
  tones for dark-colored garments.
- **Chest shading phrasing**: "clean simple darker shading in the center of the
  chest below the V neckline" + a no-stray-marks clause. Explicit anatomical
  terms render as broken glyph scratches.
- **Hair**: pin "one flat solid black shape, clean silhouette edges, no hair
  highlights/shine marks" — highlights invite garbled gray glyphs on the bangs.
- **Edit-chain drift**: accessories pinned in the anchor can still vanish on
  chained edits; re-pin them in the edit suffix for loops that must keep them.

## QA gates before delivery (cheap, pure PIL)

- Brightness band: all frames in one narrow band (PIL `ImageStat` on a small
  resize). An anchor that is an exposure outlier causes a visible pop at every
  loop seam — regenerate ONLY the anchor with a bright frame as second reference.
- Motion present: min adjacent-frame mean-abs-diff > ~0.4 (no static frames);
  loop closure < ~1.6× max intra-loop motion for `loop: true` sequences.
- Repo-validator manifest check + vision review of the packed sheet.
- Do NOT use global color-histogram intersection as an identity metric — it
  measures exposure/framing, not identity. Identity = brightness band + vision.

## Qualification record (bounded summary)

Raw job artifacts stay on the QA host (`~/.cache/local-models/flux2-klein/jobs/`);
this section is the committed summary.

- 2026-12-09: 30-frame motion sheet (6 moods × 5 stages, 1920×2304 @ 384 cells)
  generated and QA-gated (brightness band, motion/closure, validator, vision
  review) via the motion-sheet workflow; anchor exposure outlier fixed by
  regenerating the anchor only.
- 2026-12-09: canonical-first 12×10 sheet (13 sequences @ 128 native) with
  palette snap + chroma key + block-mode grid; gray-shirt canonical (seed 31337)
  passed the characteristics checklist where two other seeds silently dropped
  items; chest shading clean at 128.
- 2026-12-09: gray-canonical 30-frame sheet v2 (review iteration): talk and
  thinking stage wording softened after review — mouth-amplitude mad dropped
  2.15–2.85 → 0.78–1.72 and the thinking-row warp spike 4.99 → flat 0.86–1.07;
  the verified wording is now in the starter template
  (resources/sprite/cases/motion-6moods-5stage.json). Lesson: state amplitude
  caps explicitly ("stays small, only slightly more open") and cap each stage
  at one subtle change — gaze+tilt+chin-tuck stacking warps faces.
- Vulkan `sd-cli` qualification: see
  `docs/evidence/cross-platform-audit-2026-12-09/image-pipeline/EVIDENCE.md`.

## Platform notes

- These drivers invoke `sd-cli` directly; they are host-side tools, not part of
  the packaged app (`npm run build` files do not include `scripts/`).
- The in-app native generator setup remains Windows-x64-targeted; the Linux
  Vulkan path documented here is the QA-host qualified path for headless work.
- References stay private (job folders on the generating host, never uploaded).
