"""Run from this directory with Python, Pillow, edge-tts, ffmpeg and Segoe UI."""

import concurrent.futures as cf
import subprocess as sp
import sys
import wave
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

b = Path("build8")
b.mkdir(exist_ok=True)
lines = """What if you change your mind just before your bank blocks your card?
You say, wait. Only block it temporarily. What happens to the first request?
In AUreka, that correction cancels the original authorization.
Watch it happen in the prototype, using a simulated bank.
First, a caller asks in Hindi about fixed deposit rates for senior citizens.
There's a detail missing. How long does she want to invest?
The agent asks for the term. She says two years.
Now the agent can pick the right row. Seven point five percent.
Open the source and you can check the exact range that includes two years.
The document date and deposit conditions are right beside the answer.
Now she asks about her own deposit. When does it mature?
That's a private question, so the bank needs to verify her first.
She uses the secure keypad. The code stays out of the conversation.
Only after verification does the agent read the maturity date.
She asks, how much will I get? She doesn't have to name the deposit again.
The first reply already warned that tax can change the final payout.
Now back to the card. The caller says someone else used it.
The agent proposes a permanent block and asks for verification.
The bank is still waiting for authorization. Nothing has changed yet.
Then he changes his mind. No, no. Just block it temporarily.
Watch the request change. The previous code can no longer approve anything.
The keypad is waiting for a fresh code for the temporary block.
The bank commits the change. The gateway checks the result before reporting success.
Here's the card record. The block is temporary, exactly as the caller requested.
To reverse it, he'll need the app or a branch.
He hangs up. When he calls back, the agent verifies him again.
The case history returns, but his previous authorization doesn't carry over.
He can now hear his balance without repeating the entire story.
For the last call, a borrower wants his loan balance and remaining instalments.
Again, the private details stay locked until he verifies on the keypad.
The bank shows forty thousand rupees outstanding and eighteen instalments left.
Then he asks, what would it cost to close the loan early?
The approved data doesn't give that fee. The agent hands the question to the loans team.
The loans team gets a masked loan reference and the remaining instalment count.
This is a simulated handoff. The fee question is still unresolved.
Behind each call, the model proposes an action. The gateway decides what's allowed.
Each verified decision carries an audit sequence number and a hash.
We ran two hundred simulated calls to check reliability.
In a separate speech test, all one hundred synthetic trials completed.
Completion measures whether the pipeline finished. The average token F one score was zero point eight.
The most important test is the one we started with. Did the bank do what the caller meant?
He changed his mind. Only the temporary block went through.""".splitlines()


def run(*args):
    sp.run(["ffmpeg", "-loglevel", "error", "-y", *args], check=True)


def voice(i):
    f = b / f"{i}.wav"
    t = b / f"{i}.txt"
    if f.exists() and t.read_text() == lines[i - 1]:
        return
    for _ in range(3):
        if not sp.call(
            [
                sys.executable,
                "-m",
                "edge_tts",
                "--voice",
                "en-IN-PrabhatNeural",
                "--text",
                lines[i - 1],
                "--write-media",
                str(f.with_suffix(".mp3")),
            ]
        ):
            break
    else:
        raise RuntimeError(i)
    run(
        "-i",
        f.with_suffix(".mp3"),
        "-af",
        "silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.06,areverse,silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.1,areverse",
        "-ar",
        "48000",
        f,
    )
    t.write_text(lines[i - 1])


ids = [i for i in range(1, 43) if i not in (9, 12, 19, 25)]
if "voice" in sys.argv:
    with cf.ThreadPoolExecutor(3) as pool:
        list(pool.map(voice, ids))
    sys.exit()
