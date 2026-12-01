"""Offline pixel-atlas assembly. The chat player never imports this module."""
import math
from collections import deque
from PIL import Image, ImageDraw, ImageFilter, ImageOps

COUNTS = [("idle", 8), ("talk", 6), ("blink", 4), ("thinking", 6), ("success", 4), ("error", 4)]

def matte(image, threshold=42):
    """Retain real alpha; otherwise remove border-connected flat backgrounds.

    A portrait window is the explicit fallback for a complex photographic scene.
    This is not semantic background segmentation and uses no extra model.
    """
    image = image.convert("RGBA")
    alpha = image.getchannel("A")
    if alpha.getextrema()[0] < 250:
        return image, "reference-alpha"
    rgb = image.convert("RGB")
    w, h = image.size
    corners = [rgb.getpixel((x, y)) for x, y in [(0, 0), (w-1, 0), (0, h-1), (w-1, h-1)]]
    background = tuple(sorted(c[i] for c in corners)[len(corners)//2] for i in range(3))
    seen = bytearray(w*h)
    queue = deque([(x, 0) for x in range(w)] + [(x, h-1) for x in range(w)] + [(0, y) for y in range(h)] + [(w-1, y) for y in range(h)])
    pixels = rgb.load()
    removed = 0
    while queue:
        x, y = queue.popleft()
        k = y*w+x
        if seen[k]:
            continue
        seen[k] = 1
        if max(abs(pixels[x, y][i]-background[i]) for i in range(3)) > threshold:
            continue
        alpha.putpixel((x, y), 0)
        removed += 1
        if x: queue.append((x-1, y))
        if x+1 < w: queue.append((x+1, y))
        if y: queue.append((x, y-1))
        if y+1 < h: queue.append((x, y+1))
    method = "border-connected-matte"
    if removed < w*h*.12 or removed > w*h*.94:
        alpha = Image.new("L", (w, h))
        ImageDraw.Draw(alpha).ellipse((w*.08, h*.025, w*.92, h*.97), fill=255)
        method = "portrait-window-fallback"
    image.putalpha(alpha)
    return image, method

def anchor_sprite(image):
    image, method = matte(image)
    box = image.getchannel("A").getbbox()
    if not box:
        raise ValueError("The generated anchor has no visible foreground")
    crop = image.crop(box)
    crop.thumbnail((100, 108), Image.Resampling.LANCZOS)
    frame = Image.new("RGBA", (128, 128))
    frame.alpha_composite(crop, ((128-crop.width)//2, 116-crop.height))
    # Quantize before nearest-neighbour scaling: a bounded 64-pixel pixel grid.
    low = frame.resize((64, 64), Image.Resampling.BOX)
    alpha = low.getchannel("A").point(lambda a: 255 if a >= 96 else 0)
    low = low.convert("RGB").quantize(colors=24, method=Image.Quantize.MEDIANCUT).convert("RGBA")
    low.putalpha(alpha)
    return low.resize((128, 128), Image.Resampling.NEAREST), method

def patch_color(image, x, y, radius):
    colors = []
    for dx, dy in [(-radius, 0), (radius, 0), (0, -radius), (0, radius)]:
        c = image.getpixel((max(0, min(127, x+dx)), max(0, min(127, y+dy))))
        if c[3] > 128:
            colors.append(c[:3])
    if not colors:
        return (100, 100, 100, 255)
    return tuple(sorted(c[i] for c in colors)[len(colors)//2] for i in range(3)) + (255,)

def assemble(image, eyes_y=.36, mouth_y=.61, eye_spacing=.18):
    """One identity anchor; predictable small movements and explicit state badges.

    Eye/mouth guides are relative to the foreground box, not claimed facial
    landmarks. Users must adjust them for non-frontal or non-human references.
    """
    if not all(0.05 <= v <= .95 for v in [eyes_y, mouth_y]) or not .05 <= eye_spacing <= .35:
        raise ValueError("Face guides exceed their normalized ranges")
    base, method = anchor_sprite(image)
    left, top, right, bottom = base.getchannel("A").getbbox()
    cx = (left+right)//2
    eye_y = int(top+(bottom-top)*eyes_y)
    mouth = (cx, int(top+(bottom-top)*mouth_y))
    eyes = [(int(cx-(right-left)*eye_spacing), eye_y), (int(cx+(right-left)*eye_spacing), eye_y)]
    guide_ok = base.getpixel(mouth)[3] > 128 and all(base.getpixel(p)[3] > 128 for p in eyes)
    if not guide_ok:
        raise ValueError("Eye/mouth guides fall outside the avatar. Adjust the workflow guides or use a centered frontal reference")
    frames = []
    for state, count in COUNTS:
        for index in range(count):
            phase = index/count*2*math.pi
            frame = base.copy()
            draw = ImageDraw.Draw(frame)
            if state == "talk":
                x, y = mouth
                draw.rectangle((x-7, y-5, x+7, y+5), fill=patch_color(base, x, y, 10))
                opening = [1, 3, 5, 3, 2, 4][index]
                draw.ellipse((x-5, y-opening, x+5, y+opening), fill=(37, 24, 36, 255))
                if opening >= 3: draw.line((x-3, y-opening+1, x+3, y-opening+1), fill=(238, 225, 201, 255), width=2)
            if state == "blink" and index in [1, 2]:
                for x, y in eyes:
                    draw.rectangle((x-6, y-4, x+6, y+4), fill=patch_color(base, x, y, 9))
                    draw.line((x-5, y, x+5, y), fill=(31, 28, 35, 255), width=2)
            if state == "thinking":
                for dot in range(3):
                    color = (237, 227, 170, 255) if dot == index%3 else (122, 136, 153, 255)
                    draw.rectangle((92+dot*7, 8, 95+dot*7, 11), fill=color)
            if state == "success":
                for x, y in [(12, 28), (113, 19), (108, 80)]:
                    length = 2+index%2
                    draw.line((x-length, y, x+length, y), fill=(255, 220, 91, 255), width=2)
                    draw.line((x, y-length, x, y+length), fill=(255, 220, 91, 255), width=2)
            if state == "error":
                draw.polygon([(109, 7), (99, 25), (119, 25)], fill=(240, 173, 72, 255))
                draw.rectangle((108, 12, 110, 18), fill=(47, 32, 30, 255))
                draw.rectangle((108, 21, 110, 22), fill=(47, 32, 30, 255))
            dx = round(math.sin(phase)*1.5) if state == "error" else 0
            dy = round(math.sin(phase)*(3 if state == "success" else 1))
            moved = Image.new("RGBA", (128, 128))
            moved.alpha_composite(frame, (dx, dy))
            frames.append(moved)
    sheet = Image.new("RGBA", (1024, 512))
    for i, frame in enumerate(frames):
        sheet.alpha_composite(frame, ((i%8)*128, (i//8)*128))
    return sheet, {"matte": method, "frames": 32, "guidesVerifiedOnForeground": True, "strategy": "single-anchor-offline-rig"}
