"""Build Excalidraw diagrams + PNG renders for the judge solution deck.

Single layout source of truth: each diagram defines boxes/arrows once;
we emit (a) a valid .excalidraw JSON (open in excalidraw.com to tweak)
and (b) a PNG render via PIL for embedding in the PPTX.
Output: docs/presentation/judge/diagrams/*.{excalidraw,png}
Run: python scripts/build-diagrams.py
"""
import json
import pathlib
import textwrap

from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'docs' / 'presentation' / 'judge' / 'diagrams'
OUT.mkdir(parents=True, exist_ok=True)

MAROON = (123, 30, 43)
ORANGE = (232, 119, 34)
DARK = (43, 43, 43)
GRAY = (110, 110, 110)
BG = (250, 247, 243)
GREEN_BG = (232, 245, 233)
RED_BG = (253, 237, 236)
BLUE_BG = (232, 240, 253)
AMBER_BG = (254, 243, 224)

_counter = [0]


def eid():
    _counter[0] += 1
    return f"el-{_counter[0]}"


def hexcol(c):
    return '#%02x%02x%02x' % c


FONT_CACHE = {}


def font(size):
    if size not in FONT_CACHE:
        for cand in ['C:/Windows/Fonts/arialbd.ttf', 'C:/Windows/Fonts/arial.ttf',
                     '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf']:
            p = pathlib.Path(cand)
            if p.exists():
                FONT_CACHE[size] = ImageFont.truetype(str(p), size)
                break
        else:
            FONT_CACHE[size] = ImageFont.load_default()
    return FONT_CACHE[size]


def wrap_lines(text, max_chars):
    lines = []
    for part in text.split('\n'):
        lines.extend(textwrap.wrap(part, width=max_chars) or [''])
    return lines


