"""Annotate judge-demo screenshots with numbered callouts.

Reads docs/evidence/judge-demo/raw/manifest.json (bounding boxes captured
by scripts/judge-demo-capture.mjs) and draws a red rounded outline plus a
numbered label chip with a leader arrow pointing from the nearest chip edge
to the nearest box edge without crossing target boxes or other chips.
Output: docs/evidence/judge-demo/annotated/*.png
"""
import json
import math
import pathlib
from PIL import Image, ImageDraw, ImageFont

RAW = pathlib.Path('docs/evidence/judge-demo/raw')
OUT = pathlib.Path('docs/evidence/judge-demo/annotated')
OUT.mkdir(parents=True, exist_ok=True)

manifest = json.loads((RAW / 'manifest.json').read_text(encoding='utf-8'))

COLOR = (220, 38, 38)
MARGIN = 8
PAD = 4
GAP = 16


def load_font(size):
    for candidate in [
        'C:/Windows/Fonts/arialbd.ttf',
        'C:/Windows/Fonts/arial.ttf',
        '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    ]:
        p = pathlib.Path(candidate)
        if p.exists():
            return ImageFont.truetype(str(p), size)
    return ImageFont.load_default()


def overlap_area(a, b):
    ax, ay, aw, ah = a
    bx, by, bw, bh = b
    ix = max(0, min(ax + aw, bx + bw) - max(ax, bx))
    iy = max(0, min(ay + ah, by + bh) - max(ay, by))
    return ix * iy


def clamp(val, lo, hi):
    return max(lo, min(val, hi))


def pick_chip(rect, chip_w, chip_h, w, h, avoid_rects):
    x, y, bw, bh = rect
    x2, y2 = x + bw, y + bh
    candidates = [
        # Below (left, center, right)
        (x, y2 + GAP),
        (x + (bw - chip_w) // 2, y2 + GAP),
        (x2 - chip_w, y2 + GAP),
        # Above (left, center, right)
        (x, y - chip_h - GAP),
        (x + (bw - chip_w) // 2, y - chip_h - GAP),
        (x2 - chip_w, y - chip_h - GAP),
        # Left / Right
        (x - chip_w - GAP, y + (bh - chip_h) // 2),
        (x2 + GAP, y + (bh - chip_h) // 2),
        # Further below / above if crowded
        (x, y2 + GAP + chip_h + 10),
        (x2 - chip_w, y2 + GAP + chip_h + 10),
        (x, y - 2 * (chip_h + 10)),
        (x2 - chip_w, y - 2 * (chip_h + 10)),
    ]
    # Prefer placements strictly below when the box sits near the top header.
    if y < chip_h + GAP + MARGIN + 8:
        ordered = candidates
    else:
        ordered = candidates[3:6] + candidates[0:3] + candidates[6:]

    best = None
    best_score = None
    for cx, cy in ordered:
        ccx = clamp(cx, MARGIN, max(MARGIN, w - chip_w - MARGIN))
        ccy = clamp(cy, MARGIN, max(MARGIN, h - chip_h - MARGIN))
        cand = (ccx, ccy, chip_w, chip_h)
        area = sum(overlap_area(cand, other) for other in avoid_rects)
        shift = abs(ccx - cx) + abs(ccy - cy)
        # Anchor distance keeps the leader short.
        dist = math.hypot((ccx + chip_w / 2) - (x + bw / 2), (ccy + chip_h / 2) - (y + bh / 2))
        score = (area, shift, dist)
        if best_score is None or score < best_score:
            best_score = score
            best = cand
        if area == 0 and shift == 0:
            break
    return best


def draw_arrow(draw, start, end):
    sx, sy = start
    ex, ey = end
    dx, dy = ex - sx, ey - sy
    length = math.hypot(dx, dy)
    if length < 4:
        return
    draw.line([(sx, sy), (ex, ey)], fill=COLOR, width=3)
    ux, uy = dx / length, dy / length
    head = 10
    wing = 6
    px, py = -uy, ux
    tip = (ex, ey)
    left = (ex - ux * head + px * wing, ey - uy * head + py * wing)
    right = (ex - ux * head - px * wing, ey - uy * head - py * wing)
    draw.polygon([tip, left, right], fill=COLOR)


def nearest_anchors(chip, box):
    cx, cy, cw, ch = chip
    bx, by, bw, bh = box
    # Choose vertical vs horizontal connector based on non-overlapping gap.
    if cy + ch <= by:
        return (cx + cw // 2, cy + ch), (clamp(cx + cw // 2, bx + 4, bx + max(4, bw - 4)), by)
    if cy >= by + bh:
        return (cx + cw // 2, cy), (clamp(cx + cw // 2, bx + 4, bx + max(4, bw - 4)), by + bh)
    if cx + cw <= bx:
        return (cx + cw, cy + ch // 2), (bx, clamp(cy + ch // 2, by + 4, by + max(4, bh - 4)))
    if cx >= bx + bw:
        return (cx, cy + ch // 2), (bx + bw, clamp(cy + ch // 2, by + 4, by + max(4, bh - 4)))
    return (cx + cw // 2, cy + ch), (bx + bw // 2, by)


font = load_font(17)

for shot in manifest:
    img = Image.open(RAW / shot['file']).convert('RGB')
    draw = ImageDraw.Draw(img, 'RGBA')
    w, h = img.size

    padded_boxes = []
    for box in shot['boxes']:
        x, y, bw, bh = box['x'], box['y'], box['w'], box['h']
        pb = (max(0, x - PAD), max(0, y - PAD), bw + 2 * PAD, bh + 2 * PAD)
        padded_boxes.append(pb)
        draw.rounded_rectangle([pb[0], pb[1], pb[0] + pb[2], pb[1] + pb[3]], radius=8, outline=COLOR, width=3)

    placed_chips = []
    for idx, (box, pb) in enumerate(zip(shot['boxes'], padded_boxes), start=1):
        label = f"{idx}. {box['label']}"
        tw = draw.textlength(label, font=font)
        chip_w, chip_h = int(tw) + 18, 28
        avoid = padded_boxes + placed_chips
        chip = pick_chip(pb, chip_w, chip_h, w, h, avoid)
        placed_chips.append(chip)
        cx, cy, _, _ = chip
        start, end = nearest_anchors(chip, pb)
        draw_arrow(draw, start, end)
        draw.rounded_rectangle([cx, cy, cx + chip_w, cy + chip_h], radius=7, fill=COLOR)
        draw.text((cx + 9, cy + 5), label, fill=(255, 255, 255), font=font)

    out = OUT / shot['file']
    img.save(out)
    print(f"annotated {shot['file']} ({len(shot['boxes'])} boxes)")
print('done')