# Calibrated source windows and crops in the original 1920 x 1080 takes.
# Uppercase selects the policy column. A negative y selects the full app.
shots = [
    ("a", 35, 38, 390, 204, "A permanent block?", "Original request"),
    ("a", 39.75, 40.78, 484, 174, "“Sirf temporary block karo.”", "Caller correction"),
    ("a", 43, 46, 30, 142, "The old code is cancelled", "Request changed"),
    ("i", 16, 18.5, -1, 0, "Inside AUreka", "Recorded prototype"),
    ("i", 20.65, 21, 282, 198, "Senior citizen FD", "Public information"),
    ("i", 20.7, 21.2, 0, 100, "Which tenure?", "Clarification"),
    ("i", 20.53, 21.22, 374, 206, "Two years", "Caller response"),
    ("i", 24, 26, 644, 162, "7.50%", "Senior citizen rate"),
    ("i", 26, 28, 644, 162, "18 months + 1 day to 24 months", "Applicable range"),
    ("i", 28, 29.3, 644, 162, "10 June 2026", "Source date"),
    ("p", 24.6, 25.2, 0, 218, "When does my FD mature?", "Personal information"),
    ("p", 24.6, 25.2, 104, 112, "Verify the caller", "Private deposit details"),
    ("p", 24.7, 25.04, 330, 436, "Secure keypad", "Microphone muted"),
    ("p", 26.1, 26.54, 210, 116, "15 March 2027", "Maturity date"),
    ("p", 26.8, 27.34, 206, 206, "“Usse kitna milega?”", "Follow-up on the same FD"),
    ("p", 34, 36, 754, 112, "Tax can change the payout", "Indicative amount"),
    ("a", 34.9, 36, 206, 192, "An unfamiliar payment", "Caller report"),
    ("a", 36, 38, 392, 200, "Permanent block proposed", "Awaiting approval"),
    ("a", 34.4, 34.7, 330, 436, "Still waiting", "Secure keypad"),
    ("a", 39.75, 40.78, 484, 174, "Temporary only", "Caller correction"),
    ("a", 43, 47, 30, 142, "Original code cancelled", "Request changed"),
    ("a", 49.5, 50.1, 330, 436, "Fresh verification", "Temporary block"),
    ("A", 56, 60, 458, 232, "Receipt verified", "Bank confirmation"),
    ("A", 66, 68, 582, 220, "Temporary block", "Debit card status"),
    ("A", 68, 69, 582, 220, "App or branch", "Reversal options"),
    ("a", 75.98, 77.25, 44, 348, "A new call", "Verify again"),
    ("a", 86, 89, 28, 142, "Same case, fresh verification", "Prior case history"),
    ("A", 88.5, 89.45, 154, 200, "Balance read approved", "New authorization"),
    ("t", 24, 24.36, 0, 210, "Loan balance and EMIs", "Borrower request"),
    ("t", 24, 24.36, 330, 436, "Verify first", "Secure keypad"),
    ("t", 26, 28, 212, 110, "₹40,000 outstanding", "18 instalments remain"),
    (
        "T",
        32,
        33,
        320,
        116,
        "“Foreclosure fee kitni padegi?”",
        "Fee missing from approved data",
    ),
    (
        "T",
        33,
        34,
        320,
        116,
        "What is the foreclosure fee?",
        "Missing data   /   Transfer to loans",
    ),
    ("T", 34, 35.5, 462, 162, "Masked handoff", "Loans team"),
    ("T", 35.5, 37, 324, 302, "Question still open", "Simulated transfer"),
    ("I", 24, 26, 370, 524, "The gateway decides", "Proposal and decision"),
    ("A", 57, 61, 458, 232, "Audit sequence and hash", "Audit record"),
    ("b", 33, 36, -1, 0, "200 simulated calls", "Reliability test"),
    ("b", 38, 41, -1, 0, "100 of 100 completed", "Synthetic speech trials"),
    ("b", 41, 43, -1, 0, "0.80 mean token F1", "Speech accuracy"),
    ("a", 44, 47, 30, 142, "What did the caller mean?", "Request changed"),
    ("A", 66, 69, 582, 220, "Only the temporary block", "AUreka"),
]


def seconds(i):
    with wave.open(str(b / f"{i}.wav")) as w:
        return w.getnframes() / w.getframerate()


def source(k):
    return (
        "takes/take-"
        + {"a": "action", "p": "pers", "i": "info", "t": "transfer", "b": "bg"}[
            k.lower()
        ]
        + ".mp4"
    )


def crop(k, y, h):
    return (
        "scale=1200:674" if y < 0 else f"crop=914:{h}:{994 if k.isupper() else 40}:{y}"
    )


font = lambda sz, face="seguisb": ImageFont.truetype(
    "C:/Windows/Fonts/" + face + ".ttf", sz
)


def stamp(fr):
    x = round(fr * 1000 / 30)
    return f"{x // 3600000:02}:{x // 60000 % 60:02}:{x // 1000 % 60:02},{x % 1000:03}"


def wrap(t, f, w):
    if f.getlength(t) <= w:
        return t
    opts = [
        (max(f.getlength(t[:p]), f.getlength(t[p + 1 :])), p)
        for p, c in enumerate(t)
        if c == " "
    ]
    size, p = min(opts)
    assert size < w, (t, size)
    return t[:p] + "\n" + t[p + 1 :]


