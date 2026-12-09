#!/usr/bin/env python3
"""sprite-postprocess.py — deterministic post-processing for headless sprite frames.

Takes a directory of generated 512x512 master frames (flat PNGs, sorted by
filename = sequence order) plus one canonical master, and applies the three
deterministic steps that keep a generated sheet coherent (prefer these over
prompt engineering for consistency — see docs/HEADLESS_SPRITE_TOOLS.md):

  1. palette snap   quantize each frame to the canonical's 32-color palette
                    (no dither) so generations share one palette;
  2. chroma key     alpha out the canonical's background colour (sampled at
                    (2,2) or --bg x,y) with a soft edge band;
  3. grid normalize block-MODE downscale (dominant colour per cell) to the
                    native cell size (default 128) — never nearest-neighbour
                    sampling, which muddies details when the model's pixel
                    grid is not exactly cell-aligned.

Then packs sheet.png + a manifest.json in the repo's inferint.sprite-sheet/1
format (validate with: node -e "require('src/sprite/manifest.cjs').manifest(
require('<out>/manifest.json'), {width: W, height: H})").

Usage:
  python3 scripts/sprite-postprocess.py --canonical canon.png --frames-dir frames/ \
      --out out/ [--cell 128] [--columns 10] [--name "Sheet name"] \
      [--fps 4] [--bg X,Y] [--snap 32] [--qa]

--qa prints per-adjacent-frame mean-abs-difference (motion present?) and
loop-closure diff for the keyed 512 frames before downscaling.
Repo format budget (src/sprite/manifest.cjs): cells <= 512, columns/rows <= 32,
<= 128 frames, sheet <= 4096x4096, sheet PNG <= 5MB. The script warns on busts.
Requires Pillow.
"""
import argparse
import collections
import json
import math
import os
import re
import sys

from PIL import Image, ImageChops, ImageStat

MEDIANCUT = getattr(Image, "MEDIANCUT", 0)  # Pillow's median-cut quantizer


def natural_key(name):
    """Sort 0.png, 1.png, 2.png ... 10.png numerically (lexicographic would
    scramble driver job dirs where frame count exceeds 9)."""
    return [int(t) if t.isdigit() else t for t in re.split(r"(\d+)", name)]


def snap(im, canon_q):
    return im.quantize(palette=canon_q, dither=Image.Dither.NONE).convert("RGB")


def key(im, bg, lo=60, hi=90):
    rgba = im.convert("RGBA")
    px = rgba.load()
    for y in range(rgba.size[1]):
        for x in range(rgba.size[0]):
            r, g, b, a = px[x, y]
            d = math.sqrt((r - bg[0]) ** 2 + (g - bg[1]) ** 2 + (b - bg[2]) ** 2)
            if d < lo:
                px[x, y] = (r, g, b, 0)
            elif d < hi:
                px[x, y] = (r, g, b, int(255 * (d - lo) / (hi - lo)))
    return rgba