class Diagram:
    def __init__(self, name, title, width=1800, height=1020):
        self.name = name
        self.title = title
        self.width = width
        self.height = height
        self.boxes = []   # dict: id,x,y,w,h,label,sub,fill,stroke,bold
        self.arrows = []  # dict: from_id,to_id,label,dashed,color
        self.texts = []   # free texts

    def box(self, bid, x, y, w, h, label, sub='', fill=WHITE_BG if False else (255, 255, 255), stroke=DARK, bold=False):
        self.boxes.append(dict(id=bid, x=x, y=y, w=w, h=h, label=label, sub=sub, fill=fill, stroke=stroke, bold=bold))
        return bid

    def arrow(self, a, b, label='', dashed=False, color=DARK, via=None):
        self.arrows.append(dict(frm=a, to=b, label=label, dashed=dashed, color=color, via=via))

    def text(self, x, y, s, size=22, color=DARK, bold=True):
        self.texts.append(dict(x=x, y=y, text=s, size=size, color=color, bold=bold))

    def by_id(self, bid):
        return next(b for b in self.boxes if b['id'] == bid)

    # ---------- Excalidraw JSON ----------
    def to_excalidraw(self):
        elements = []
        # title
        elements.append(self._text_el(40, 24, self.title, 30, '#7b1e2b', bold=True))
        for b in self.boxes:
            elements.append(self._box_el(b))
            cx = b['x'] + b['w'] / 2
            label = b['label'] + (('\n' + b['sub']) if b['sub'] else '')
            tw = b['w'] - 24
            elements.append(self._text_el(cx - tw / 2, b['y'] + 10, label, 19, '#2b2b2b', width=tw, align='center'))
        for a in self.arrows:
            elements.append(self._arrow_el(a))
        for t in self.texts:
            elements.append(self._text_el(t['x'], t['y'], t['text'], t['size'], hexcol(t['color'])))
        return {
            'type': 'excalidraw',
            'version': 2,
            'source': 'https://excalidraw.com',
            'elements': elements,
            'appState': {'gridSize': None, 'viewBackgroundColor': '#faf7f3'},
            'files': {},
        }

    def _base(self, typ, x, y, w, h, stroke, fill='#ffffff'):
        return {
            'id': eid(), 'type': typ, 'x': x, 'y': y, 'width': w, 'height': h,
            'angle': 0, 'strokeColor': stroke, 'backgroundColor': fill,
            'fillStyle': 'solid', 'strokeWidth': 2, 'strokeStyle': 'solid',
            'roughness': 1, 'opacity': 100, 'groupIds': [], 'frameId': None,
            'roundness': {'type': 3} if typ == 'rectangle' else None,
            'seed': abs(hash((typ, x, y))) % 1000000, 'version': 1, 'versionNonce': abs(hash((x, y, typ))) % 1000000,
            'isDeleted': False, 'boundElements': None, 'link': None, 'locked': False,
        }

    def _box_el(self, b):
        el = self._base('rectangle', b['x'], b['y'], b['w'], b['h'], hexcol(b['stroke']), hexcol(b['fill']))
        return el

    def _text_el(self, x, y, text, size, color, width=600, align='left', bold=False):
        el = self._base('text', x, y, width, size * 1.4, color, 'transparent')
        el.update({
            'text': text, 'fontSize': size, 'fontFamily': 2, 'textAlign': align,
            'verticalAlign': 'top', 'containerId': None, 'originalText': text,
            'lineHeight': 1.25,
        })
        el['backgroundColor'] = 'transparent'
        return el

    def _arrow_el(self, a):
        fa, tb = self.by_id(a['frm']), self.by_id(a['to'])
        x1, y1 = fa['x'] + fa['w'] / 2, fa['y'] + fa['h'] / 2
        x2, y2 = tb['x'] + tb['w'] / 2, tb['y'] + tb['h'] / 2
        # rudimentary edge clipping: start/end at box borders facing each other
        dx, dy = x2 - x1, y2 - y1
        if abs(dx) >= abs(dy):
            sx = fa['x'] + fa['w'] if dx > 0 else fa['x']
            sy = y1
            tx = tb['x'] if dx > 0 else tb['x'] + tb['w']
            ty = y2
        else:
            sx, sy = x1, (fa['y'] + fa['h'] if dy > 0 else fa['y'])
            tx, ty = x2, (tb['y'] if dy > 0 else tb['y'] + tb['h'])
        el = self._base('arrow', sx, sy, abs(tx - sx), abs(ty - sy), hexcol(a['color']), 'transparent')
        el.update({
            'points': [[0, 0], [tx - sx, ty - sy]],
            'lastCommittedPoint': None, 'startBinding': None, 'endBinding': None,
            'startArrowhead': None, 'endArrowhead': 'arrow',
        })
        if a['dashed']:
            el['strokeStyle'] = 'dashed'
        return el

    # ---------- PNG render ----------
    def render(self, path):
        img = Image.new('RGB', (self.width, self.height), BG)
        d = ImageDraw.Draw(img, 'RGBA')
        d.text((40, 22), self.title, fill=MAROON, font=font(34))
        for a in self.arrows:
            self._draw_arrow(d, a)
        for b in self.boxes:
            d.rounded_rectangle([b['x'], b['y'], b['x'] + b['w'], b['y'] + b['h']], radius=18,
                                fill=b['fill'], outline=b['stroke'], width=4 if b['bold'] else 3)
            lines = wrap_lines(b['label'], max(10, int(b['w'] / 13)))
            if b['sub']:
                lines += wrap_lines(b['sub'], max(10, int(b['w'] / 15)))
            total_h = len(lines) * 26
            cy = b['y'] + (b['h'] - total_h) // 2
            for i, line in enumerate(lines):
                f = font((21 if len(line) <= 10 else 17) if i == 0 else 20)
                tw = d.textlength(line, font=f)
                d.text((b['x'] + (b['w'] - tw) // 2, cy + i * 26), line, fill=DARK, font=f)
        for t in self.texts:
            d.text((t['x'], t['y']), t['text'], fill=t['color'], font=font(t['size']))
        img.save(path)
        return path

    def _edge_points(self, a):
        fa, tb = self.by_id(a['frm']), self.by_id(a['to'])
        x1, y1 = fa['x'] + fa['w'] / 2, fa['y'] + fa['h'] / 2
        x2, y2 = tb['x'] + tb['w'] / 2, tb['y'] + tb['h'] / 2
        dx, dy = x2 - x1, y2 - y1
        if abs(dx) >= abs(dy):
            return ((fa['x'] + fa['w'] if dx > 0 else fa['x']), y1, (tb['x'] if dx > 0 else tb['x'] + tb['w']), y2)
        return (x1, (fa['y'] + fa['h'] if dy > 0 else fa['y']), x2, (tb['y'] if dy > 0 else tb['y'] + tb['h']))

    def _arrow_head(self, d, frm, to, col):
        import math
        x2, y2 = to
        ang = math.atan2(to[1] - frm[1], to[0] - frm[0])
        for da in (2.7, -2.7):
            hx = x2 + 18 * math.cos(ang + math.pi + da * 0.35)
            hy = y2 + 18 * math.sin(ang + math.pi + da * 0.35)
            d.line([(x2, y2), (hx, hy)], fill=col, width=3)

    def _draw_arrow(self, d, a):
        if a.get('via'):
            pts = a['via']
            for (ax, ay), (bx, by) in zip(pts, pts[1:]):
                if a['dashed']:
                    steps = max(2, int(((bx-ax)**2 + (by-ay)**2) ** 0.5 // 18))
                    for i in range(steps):
                        if i % 2 == 0:
                            d.line([(ax + (bx-ax)*i/steps, ay + (by-ay)*i/steps), (ax + (bx-ax)*(i+1)/steps, ay + (by-ay)*(i+1)/steps)], fill=a['color'], width=3)
                else:
                    d.line([(ax, ay), (bx, by)], fill=a['color'], width=3)
            self._arrow_head(d, pts[-2], pts[-1], a['color'])
            return
        x1, y1, x2, y2 = self._edge_points(a)
        col = a['color']
        if a['dashed']:
            steps = 24
            for i in range(steps):
                if i % 2 == 0:
                    xa = x1 + (x2 - x1) * i / steps
                    ya = y1 + (y2 - y1) * i / steps
                    xb = x1 + (x2 - x1) * (i + 1) / steps
                    yb = y1 + (y2 - y1) * (i + 1) / steps
                    d.line([(xa, ya), (xb, yb)], fill=col, width=3)
        else:
            d.line([(x1, y1), (x2, y2)], fill=col, width=3)
        # arrowhead
        import math
        ang = math.atan2(y2 - y1, x2 - x1)
        for da in (2.7, -2.7):
            hx = x2 - 16 * math.cos(ang - da + math.pi) if False else x2 + 16 * math.cos(ang + math.pi + da * 0.35)
            hy = y2 + 16 * math.sin(ang + math.pi + da * 0.35)
            d.line([(x2, y2), (hx, hy)], fill=col, width=3)
        if a['label']:
            mx, my = (x1 + x2) // 2, (y1 + y2) // 2
            f = font(19)
            tw = d.textlength(a['label'], font=f)
            d.rounded_rectangle([mx - tw / 2 - 6, my - 30, mx + tw / 2 + 6, my - 4], radius=8, fill=(255, 255, 255), outline=col, width=2)
            d.text((mx - tw / 2, my - 26), a['label'], fill=col, font=f)


WHITE_BG = (255, 255, 255)


def build_all():
    diagrams = []

    # ---- A: solution architecture ----
    A = Diagram('solution-architecture', 'AUreka solution architecture: who may do what')
    A.box('customer', 30, 300, 200, 150, 'CUSTOMER', 'speaks / types\nEN · Hindi · Hinglish', fill=AMBER_BG)
    A.box('browser', 290, 300, 250, 150, 'BROWSER APP', 'mic + VAD · secure keypad\nsimulated phone pane', fill=BLUE_BG)
    A.box('server', 600, 300, 230, 150, 'SERVER', 'API + WebSocket\nper-call tokens', fill=BLUE_BG)
    A.box('stt', 890, 300, 220, 150, 'SPEECH TO TEXT', 'Sarvam Saaras streaming\nElevenLabs Scribe · offline', fill=(255, 255, 255))
    A.box('scrub', 1170, 300, 200, 150, 'SCRUBBER', 'removes spoken secrets\nbefore AI sees text', fill=RED_BG)
    A.box('llm', 1430, 300, 230, 150, 'LLM PROPOSER', 'suggests intent ONLY\nuntrusted by design', fill=(255, 255, 255), stroke=GRAY)
    A.box('gateway', 1420, 545, 270, 170, 'GATEWAY DECIDES', 'caller match + scoped OTP\nownership · confirmations\nidempotency · reason codes', fill=RED_BG, stroke=MAROON, bold=True)
    A.box('bank', 1090, 560, 250, 150, 'BANK (SIMULATED)', 'balances · cards · blocks\nPostgres or SQLite', fill=GREEN_BG)
    A.box('kb', 760, 560, 250, 150, 'KNOWLEDGE BASE', 'approved passages only\ncitation + why-panel', fill=GREEN_BG)
    A.box('tts', 290, 560, 250, 150, 'TEXT TO SPEECH', 'Sarvam Bulbul pace+dict\nElevenLabs cached clips', fill=(255, 255, 255))
    A.box('speaker', 30, 560, 200, 150, 'SPEAKER', 'approved speech only', fill=AMBER_BG)
    A.box('audit', 600, 790, 330, 140, 'AUDIT CHAIN + ANCHOR', 'hash-chained · HMAC anchors\ntamper-evident evidence', fill=(255, 255, 255), stroke=MAROON)
    A.box('ledger', 1170, 790, 330, 140, 'CREDIT LEDGER + CACHE', 'hard budget caps\nTTS disk cache · fallback routing', fill=(255, 255, 255), stroke=GRAY)
    A.arrow('customer', 'browser')
    A.arrow('browser', 'server')
    A.arrow('server', 'stt')
    A.arrow('stt', 'scrub')
    A.arrow('scrub', 'llm')
    A.arrow('llm', 'gateway', 'intent only', color=MAROON)
    A.arrow('gateway', 'bank', '', color=MAROON)
    A.arrow('gateway', 'kb', 'grounded lookup', color=MAROON,
            via=[(1555, 715), (1555, 738), (900, 738), (900, 712)])
    A.arrow('gateway', 'tts', 'approved text', color=MAROON,
            via=[(1600, 715), (1600, 768), (542, 768), (542, 637)])
    A.arrow('tts', 'speaker')
    A.arrow('server', 'audit', 'decisions logged', dashed=True, color=GRAY,
            via=[(715, 450), (700, 765), (765, 788)])
    A.arrow('ledger', 'tts', '', dashed=True, color=GRAY,
            via=[(1335, 932), (1335, 975), (415, 975), (415, 712)])
    A.text(640, 452, 'RED = trust boundary: code decides, model only suggests', size=21, color=MAROON)
    diagrams.append(A)

    # ---- B: fraud journey flow ----
    B = Diagram('fraud-journey-flow', 'Journey 3 flow: fraud report to permanent block')
    steps = [
        ('intake', 'Caller: "someone used\nmy card"', AMBER_BG),
        ('verify', 'Verify caller\nkeypad OTP (scoped)', BLUE_BG),
        ('readback', 'Read back suspicious\ntransaction TXN-B02', (255, 255, 255)),
        ('preview', 'ACTION PREVIEW\nbefore anything runs', (255, 255, 255)),
        ('warn', 'Irreversibility\nwarning spoken', (255, 255, 255)),
        ('confirm', 'Confirm #1  →  Confirm #2\n(two separate yeses)', RED_BG),
        ('commit', 'Bank commits\nPERM BLOCK + receipt', GREEN_BG),
        ('speak', 'Verified match\nspoken to caller', GREEN_BG),
        ('transfer', 'Warm transfer\nto Disputes', AMBER_BG),
    ]
    x = 40
    ids = []
    for bid, label, fill in steps:
        B.box(bid, x, 330, 175, 150, label, fill=fill)
        ids.append(bid)
        x += 195
    for a, b in zip(ids, ids[1:]):
        B.arrow(a, b)
    B.text(40, 540, 'Safety rails on this path:', size=24, color=MAROON)
    B.box('rail1', 40, 590, 520, 130, 'OTP never spoken', 'mic muted · digits bypass ASR + LLM\ncode scoped to this one action', fill=RED_BG)
    B.box('rail2', 620, 590, 520, 130, 'No commit, no claim', 'success is spoken only after\nbank read-back verifies', fill=GREEN_BG)
    B.box('rail3', 1200, 590, 520, 130, 'Never stranded', 'block cannot complete →\npriority hotlist transfer', fill=BLUE_BG)
    B.arrow('preview', 'rail2', dashed=True, color=GRAY)
    B.arrow('verify', 'rail1', dashed=True, color=GRAY)
    B.arrow('transfer', 'rail3', dashed=True, color=GRAY)
    diagrams.append(B)

    # ---- C: differentiation ----
    C = Diagram('differentiation', 'Why AUreka is different')
    cols = [
        ('Typical LLM voice bot', 40, (255, 255, 255), GRAY, [
            'Prompt rules only ("never reveal OTP")',
            'Model can be talked into exceptions',
            'Can invent balances, charges, "done"',
            'Audit = chat transcript',
            'One vendor, pay per minute',
        ]),
        ('Traditional IVR menus', 620, (255, 255, 255), GRAY, [
            'Press 1… press 2… rigid scripts',
            'Breaks on Hinglish and free speech',
            'No understanding, only buttons',
            'Safe but frustrating; high abandonment',
            'Cheap to run, costly to use',
        ]),
        ('AUreka (this project)', 1200, RED_BG, MAROON, [
            'Gateway code decides; model only suggests',
            'OTP scoped, keypad-only, digest-stored',
            'No commit, no claim of success',
            'Hash-chained audit + signed anchors',
            'Dual-provider routing + cache caps cost',
        ]),
    ]
    for title, x, fill, stroke, rows in cols:
        C.box(f'col-{x}', x, 150, 540, 560, title, '', fill=fill, stroke=stroke, bold=(stroke == MAROON))
        cy = 215
        for r in rows:
            C.box(f'cell-{x}-{cy}', x + 25, cy, 490, 82, r, fill=(255, 255, 255), stroke=stroke)
            cy += 95
    C.text(40, 760, 'The wedge: natural conversation outside, vault discipline inside.', size=26, color=MAROON)
    diagrams.append(C)

    for d in diagrams:
        (OUT / f'{d.name}.excalidraw').write_text(json.dumps(d.to_excalidraw(), indent=1), encoding='utf-8')
        d.render(OUT / f'{d.name}.png')
        print(f'{d.name}: {len(d.boxes)} boxes, {len(d.arrows)} arrows')
    print('done ->', OUT)


if __name__ == '__main__':
    build_all()