def art(i):
    _k, _s, _e, _y, h, title, label = shots[i - 1]
    chapter = next(
        ch
        for end, ch in [
            (4, "The correction"),
            (10, "01   /   Deposit rates"),
            (16, "02   /   Personal deposit"),
            (25, "03   /   Card protection"),
            (28, "03   /   Call recovery"),
            (35, "04   /   Loans desk"),
            (37, "Decision trail"),
            (40, "Test results"),
            (42, "Card protection"),
        ]
        if i <= end
    )
    m = Image.new("RGB", (1920, 1080), "#21132c")
    d = ImageDraw.Draw(m)
    for x in range(1920):
        r = x / 1920
        d.line(
            (x, 0, x, 899), fill=(int(55 + 31 * r), int(19 + 6 * r), int(68 + 19 * r))
        )
    for n in range(14):
        d.arc(
            (1120 + n * 18, -480 + n * 12, 2490 + n * 18, 970 + n * 12),
            100,
            240,
            fill="#692961",
            width=2,
        )

    def txt(x, y, t, sz, color="white", anchor="lm", face="seguisb"):
        d.text((x, y), t, font=font(sz, face), anchor=anchor, fill=color)

    orange = "#ffac65"
    for j, hh in enumerate([18, 38, 56, 30, 16]):
        d.rounded_rectangle(
            (80 + j * 11, 71 - hh / 2, 86 + j * 11, 71 + hh / 2), 3, fill=orange
        )
    txt(154, 67, "AUreka", 46, face="segoeuib")
    txt(398, 71, chapter, 31, "#efdaeb")
    txt(1836, 71, "PROTOTYPE    /    SIMULATED BANK", 23, "#f6d9ec", "rm")
    d.line((80, 133, 1840, 133), "#8a5786", 2)
    txt(960, 194, label.upper(), 27, orange, "mm")
    size = 78 if len(title) < 26 else 66
    txt(960, 275, title, size, "white", "mm", "segoeuib")
    w = min(1680, 2 * int(246 * 914 / h)) if h else 918
    height = 2 * round(w * (h / 914 if h else 9 / 16) / 2)
    x = 960 - w // 2
    top = 601 - height // 2
    if 38 <= i <= 40:
        for j, (a, z) in enumerate(
            [
                ("200 / 200", "Simulated calls"),
                ("100 / 100", "Synthetic trials completed"),
                ("0.80", "Mean token F1"),
            ]
        ):
            left = 88 + j * 586
            d.rounded_rectangle(
                (left, 422, left + 556, 766),
                30,
                fill="#fcf6fb" if j == i - 38 else "#39163f",
                outline="#a96597",
                width=2,
            )
            txt(left + 278, 547, a, 78, "#532152" if j == i - 38 else "white", "mm")
            txt(left + 278, 669, z, 33, "#532152" if j == i - 38 else "#f6d9ec", "mm")
    else:
        d.rounded_rectangle(
            (x - 10, top - 10, x + w + 10, top + height + 10), 12, fill="white"
        )
    d.rectangle((0, 900, 1919, 1079), "#160e21")
    text = wrap(lines[i - 1], font(42), 1600)
    d.multiline_text(
        (960, 985),
        text,
        font=font(42),
        anchor="mm",
        align="center",
        spacing=9,
        fill="white",
    )
    m.save(b / f"{i}.png")
    return text, x, top, w, height


def render(i):
    k, s, e, y, h, *_ = shots[i - 1]
    text, x, top, w, height = art(i)
    frames = round(seconds(i) * 30 / 1.10) + 7
    if "reuse" in sys.argv and str(i) not in sys.argv and (b / f"{i}.mkv").exists():
        return frames, text
    args = [
        "-loop",
        "1",
        "-framerate",
        "30",
        "-i",
        b / f"{i}.png",
        "-i",
        b / f"{i}.wav",
    ]
    filters = f"[1:a]atempo=1.10,adelay=95,apad,atrim=duration={frames / 30},asplit[a][wave];[wave]showwaves=s=340x44:mode=cline:colors=0xffac65:scale=sqrt:rate=30,format=rgba[wv];"
    if 38 <= i <= 40:
        filters += "[0:v]null[base];"
    else:
        args += ["-ss", str(s), "-t", str(e - s), "-i", source(k)]
        filters += f"[2:v]{crop(k, y, h)},scale={w}:{height}:flags=lanczos,setsar=1,setpts=(PTS-STARTPTS)*{frames / 30 / (e - s)},fps=30,tpad=stop_mode=clone:stop_duration=10[app];[0:v][app]overlay={x}:{top}[base];"
    filters += (
        "[base][wv]overlay=790:48,drawbox=0:894:1920:6:color=0x85527e:t=fill[base2];"
        f"color=c=0xffad68:s=1920x6:r=30[bar];[base2][bar]overlay=x='-1920+1920*t/{frames / 30}':y=894[v]"
    )
    run(
        *args,
        "-filter_complex_threads",
        "3",
        "-filter_complex",
        filters,
        "-map",
        "[v]",
        "-map",
        "[a]",
        "-frames:v",
        str(frames),
        "-t",
        str(frames / 30),
        "-c:v",
        "libx264",
        "-crf",
        "15",
        "-preset",
        "veryfast",
        "-threads",
        "4",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "pcm_s16le",
        b / f"{i}.mkv",
    )
    return frames, text


with cf.ThreadPoolExecutor(2) as pool:
    clips = list(pool.map(render, ids))

out = Path("../../final/AUreka-demo-final-v8")
subs = []
pos = 0
for idx, (frames, text) in enumerate(clips, 1):
    subs.append(f"{idx}\n{stamp(pos + 1)} --> {stamp(pos + frames - 1)}\n{text}\n")
    pos += frames
out.with_suffix(".srt").write_text("\n".join(subs), encoding="utf8")
(b / "list.txt").write_text("".join(f"file '{i}.mkv'\n" for i in ids))
run(
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    b / "list.txt",
    "-map",
    "0:v",
    "-map",
    "0:a",
    "-af",
    "loudnorm=I=-16:TP=-2:LRA=7,aresample=48000",
    "-ac",
    "2",
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-movflags",
    "+faststart",
    out.with_suffix(".mp4"),
)
print("Built", pos / 30)