def repair_isolated_red(im):
    """Stamp stray saturated-red artifact pixels (isolated single pixels).

    Model generations occasionally drop 1-3px red glitches on glasses/face.
    Only pixels with fewer than 3 red neighbours in a 5x5 window are touched —
    contiguous red regions (lips, mouth lines) are intentional and left alone.
    Each stray pixel is replaced by the per-channel median of its non-red
    5x5 neighbours. Returns the number of pixels stamped."""
    px = im.load()
    W, H = im.size

    def is_red(p):
        r, g, b = p[:3]
        return r > 140 and (r - g) > 60 and (r - b) > 60

    n = 0
    for y in range(2, H - 2):
        for x in range(2, W - 2):
            if not is_red(px[x, y]):
                continue
            neigh = [(x + dx, y + dy) for dy in range(-2, 3) for dx in range(-2, 3)]
            reds = sum(1 for (nx, ny) in neigh if is_red(px[nx, ny]))
            if reds >= 3:
                continue
            nbrs = [px[nx, ny][:3] for (nx, ny) in neigh
                    if (nx, ny) != (x, y) and not is_red(px[nx, ny])]
            if nbrs:
                px[x, y] = tuple(sorted(c[k] for c in nbrs)[len(nbrs) // 2] for k in range(3))
                n += 1
    return n


def grid(im, cell):
    """Block-MODE downscale from im.size to cell x cell (block = im.size/cell)."""
    px = im.load()
    out = Image.new("RGBA", (cell, cell))
    bw, bh = im.size
    sx, sy = bw / cell, bh / cell
    trans = (0, 0, 0, 0)
    for by in range(cell):
        for bx in range(cell):
            cnt = collections.Counter()
            for dy in range(int(math.ceil(sy))):
                for dx in range(int(math.ceil(sx))):
                    x = min(int(bx * sx + dx), bw - 1)
                    y = min(int(by * sy + dy), bh - 1)
                    p = px[x, y]
                    cnt[trans if p[3] < 128 else p] += 1
            out.putpixel((bx, by), cnt.most_common(1)[0][0])
    return out


def mad(a, b):
    return ImageStat.Stat(ImageChops.difference(a.convert("RGB"), b.convert("RGB"))).mean[0]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--canonical", required=True, help="canonical 512x512 master (palette + bg source)")
    ap.add_argument("--frames-dir", required=True, help="flat dir of generated frame PNGs, sorted = sequence order")
    ap.add_argument("--out", required=True)
    ap.add_argument("--cell", type=int, default=128, help="native cell size (default 128)")
    ap.add_argument("--columns", type=int, default=0, help="sheet columns (default: auto square-ish)")
    ap.add_argument("--name", default="Generated sprite sheet")
    ap.add_argument("--fps", type=float, default=4.0)
    ap.add_argument("--loop", action="store_true", default=True, help="sequence loops (default)")
    ap.add_argument("--no-loop", dest="loop", action="store_false")
    ap.add_argument("--bg", help="background colour x,y (default: canonical pixel (2,2))")
    ap.add_argument("--snap", type=int, default=32, help="palette colours to snap to (default 32)")
    ap.add_argument("--sequences", help="JSON file with real sequence definitions to merge "
                                        "(e.g. from a mood-structured run); keys must cover the "
                                        "repo-required names idle/talk/blink/thinking/success/error")
    ap.add_argument("--placeholder", action="store_true",
                    help="fill any missing repo-required sequence with the full frame range "
                         "(validator compliance for generic/smoke sheets ONLY — real mood "
                         "sheets should use motion-sheet.cjs or pass --sequences)")
    ap.add_argument("--qa", action="store_true", help="print motion/closure stats on keyed frames")
    ap.add_argument("--repair-isolated-red", action="store_true",
                    help="stamp stray isolated saturated-red artifact pixels (contiguous "
                         "red like lips/mouth lines is left untouched); report count per frame")
    args = ap.parse_args()

    frames = sorted((f for f in os.listdir(args.frames_dir) if f.lower().endswith(".png")),
                    key=natural_key)
    if not frames:
        sys.exit(f"no PNG frames in {args.frames_dir}")
    if len(frames) > 128:
        sys.exit(f"{len(frames)} frames exceeds repo budget (<=128)")

    canon = Image.open(args.canonical).convert("RGB")
    canon_q = canon.quantize(colors=args.snap, method=MEDIANCUT)
    if args.bg:
        bx, by = (int(v) for v in args.bg.split(","))
        bg = canon.getpixel((bx, by))
    else:
        bg = canon.getpixel((2, 2))
    print(f"canonical palette: {args.snap} colors, bg={bg}")

    os.makedirs(args.out, exist_ok=True)
    keyed, cells = [], []
    for i, name in enumerate(frames):
        im = snap(Image.open(os.path.join(args.frames_dir, name)).convert("RGB"), canon_q)
        if args.repair_isolated_red:
            n = repair_isolated_red(im)
            if n:
                print(f"  {name}: stamped {n} isolated red pixel(s)")
        k = key(im, bg)
        kp = os.path.join(args.out, f"{i:03d}.keyed.png")
        k.save(kp)
        keyed.append(k)
        g = grid(k, args.cell)
        gp = os.path.join(args.out, f"{i:03d}.{args.cell}.png")
        g.save(gp)
        cells.append(g)
        print(f"  {name} -> keyed + grid{args.cell}")

    if args.qa and len(keyed) >= 2:
        motions = [mad(keyed[i], keyed[i + 1]) for i in range(len(keyed) - 1)]
        closure = mad(keyed[-1], keyed[0])
        print(f"qa: motion min={min(motions):.2f} max={max(motions):.2f} closure={closure:.2f}")
        if min(motions) < 0.4:
            print("qa WARNING: a frame pair is static — motion may be missing", file=sys.stderr)

    columns = args.columns or max(1, math.ceil(math.sqrt(len(cells))))
    rows = math.ceil(len(cells) / columns)
    w, h = columns * args.cell, rows * args.cell
    if w > 4096 or h > 4096:
        print(f"WARNING: sheet {w}x{h} exceeds repo budget 4096x4096", file=sys.stderr)
    sheet = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    for i, g in enumerate(cells):
        sheet.paste(g, ((i % columns) * args.cell, (i // columns) * args.cell), g)
    sheet_path = os.path.join(args.out, "sheet.png")
    sheet.save(sheet_path, optimize=True)
    size = os.path.getsize(sheet_path)
    if size > 5 * 1024 * 1024:
        print(f"WARNING: sheet PNG {size // 1024}KB exceeds 5MB budget", file=sys.stderr)

    sequences = {}
    if args.sequences:
        with open(args.sequences) as f:
            sequences.update(json.load(f))
    all_frames = list(range(len(cells)))
    sequences.setdefault("idle", {"frames": all_frames, "fps": args.fps, "loop": args.loop})
    if args.placeholder:
        for name in ("idle", "talk", "blink", "thinking", "success", "error"):
            sequences.setdefault(name, {"frames": all_frames, "fps": args.fps, "loop": args.loop})
    manifest = {
        "schema": "inferint.sprite-sheet/1",
        "name": args.name,
        "image": "sheet.png",
        "frameWidth": args.cell,
        "frameHeight": args.cell,
        "columns": columns,
        "rows": rows,
        "sequences": sequences,
    }
    with open(os.path.join(args.out, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=2)
    print(f"sheet: {sheet_path} {w}x{h} {size // 1024}KB")
    print(f"manifest: {os.path.join(args.out, 'manifest.json')} ({len(cells)} frames, {columns}x{rows})")
    print("validate: node -e \"require('src/sprite/manifest.cjs').manifest(require('"
          + os.path.join(args.out, "manifest.json") + "'), {width: " + str(w) + ", height: " + str(h) + "})\"")


if __name__ == "__main__":
    main()
