import re
import subprocess as sp
from pathlib import Path

from PIL import Image

base = Path("../../final/AUreka-demo-final-v8")
Path("build8").mkdir(exist_ok=True)


def frame(s):
    a, b, c, d = map(int, re.split("[:,]", s))
    return round(30 * (3600 * a + 60 * b + c + d / 1000))


frames = []
for a, z in re.findall(
    r"([0-9:,]+) --> ([0-9:,]+)", base.with_suffix(".srt").read_text()
):
    x, y = frame(a), frame(z) - 1
    assert x < y and (not frames or x > frames[-1])
    frames.extend([x, (x + y) // 2, y])
assert len(frames) == 114
sp.run(
    [
        "ffmpeg",
        "-loglevel",
        "error",
        "-xerror",
        "-y",
        "-i",
        base.with_suffix(".mp4"),
        "-vf",
        "select=" + "+".join(f"eq(n\\,{f})" for f in frames),
        "-fps_mode",
        "vfr",
        "-q:v",
        "1",
        "build8/view%03d.jpg",
    ],
    check=True,
)
for j in range(0, len(frames), 30):
    sheet = Image.new("RGB", (1200, 2250))
    for n in range(j, min(len(frames), j + 30)):
        sheet.paste(
            Image.open(f"build8/view{n + 1:03d}.jpg").resize((400, 225)),
            ((n % 3) * 400, (n - j) // 3 * 225),
        )
    sheet.save(f"build8/sheet{j // 30}.jpg", quality=92)
