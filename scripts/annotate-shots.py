"""Annotate judge-demo screenshots with numbered callouts.

Reads docs/evidence/judge-demo/raw/manifest.json (bounding boxes captured
by scripts/judge-demo-capture.mjs) and draws a red rounded outline plus a
numbered label chip with a leader arrow on each box.
Output: docs/evidence/judge-demo/annotated/*.png
"""
import json
import pathlib
from PIL import Image, ImageDraw, ImageFont

RAW = pathlib.Path('docs/evidence/judge-demo/raw')
OUT = pathlib.Path('docs/evidence/judge-demo/annotated')
OUT.mkdir(parents=True, exist_ok=True)

manifest = json.loads((RAW / 'manifest.json').read_text(encoding='utf-8'))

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

for shot in manifest:
    img = Image.open(RAW / shot['file']).convert('RGB')
    draw = ImageDraw.Draw(img, 'RGBA')
    w, h = img.size
    placed_chips = []
    for idx, box in enumerate(shot['boxes'], start=1):
        x, y, bw, bh = box['x'], box['y'], box['w'], box['h']
        x2, y2 = x + bw, y + bh
        pad = 6
        draw.rounded_rectangle([x - pad, y - pad, x2 + pad, y2 + pad], radius=10, outline=(220, 38, 38), width=4)
        label = f"{idx}. {box['label']}"
        font = load_font(19)
        tw = draw.textlength(label, font=font)
        chip_w, chip_h = int(tw) + 20, 30
        cx = min(max(x, 6), max(6, w - chip_w - 6))
        cy = max(6, y - chip_h - 14)
        if cy < 8:
            cy = min(y2 + 12, h - chip_h - 6)
        # avoid chip-on-chip collisions: shift horizontally first, then down
        for attempt in range(16):
            clash = any(not (cx + chip_w < px or px + pw < cx or cy + chip_h < py or py + ph < cy)
                        for (px, py, pw, ph) in placed_chips)
            if not clash:
                break
            if attempt % 2 == 0:
                cx = min(cx + 150, max(6, w - chip_w - 6))
            else:
                cy = min(cy + chip_h + 6, h - chip_h - 6)
        placed_chips.append((cx, cy, chip_w, chip_h))
        draw.rounded_rectangle([cx, cy, cx + chip_w, cy + chip_h], radius=8, fill=(220, 38, 38))
        draw.text((cx + 10, cy + 5), label, fill=(255, 255, 255), font=font)
        # leader arrow from chip bottom-center to box top-center
        ax = cx + chip_w // 2
        ay = cy + chip_h
        bx, by = x + bw // 2, max(y - 2, 0)
        draw.line([(ax, ay), (bx, by)], fill=(220, 38, 38), width=3)
        draw.polygon([(bx, by), (bx - 7, by - 12), (bx + 7, by - 12)], fill=(220, 38, 38))
    out = OUT / shot['file']
    img.save(out)
    print(f"annotated {shot['file']} ({len(shot['boxes'])} boxes)")
print('done')
