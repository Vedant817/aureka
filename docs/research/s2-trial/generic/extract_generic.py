#!/usr/bin/env python3
"""Generic, fail-closed RHP table extractor (S2 kill test).

Usage: extract_generic.py <rhp.pdf> <out.json>

Design rules
- Tables are found by SEBI ICDR mandated headings / standard line names, never by page number,
  peer count or row count.
- A field is emitted UNFLAGGED only if: value parses cleanly AND period AND label are resolved AND
  every applicable identity / cross-statement check passes. Everything else is emitted FLAGGED with reasons.
- Never crashes the whole run; a table that cannot be found becomes a flagged 'not_found' record.
"""
import re, sys, json, subprocess, hashlib, datetime, traceback
from collections import Counter, defaultdict, OrderedDict

# ---------------------------------------------------------------- basics
MONTHS = {m.lower(): i for i, m in enumerate(['January','February','March','April','May','June','July','August','September','October','November','December'], 1)}
MONTHS.update({'jan': 1, 'feb': 2, 'mar': 3, 'apr': 4, 'jun': 6, 'jul': 7, 'aug': 8, 'sep': 9, 'sept': 9, 'oct': 10, 'nov': 11, 'dec': 12})
MON_RE = r'(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)\.?'
DATE_RES = [
    re.compile(r'\b' + MON_RE + r'\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s*(\d{4})\b', re.I),            # June 30, 2026
    re.compile(r'\b(\d{1,2})(?:st|nd|rd|th)?[\s\-]+' + MON_RE + r'[\s\-,]*(\d{4}|\d{2})\b', re.I),       # 30 June 2026 / 31-Mar-26
]
NUM_DATE_RE = re.compile(r'\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b')
FY_RE = re.compile(r'\b(?:Fiscal(?:\s+Year)?|Financial\s+Year|FY|F\.Y\.)\s*[-:]?\s*(?:ended\s+)?(?:March\s+31,?\s*)?(\d{4}|\d{2})(?:\s*[-–/]\s*(\d{2,4}))?\b', re.I)

def _yr4(y):
    y = int(y)
    return y if y >= 100 else 2000 + y

def canon_dates(text):
    """Return ordered unique canonical period keys found in text. Fiscal years end on March 31 (Indian convention)."""
    out = []
    t = text
    for m in DATE_RES[0].finditer(t):
        out.append((m.start(), '%d-%02d-%02d' % (_yr4(m.group(3)), MONTHS[m.group(1).lower().rstrip('.')], int(m.group(2)))))
    for m in DATE_RES[1].finditer(t):
        out.append((m.start(), '%d-%02d-%02d' % (_yr4(m.group(3)), MONTHS[m.group(2).lower().rstrip('.')], int(m.group(1)))))
    for m in NUM_DATE_RE.finditer(t):
        d_, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if 1 <= mo <= 12 and 1 <= d_ <= 31:
            out.append((m.start(), '%d-%02d-%02d' % (y, mo, d_)))
    for m in FY_RE.finditer(t):
        a_ = m.group(1)
        if len(a_) == 2 and not m.group(2) and not re.match(r'^(FY|Fiscal)', m.group(0), re.I):
            continue
        yr = _yr4(a_)
        if m.group(2):
            e = m.group(2)
            yr = int(e) if len(e) == 4 else (yr // 100) * 100 + int(e)
            if len(e) == 2 and int(e) < yr % 100:
                yr += 100
        out.append((m.start(), '%d-03-31' % yr))
    out.sort()
    res = []
    for _, k in out:
        if k not in res:
            res.append(k)
    return res

def parse_num(tok):
    """-> dict(status, value, flags). status in ok|na|nil|placeholder|ref|text."""
    raw = tok.strip()
    s = raw
    if s.lower() in ('na', 'n.a.', 'n.a', 'n/a', 'nm', 'n.m.'):
        return dict(status='na', value=None, flags=[])
    if s in ('-', '–', '—', '--', '−') or s.lower() in ('nil',):
        return dict(status='nil', value=None, flags=[])
    if re.match(r'^[#*^]*\[[●•]\][#*^%@]*$', s) or s in ('●', '•'):
        return dict(status='placeholder', value=None, flags=[])
    if re.match(r'^refer\s+note', s, re.I):
        return dict(status='ref', value=None, flags=[])
    flags = []
    m = re.match(r'^([*#^@]*)(.*?)([*#^@]*)$', s)
    core = m.group(2)
    if m.group(1) or m.group(3):
        flags.append('footnote_mark')
    neg = False
    if re.match(r'^\(.*\)%?$', core):
        neg = True
        core = core.strip('()%') if core.endswith(')') else core[:-1].strip('()')
        core = core.strip('()')
        flags.append('bracket_negative')
    elif core.startswith(('-', '–', '−')):
        neg = True
        core = core[1:]
    pct = False
    if core.endswith('%'):
        pct = True
        core = core[:-1]
        flags.append('percent_sign')
    core = core.strip().rstrip(')')
    if not re.match(r'^\d[\d,]*(\.\d+)?$', core):
        return dict(status='text', value=None, flags=[])
    if ',' in core:
        flags.append('commas')
        if not (re.match(r'^\d{1,3}(,\d{3})*(\.\d+)?$', core) or re.match(r'^\d{1,2}(,\d{2})*,\d{3}(\.\d+)?$', core)):
            return dict(status='text', value=None, flags=['bad_comma_grouping'])
    v = float(core.replace(',', ''))
    dec = len(core.split('.')[1]) if '.' in core else 0
    return dict(status='ok', value=-v if neg else v, flags=flags, dec=dec, pct=pct)

NUMLIKE = re.compile(r'^(?:[*#^@]*\(?[-–−]?\d[\d,]*(?:\.\d+)?%?\)?%?[*#^@]*|[*#^@]*(?:NA|N\.A\.?|N/A|NM)[*#^@]*|[-–—]|nil|[*#^@]*\[[●•]\][*#^@%]*)$', re.I)
UNIT_RE = re.compile(r'^(?:₹|Rs\.?|INR)?\s*(?:in\s+)?(?:million|millions|crore|crores|lakh|lakhs|mn|bn|billion)s?(?:\)|\b.*)?$|^%$|^times$|^x$|^number$|^no\.? of days$|^in\s+₹\s+per\s+day$|^(?:in\s+)?₹$|^days$', re.I)

def clean_line(line):
    # normalise detached footnote marks: "(3.20) *" -> "(3.20)* " (length preserving)
    return re.sub(r'(?<=[\d\)\]%]) ([*#^@]+)(?=\s|$)', lambda m: m.group(1) + ' ', line.rstrip('\n'))

def split_segments(line):
    return [(m.start(), m.end(), m.group()) for m in re.finditer(r'\S+(?: \S+)*', line)]

def numeric_tokens_of_segment(seg_text, base):
    toks = [(base + m.start(), base + m.end(), m.group()) for m in re.finditer(r'\S+', seg_text)]
    if toks and all(NUMLIKE.match(t[2]) for t in toks):
        return toks
    if re.match(r'^refer\s+note', seg_text, re.I):
        return [(base, base + len(seg_text), seg_text)]
    return None

def parse_line(line):
    """-> dict(label, label_start, unit, values[(s,e,text)], indent)"""
    ln = clean_line(line)
    segs = split_segments(ln)
    if not segs:
        return dict(label='', label_start=None, unit=None, values=[], text='', indent=None)
    vals = []
    i = len(segs)
    while i > 0:
        toks = numeric_tokens_of_segment(segs[i - 1][2], segs[i - 1][0])
        if toks is None:
            break
        vals = toks + vals
        i -= 1
    left = segs[:i]
    # separate a label from categorical text cells (e.g. 'Consolidated' / 'Standalone' columns) that sit to its right
    label_segs = []; text_segs = []
    j = 0
    if len(left) > 1 and re.match(r'^(\d{1,2}|\(?[ivx]{1,4}[\).]|\(?[a-z]\)|[a-z]\.)$', left[0][2].strip(), re.I):
        label_segs.append(left[0]); j = 1
    if j < len(left):
        label_segs.append(left[j]); j += 1
    for k in range(j, len(left)):
        if text_segs or (left[k][0] - left[k - 1][1]) >= 5:
            text_segs.append(left[k])
        else:
            label_segs.append(left[k])
    unit = None
    if text_segs and vals and UNIT_RE.match(text_segs[-1][2].strip()):
        unit = text_segs[-1][2].strip(); text_segs = text_segs[:-1]
    elif not text_segs and label_segs and UNIT_RE.match(label_segs[-1][2].strip()) and vals:
        unit = label_segs[-1][2].strip()
        label_segs = label_segs[:-1]
    label = ' '.join(s[2] for s in label_segs).strip()
    return dict(label=label, label_start=(label_segs[0][0] if label_segs else None), unit=unit, values=vals,
                text=ln, indent=(segs[0][0]), textcells=[(s[0], s[1], s[2]) for s in text_segs])

def strip_footnote_ref(label):
    l = re.sub(r'\s*\(\s*\d{1,2}\s*\)\s*$', '', label)
    l = re.sub(r'(?<=[A-Za-z%\)])\(\s*\d{1,2}\s*\)', '', l)
    l = re.sub(r'\s+', ' ', l).strip()
    return l

# ---------------------------------------------------------------- document
class Doc:
    def __init__(self, pdf):
        self.pdf = pdf
        txt = subprocess.run(['pdftotext', '-layout', pdf, '-'], capture_output=True, text=True).stdout
        pages = txt.split('\f')
        if pages and not pages[-1].strip():
            pages = pages[:-1]
        self.pages = [p.split('\n') for p in pages]
        self.n = len(self.pages)
        # printed page numbers
        self.printed = {}
        offs = []
        for i, pl in enumerate(self.pages, 1):
            ne = [l.strip() for l in pl if l.strip()]
            if ne and re.match(r'^\d{1,4}$', ne[-1]):
                self.printed[i] = int(ne[-1]); offs.append(i - int(ne[-1]))
        self.offset = max(set(offs), key=offs.count) if offs else None
    def printed_page(self, p):
        if p in self.printed:
            return self.printed[p]
        return (p - self.offset) if self.offset is not None else None
    def first_lines(self, p, k=12):
        return [l.strip() for l in self.pages[p - 1] if l.strip()][:k]

def sha256_file(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for ch in iter(lambda: f.read(1 << 20), b''):
            h.update(ch)
    return h.hexdigest()

# ---------------------------------------------------------------- locating sections
def find_basis_section(doc):
    starts = []
    for p in range(1, doc.n + 1):
        fl = doc.first_lines(p, 5)
        if any(re.match(r'^(SECTION\s+[IVX]+\s*[:\-–]\s*)?BASIS FOR (THE )?(OFFER|ISSUE) PRICE\s*$', l, re.I) for l in fl[:4]):
            starts.append(p)
    if not starts:
        # fallback: the mandated sub-headings of the section
        for p in range(1, doc.n + 1):
            t = ' '.join(l for l in doc.first_lines(p, 60))
            if re.search(r'quantitative factors', t, re.I) and re.search(r'basic and diluted earnings per', t, re.I) and re.search(r'price/?\s*earning', t, re.I):
                starts.append(p); break
    if not starts:
        return None
    s = starts[0]
    end = None
    for p in range(s + 1, min(doc.n, s + 90) + 1):
        fl = doc.first_lines(p, 3)
        head0 = doc.first_lines(s, 1)
        if fl and fl[0] != (head0[0] if head0 else None) and re.match(r'^(STATEMENT OF (POSSIBLE )?(SPECIAL )?TAX BENEFITS|SPECIAL TAX BENEFITS|SECTION\s+[IVX]+\b|INDUSTRY OVERVIEW|OUR BUSINESS|STATEMENT OF TAX BENEFITS|CAPITAL STRUCTURE|OBJECTS OF THE (OFFER|ISSUE)|ABOUT OUR COMPANY)', fl[0], re.I):
            end = p - 1
            break
    if end is None:
        end = min(doc.n, s + 40)
    return (s, end)

TITLE_RES = OrderedDict([
    ('assets_liabilities', re.compile(r'^(?:annexure\s+\w+\s*[:\-–]?\s*)?(?:restated\s+)?(?:consolidated\s+)?(?:financial\s+)?(?:statements?\s+of\s+assets\s+and\s+liabilities|balance\s+sheet)\b', re.I)),
    ('profit_loss', re.compile(r'^(?:annexure\s+\w+\s*[:\-–]?\s*)?(?:restated\s+)?(?:consolidated\s+)?(?:financial\s+)?(?:statements?\s+of\s+(?:profit\s+and\s+loss|profit\s*&\s*loss|income|comprehensive\s+income)|profit\s+and\s+loss\s+statement)\b', re.I)),
    ('cash_flow', re.compile(r'^(?:annexure\s+\w+\s*[:\-–]?\s*)?(?:restated\s+)?(?:consolidated\s+)?(?:financial\s+)?(?:statements?\s+of\s+cash\s+flows?|cash\s+flows?\s+statements?)\b', re.I)),
])

def count_numeric_rows(lines):
    n = 0
    for l in lines:
        pl = parse_line(l)
        if pl['label'] and len(pl['values']) >= 2:
            n += 1
    return n

STMT_TITLE_RES = OrderedDict([
    ('assets_liabilities', re.compile(r'\b(statements?\s+of\s+assets\s+(and|&)\s+liabilities|balance\s+sheet|statements?\s+of\s+financial\s+position)\b', re.I)),
    ('profit_loss', re.compile(r'\b(statements?\s+of\s+(profit\s+(and|&)\s+loss|profit\s+or\s+loss|income|comprehensive\s+income)|profit\s+(and|&)\s+loss\s+statements?)\b', re.I)),
    ('cash_flow', re.compile(r'\b(statements?\s+of\s+cash\s+flows?|cash\s+flows?\s+statements?)\b', re.I)),
])

def page_title_kind(doc, p):
    for l in doc.first_lines(p, 10):
        if len(l) > 110 or len(l.split()) > 14:
            continue
        if re.search(r'\.{4,}|\bpage\b', l, re.I):
            continue
        if re.search(r'changes\s+in\s+equity|notes\s+to|significant\s+accounting', l, re.I):
            continue
        if not (l.isupper() or l.istitle() or re.match(r'^(annexure|restated|consolidated|standalone|statement)', l, re.I)):
            continue
        for k, rx in STMT_TITLE_RES.items():
            if rx.search(l):
                variant = 'consolidated' if re.search(r'consolidated', l, re.I) else ('standalone' if re.search(r'standalone', l, re.I) else '')
                return k, variant, l
    return None, '', ''

def find_statement_pages(doc, basis_start):
    """Every run of pages that starts with a statement title and holds numeric rows. Returns list of
    dict(kind, pages, variant, title, after_basis)."""
    info = {}
    for p in range(1, doc.n + 1):
        info[p] = page_title_kind(doc, p)
    nrows = {}
    def nr(p):
        if p not in nrows:
            nrows[p] = count_numeric_rows(doc.pages[p - 1])
        return nrows[p]
    runs = []
    p = 1
    covered = set()
    while p <= doc.n:
        k, variant, title = info[p]
        if k and p not in covered and nr(p) >= 8:
            run = [p]; nxt = p + 1
            while nxt <= doc.n:
                kk = info[nxt][0]
                if kk == k and nr(nxt) >= 1:
                    run.append(nxt); nxt += 1
                elif kk is None and nr(nxt) >= 8 and not re.search(r'changes\s+in\s+equity|notes\s+to', ' '.join(doc.first_lines(nxt, 10)), re.I):
                    run.append(nxt); nxt += 1
                else:
                    break
            runs.append(dict(kind=k, pages=run, variant=variant, title=title,
                             summary=bool(re.search(r'summary', title, re.I)),
                             after_basis=(basis_start is None or run[0] > basis_start)))
            covered.update(run); p = run[-1] + 1
        else:
            p += 1
    return runs

# ---------------------------------------------------------------- table block model
class Row:
    def __init__(self):
        self.label = ''; self.label_raw_parts = []; self.unit = None
        self.cells = {}          # col_index -> (text, page, lineno)
        self.page = None; self.line = None
        self.section = ''; self.parent = ''
        self.reasons = []        # row level reasons
        self.indent = None; self.srno = None
        self.merge_notes = []

def is_connector_end(s):
    return bool(re.search(r'\b(of|and|the|for|to|in|on|from|by|with|than|that|will|not|be|a|an|or|as|at|relating|defined|capital|net|other|&)\s*$', s, re.I)) or s.rstrip().endswith(('-', ',', '/'))

def starts_continuation(s):
    return bool(s) and (s[0].islower() or s[0] in '(' and not re.match(r'^\(\s*[ivx\d]+\s*\)', s) or s.startswith('(A+B'))

PERIOD_HEAD_RE = re.compile(r'(period|year|years|as (at|on|of)|fiscal|ended|months)', re.I)

def gather_blocks(doc, pages):
    """One block per contiguous run of data lines on a page (tables that span pages become several blocks)."""
    blocks = []
    cp = None
    for p in pages:
        lines = doc.pages[p - 1]
        parsed = [parse_line(l) for l in lines]
        n = len(lines)
        cpl = []
        for i, pl in enumerate(parsed):
            t = pl['text'].strip()
            if t and not pl['values'] and len(t) < 120 and PERIOD_HEAD_RE.search(t):
                ds = canon_dates(t)
                if len(ds) == 1:
                    cp = ds[0]
            cpl.append(cp)
        is_data = []
        for i, pl in enumerate(parsed):
            d = len(pl['values']) >= 1
            if d and not pl['label'] and len(pl['values']) == 1 and re.match(r'^\d{1,4}$', pl['values'][0][2]) and i >= n - 4:
                d = False  # printed page number
            if d and re.search(r'\b(January|February|March|April|May|June|July|August|September|October|November|December)\b', lines[i]) and not re.search(r'\d[\d,]*\.\d\d', lines[i]):
                d = False  # header line carrying month names
            if d and not pl['label'] and all(re.match(r'^(19|20)\d\d$', t[2]) for t in pl['values']):
                d = False  # header line made of years only (e.g. '2026 2026 2025 2024')
            is_data.append(d)
        cur = None; last = -99
        for i in range(n):
            if is_data[i]:
                if cur is None:
                    cur = dict(page=p, first=i)
                last = i
            elif cur is not None and (i - last) > 6 and lines[i].strip():
                cur['last'] = last
                cur['lines'] = lines; cur['parsed'] = parsed; cur['cp'] = cpl; cur['is_data'] = is_data
                blocks.append(cur); cur = None
        if cur is not None:
            cur['last'] = last
            cur['lines'] = lines; cur['parsed'] = parsed; cur['cp'] = cpl; cur['is_data'] = is_data
            blocks.append(cur)
    # header zone for each block
    for b in blocks:
        lines, parsed, is_data = b['lines'], b['parsed'], b['is_data']
        j = b['first'] - 1; blank = 0; hdr = []
        while j >= 0 and len(hdr) < 16:
            if not lines[j].strip():
                blank += 1
                if blank >= 5:
                    break
                j -= 1; continue
            blank = 0
            if is_data[j]:
                break
            tj = lines[j].strip()
            if len(tj) > 95 and len(tj.split()) >= 12 and not re.search(r'\S {3,}\S', tj):
                break
            if re.match(r'^(notes?\s*:|source\s*:)', tj, re.I):
                break
            hdr.append(j); j -= 1
        b['hdr'] = sorted(hdr)
    return blocks

# ---------------------------------------------------------------- column model
def cluster_spans(spans):
    spans = sorted(spans)
    cl = []
    for s, e in spans:
        if cl and s <= cl[-1][1]:
            cl[-1][1] = max(cl[-1][1], e)
            cl[-1][2].append((s, e))
        else:
            cl.append([s, e, [(s, e)]])
    return cl

def header_fragments(b):
    frags = []
    for j in b['hdr']:
        for (s, e, t) in split_segments(clean_line(b['lines'][j])):
            tt = t.strip()
            if len(tt) > 40 or len(tt.split()) >= 8 or tt.endswith((':', '.')):
                continue
            frags.append((j, s, e, tt))
    return frags

def build_columns(b, rows_tokens):
    """rows_tokens: list of lists of (s,e,text). Return columns [dict(s,e,c,hdr_text,header_frags)]"""
    spans = [(s, e) for r in rows_tokens for (s, e, t) in r]
    if not spans:
        return []
    cl = cluster_spans(spans)
    cols = []
    for s, e, members in cl:
        cols.append(dict(s=s, e=e, c=(s + e) / 2.0, frags=[]))
    frags = header_fragments(b)
    unassigned = []
    for (j, s, e, t) in frags:
        hit = [k for k, c in enumerate(cols) if (s - 1) <= c['c'] <= (e + 1)]
        if not hit:
            def gap(c):
                return max(c['s'] - e, s - c['e'], 0)
            ds = sorted((gap(c), k) for k, c in enumerate(cols))
            if ds[0][0] <= 6 and (len(ds) == 1 or ds[1][0] - ds[0][0] >= 2):
                hit = [ds[0][1]]
        for k in hit:
            cols[k]['frags'].append((j, s, t))
        if not hit:
            unassigned.append((j, s, e, t))
    # fallback: header stacks to the right of the label zone, matched left-to-right to columns that still lack a header
    lab_end = b.get('label_end', 0)
    miss = [k for k, c in enumerate(cols) if not c['frags']]
    stacks = []
    for (j, s, e, t) in sorted(unassigned, key=lambda x: x[1]):
        if s < lab_end:
            continue
        if stacks and s <= stacks[-1]['e'] + 1:
            stacks[-1]['e'] = max(stacks[-1]['e'], e); stacks[-1]['frags'].append((j, s, t))
        else:
            stacks.append(dict(s=s, e=e, frags=[(j, s, t)]))
    if miss and len(stacks) == len(miss):
        okp = all(abs((st['s'] + st['e']) / 2.0 - cols[k]['c']) <= 45 for st, k in zip(stacks, miss))
        if okp:
            for st, k in zip(stacks, miss):
                cols[k]['frags'] += st['frags']
                cols[k]['hdr_fallback'] = True
    for c in cols:
        c['frags'].sort()
        c['hdr_text'] = ' '.join(t for (_, _, t) in c['frags']).strip()
        c['dates'] = canon_dates(c['hdr_text'])
    return cols

def col_of(cols, s, e):
    c = (s + e) / 2.0
    best = None
    for k, col in enumerate(cols):
        if col['s'] - 1 <= c <= col['e'] + 1:
            return k
    return min(range(len(cols)), key=lambda k: abs(cols[k]['c'] - c))

# ---------------------------------------------------------------- row assembly
def numbered(parsed_rows):
    n = sum(1 for r in parsed_rows if re.match(r'^\d{1,2}$', r['label'].split(' ')[0] if r['label'] else ''))
    return len(parsed_rows) > 0 and n >= 0.6 * len(parsed_rows)

def assemble_rows(b):
    """Turn data lines + neighbouring label-only lines into logical rows. Returns (rows, notes)."""
    lines, parsed, is_data = b['lines'], b['parsed'], b['is_data']
    first, last = b['first'], b['last']
    idxs = list(range(first, last + 1))
    # first pass: classify each line
    items = []  # (kind, i, parsed)  kind: data | label | orphan | blank
    for i in idxs:
        pl = parsed[i]
        if not lines[i].strip():
            continue
        if is_data[i]:
            items.append(('data' if pl['label'] else 'orphan', i, pl))
        else:
            items.append(('label', i, pl))
    data_labels = [pl for k, i, pl in items if k == 'data']
    num = numbered(data_labels)
    rows = []
    cur = None
    ind_of = {}
    pending = []   # label-only lines awaiting attachment
    def new_row(i, pl, label, merge=None):
        r = Row(); r.label_parts = [label]; r.unit = pl['unit']; r.page = b['page']; r.line = i
        r.tokens = list(pl['values']); r.indent = pl['label_start']; r.merge_notes = list(merge or [])
        r.cp = b['cp'][i]
        return r
    for k, i, pl in items:
        if num:
            # numbered table: leading integer starts a row; everything else attaches to the current row
            m = re.match(r'^(\d{1,2})\s+(.*)$', pl['label']) if pl['label'] else None
            if k == 'data' and m:
                r = new_row(i, pl, m.group(2).strip()); r.srno = int(m.group(1))
                r.label_parts = [m.group(2).strip()]
                rows.append(r); cur = r
                continue
            if k == 'data' and not m and pl['label'] and re.match(r'^\d{1,2}$', pl['label']):
                r = new_row(i, pl, ''); r.srno = int(pl['label']); rows.append(r); cur = r; continue
            # attach to current row
            if cur is None:
                pending.append(pl['text'].strip()); continue
            if k == 'orphan':
                cur.tokens += pl['values']; cur.merge_notes.append('values_line_merged_by_srno')
            elif k == 'data':
                # unnumbered data line inside numbered table: label continuation + values
                cur.label_parts.append(pl['label']); cur.tokens += pl['values']; cur.merge_notes.append('values_line_merged_by_srno')
                if pl['unit'] and not cur.unit: cur.unit = pl['unit']
            else:
                cur.label_parts.append(pl['text'].strip())
            continue
        # unnumbered
        if k == 'label':
            t_ = pl['text'].strip()
            if not pending and cur is not None and (t_[:1].islower()):
                cur.label_parts.append(t_); cur.merge_notes.append('label_postwrap')
                continue
            pending.append(t_); ind_of[t_] = pl['label_start'] or 0
            continue
        if k == 'orphan':
            if pending and cur is None or pending:
                # label-only line(s) then a values-only line => one row (vertically split)
                r = new_row(i, pl, ' '.join(pending), merge=['label_values_vertical_split'])
                pending = []
                rows.append(r); cur = r
            elif cur is not None:
                if len(pl['values']) >= 2 and len(cur.tokens) >= len(pl['values']):
                    r = new_row(i, pl, '', merge=['unlabelled_values_row'])
                    rows.append(r); cur = r
                else:
                    cur.tokens += pl['values']; cur.merge_notes.append('orphan_values_merged')
            continue
        # data line with label
        label = pl['label']
        if pending:
            lab_join = ' '.join(pending)
            if starts_continuation(label) or is_connector_end(lab_join):
                label = (lab_join + ' ' + label).strip()
                merge = ['label_wrap_joined']
                pend_used = pending; pending = []
            else:
                # pending lines are headings/sections for subsequent rows
                merge = []
                pend_used = None
        else:
            merge = []; pend_used = None
        r = new_row(i, pl, label, merge=merge)
        if pending:
            r.heading_before = list(pending)
        elif pend_used is not None:
            r.heading_before = []
        rows.append(r); cur = r
        if pending and pend_used is None:
            r.heading_before = list(pending)
            pending = []
        r.heading_ind = [ind_of.get(h, 0) for h in (getattr(r, 'heading_before', None) or [])]
    return rows, num


# ---------------------------------------------------------------- table objects
class Table:
    def __init__(self, ttype, blocks_info):
        self.ttype = ttype
        self.blocks = blocks_info     # list of dict(page, rows, cols, num)
        self.fields = []
        self.table_id = None

class Field:
    def __init__(self, **kw):
        self.__dict__.update(kw)
        self.reasons = []
        self.checks = []
    def flag(self, r):
        if r not in self.reasons:
            self.reasons.append(r)
    def ok(self, c):
        if c not in self.checks:
            self.checks.append(c)
    def as_dict(self):
        d = {k: v for k, v in self.__dict__.items() if not k.startswith('_')}
        d['flagged'] = bool(self.reasons)
        return d

def norm_label(l):
    l = strip_footnote_ref(l)
    l = re.sub(r'^[-–•·]\s*', '', l).strip()
    return l

def ctx_text(doc, b, up=30):
    p = b['page']; lines = b['lines']
    start = max(0, b['first'] - up)
    txt = [l for l in lines[start:b['first']] if l.strip()]
    if b['first'] < 12 and p > 1:
        prev = [l for l in doc.pages[p - 2] if l.strip()][-14:]
        txt = prev + txt
    return ' '.join(' '.join(txt).split()).lower()

def hdr_text_of(b):
    return ' '.join(' '.join(b['lines'][j].strip() for j in b['hdr']).split()).lower()

def classify_block(doc, b, rows, cols):
    hdr = hdr_text_of(b)
    ctx = ctx_text(doc, b)
    labels = [norm_label(r.label_parts[0]).lower() for r in rows if r.label_parts and r.label_parts[0]]
    nval = len(cols)
    colhdr = ' '.join(c['hdr_text'] for c in cols).lower()
    allh = hdr + ' ' + colhdr
    if labels and set(l.split(' ')[0] for l in labels) <= {'highest', 'lowest', 'average', 'median', 'mean'} and len(labels) <= 4:
        return 'peer_pe_summary'
    if 'basic' in allh and 'diluted' in allh and ('eps' in allh or 'earnings per' in allh) and 'weight' in allh:
        return 'eps'
    if ('ronw' in allh or 'return on net worth' in allh) and 'weight' in allh and 'p/e' not in allh and 'eps' not in allh:
        return 'ronw'
    if ('face' in allh and ('closing' in allh or 'p/e' in allh) and 'eps' in allh and ('nav' in allh or 'net asset' in allh)):
        return 'peer_comparison'
    if any(l.startswith(('as on', 'as at', 'at the floor', '- at the floor', 'at the cap', '- at the cap', 'at offer', '- at offer', 'offer price', 'after the')) for l in labels) and ('net asset' in ctx or 'nav' in ctx):
        return 'nav'
    if 'floor price' in allh and 'p/e' in allh:
        return 'pe_band'
    if any(l.startswith('based on') for l in labels) and ('p/e' in ctx or 'price/earning' in ctx):
        return 'pe_band'
    if re.search(r'weighted average cost of acquisition|primary issuance|secondary transaction|date of allotment|date of transfer|price per share of our company|issue price|transaction price', allh + ' ' + ctx[-600:]):
        return 'transactions'
    if re.search(r'key performance|kpis?\b', allh) or re.search(r'key performance|kpis? (disclosed|set|of)', ctx[-900:]):
        return 'kpi'
    return 'other'

def build_block_table(doc, b, forced_type=None):
    le = 0
    for i in range(b['first'], b['last'] + 1):
        pl = b['parsed'][i]
        if b['is_data'][i] and pl['label'] and pl['label_start'] is not None:
            le = max(le, pl['label_start'] + len(pl['label']))
    b['label_end'] = le
    rows, num = assemble_rows(b)
    tokens = [[(s, e, t) for (s, e, t) in r.tokens] for r in rows]
    cols = build_columns(b, tokens)
    for r in rows:
        r.cells = {}
        for (s, e, t) in r.tokens:
            k = col_of(cols, s, e)
            r.cells.setdefault(k, []).append((s, e, t))
    ttype = forced_type or classify_block(doc, b, rows, cols)
    # notes column
    notes_cols = set(k for k, c in enumerate(cols) if re.match(r'^(notes?\b|note no)', c['hdr_text'], re.I))
    if not notes_cols and forced_type in ('bs', 'pl', 'cf') and len(cols) >= 3:
        c0 = cols[0]
        toks0 = [t[2] for r in rows for (s_, e_, t) in [()] for t in [tt for tt in [x for x in r.cells.get(0, [])]]] if False else [t for r in rows for (_, _, t) in r.cells.get(0, [])]
        if toks0 and not c0['dates'] and all(re.match(r'^\d{1,2}[a-z]?$', t) for t in toks0):
            notes_cols = {0}
    return dict(page=b['page'], rows=rows, cols=cols, num=num, ttype=ttype, block=b, notes_cols=notes_cols)

def resolve_periods(doc, bt, post_text=''):
    """Decide orientation and per-cell period. Returns dict(orient, colperiod{k}, rowperiod{id})."""
    cols = bt['cols']; rows = bt['rows']
    vcols = [k for k in range(len(cols)) if k not in bt['notes_cols']]
    coldated = {k: cols[k]['dates'][0] for k in vcols if len(cols[k]['dates']) == 1}
    row_dates = {}
    for ri, r in enumerate(rows):
        lab = ' '.join(r.label_parts)
        ds = canon_dates(lab)
        if len(ds) == 1:
            row_dates[ri] = ds[0]
    out = dict(orient=None, colperiod={}, rowperiod={})
    if len(coldated) >= max(2, int(0.6 * len(vcols))) and len(set(coldated.values())) >= 2:
        out['orient'] = 'column'; out['colperiod'] = coldated
    elif len(row_dates) >= 2:
        out['orient'] = 'row'; out['rowperiod'] = row_dates
    elif len(coldated) == len(vcols) and len(vcols) == 1:
        out['orient'] = 'column'; out['colperiod'] = coldated
    else:
        out['orient'] = 'context'
    return out

# ---------------------------------------------------------------- field emission
STAT_ROW = re.compile(r'^(weighted average|average|highest|lowest|median|mean)\b', re.I)

def emit_fields(doc, bt, ttype, table_id, post_dates=None):
    fields = []
    rows, cols = bt['rows'], bt['cols']
    per = resolve_periods(doc, bt)
    vcols = [k for k in range(len(cols)) if k not in bt['notes_cols']]
    # section / parent tracking
    section = ''
    stack = []
    parent = ''
    seen_labels = defaultdict(int)
    hdr_counts = Counter(cols[k]['hdr_text'] for k in vcols if cols[k]['hdr_text'])
    for ri, r in enumerate(rows):
        for h, hi in zip(getattr(r, 'heading_before', []) or [], getattr(r, 'heading_ind', []) or []):
            while stack and stack[-1][0] >= hi:
                stack.pop()
            stack.append((hi, h))
            section = ' > '.join(x[1] for x in stack)
        label_raw = ' '.join(x for x in r.label_parts if x).strip()
        lab = norm_label(label_raw)
        is_child = bool(re.match(r'^[-–•·]\s*\S', label_raw))
        if not is_child:
            parent = lab
        r.norm = lab
        r.section = section
        r.parent = parent if is_child else ''
        r.full_label = (parent + ' / ' + lab) if is_child and parent else lab
        for k in sorted(r.cells):
            if k in bt['notes_cols']:
                continue
            toks = r.cells[k]
            raw = ' '.join(t[2] for t in toks)
            pn = parse_num(raw if len(toks) == 1 else toks[0][2])
            f = Field(table_type=ttype, table_id=table_id, row_index=ri, col_index=k, row_label=r.full_label, row_label_raw=label_raw,
                      section=section, leaf=lab, is_child=is_child, column_label=cols[k]['hdr_text'], raw=raw, value=pn['value'], value_status=pn['status'],
                      unit=r.unit, pdf_page=r.page, printed_page=doc.printed_page(r.page), parse_flags=pn['flags'],
                      period=None, period_basis=None, decimals=pn.get('dec'))
            if len(toks) > 1:
                f.flag('multiple_tokens_in_cell(possible wrapped number)')
            if pn['status'] == 'text':
                f.flag('value_unparsed')
            # label resolution
            if not lab:
                f.flag('label_unresolved')
            elif lab[0].islower() or re.match(r'^[\)\],.;:]', lab) or re.match(r'^\d+[\.\)]?$', lab):
                f.flag('label_fragment')
            for mn in r.merge_notes:
                if mn in ('values_line_merged_by_srno', 'entity_postwrap', 'label_postwrap'):
                    pass
                else:
                    f.flag('row_assembly:' + mn)
            # period
            if ttype in ('bs', 'pl', 'cf', 'kpi', 'peer_comparison', 'eps', 'ronw', 'nav', 'pe_band', 'peer_pe_summary', 'transactions'):
                if per['orient'] == 'column':
                    pk = per['colperiod'].get(k)
                    if pk:
                        f.period = pk; f.period_basis = 'column_header'
                    else:
                        f.flag('period_unresolved')
                elif per['orient'] == 'row':
                    if STAT_ROW.match(lab):
                        f.period = 'statistic'; f.period_basis = 'statistic_row'
                    elif ri in per['rowperiod']:
                        f.period = per['rowperiod'][ri]; f.period_basis = 'row_label'
                    else:
                        f.flag('period_unresolved')
                else:
                    if ttype in ('peer_pe_summary',):
                        f.period = 'statistic'; f.period_basis = 'statistic_row'
                    elif ttype == 'peer_comparison':
                        if post_dates and len(post_dates) == 1:
                            f.period = post_dates[0]; f.period_basis = 'table_source_note'
                        else:
                            f.flag('period_unresolved')
                    elif ttype in ('kpi',) and r.cp:
                        f.period = r.cp; f.period_basis = 'context_heading'
                    elif ttype in ('nav', 'pe_band'):
                        ds = canon_dates(lab)
                        if len(ds) == 1:
                            f.period = ds[0]; f.period_basis = 'row_label'
                        elif ttype == 'pe_band':
                            f.period = 'price_band_dependent'; f.period_basis = 'n/a'
                        elif re.search(r'floor|cap|offer', lab, re.I):
                            f.period = 'price_dependent'; f.period_basis = 'n/a'
                        else:
                            f.flag('period_unresolved')
                    else:
                        f.flag('period_unresolved')
            if ttype == 'transactions':
                f.flag('unsupported_text_heavy_table')
            if ttype not in ('bs', 'pl', 'cf', 'transactions') and not cols[k]['hdr_text']:
                f.flag('column_label_unresolved')
            if ttype not in ('bs', 'pl', 'cf', 'transactions') and cols[k]['hdr_text'] and hdr_counts.get(cols[k]['hdr_text'], 0) > 1:
                f.flag('column_header_not_unique')
            if ttype not in ('bs', 'pl', 'cf', 'transactions') and len(r.cells) < len(vcols) and not STAT_ROW.match(lab):
                f.flag('row_incomplete(%d of %d columns)' % (len(r.cells), len(vcols)))
            fields.append(f)
    # duplicate (label, section, column, period) -> flag
    cnt = defaultdict(list)
    for f in fields:
        cnt[(f.row_label, f.section, f.col_index, f.period)].append(f)
    for key, fs in cnt.items():
        if len(fs) > 1 and ttype not in ('bs', 'pl', 'cf'):
            for f in fs:
                f.flag('duplicate_label_in_table')
    return fields, per

# ---------------------------------------------------------------- entity-table label repair
def extend_trailing_labels(b):
    """After the last data line, absorb short label-only lines (wrapped last entity name)."""
    lines, parsed = b['lines'], b['parsed']
    j = b['last'] + 1; ext = 0
    while j < len(lines) and ext < 6:
        t = lines[j].strip()
        if not t:
            break
        if parsed[j]['values'] or len(t) > 45 or re.match(r'^(source|notes?|\*|\^|#|\d+[\.\)]|\()', t, re.I) and not re.match(r'^\(', t):
            break
        if re.match(r'^(source|notes?)\b', t, re.I):
            break
        ext += 1; j += 1
    return ext

def entity_repair(bt):
    rows = bt['rows']
    if not rows:
        return
    pre_first = bool(getattr(rows[0], 'heading_before', None))
    top_aligned = not pre_first
    for ri, r in enumerate(rows):
        hb = getattr(r, 'heading_before', None) or []
        if hb:
            if top_aligned and ri > 0:
                rows[ri - 1].label_parts += hb
                rows[ri - 1].merge_notes.append('entity_postwrap')
                r.heading_before = []
            else:
                r.merge_notes.append('entity_label_alignment_ambiguous')
                if ri > 0:
                    rows[ri - 1].merge_notes.append('entity_label_alignment_ambiguous')
    bt['entity_top_aligned'] = top_aligned
    # trailing label lines after final data line
    b = bt['block']
    ext = extend_trailing_labels(b)
    if ext and top_aligned:
        tail = [b['lines'][b['last'] + 1 + i].strip() for i in range(ext)]
        rows[-1].label_parts += tail
        rows[-1].merge_notes.append('entity_postwrap')
    elif ext:
        rows[-1].merge_notes.append('entity_label_alignment_ambiguous')

# ---------------------------------------------------------------- identity engine helpers
def tolerance(vals_dec, nterms):
    d = max([x for x in vals_dec if x is not None] + [0])
    return 0.5 * (10 ** (-d)) * (nterms + 1) + 1e-9

TOTAL_RE = re.compile(r'^(total\b|net cash|net (increase|decrease)|net \((increase|decrease)\)|cash generated|operating profit|cash and cash equivalents at the end|cash and bank balances at the end)', re.I)

def matrix(fields):
    """rows[ri] -> {period: field}; plus row meta (label)."""
    rows = OrderedDict()
    for f in fields:
        if f.period is None or f.period == 'statistic':
            continue
        rows.setdefault((f.table_id, f.row_index), {'label': f.row_label, 'leaf': getattr(f, 'leaf', f.row_label), 'child': getattr(f, 'is_child', False), 'cells': {}})['cells'][f.period] = f
    return rows

def cellval(f):
    if f is None:
        return None
    if f.value_status == 'ok':
        return f.value
    if f.value_status == 'nil':
        return 0.0
    return None

def apply_subtotal_checks(fields, name):
    M = matrix(fields)
    keys = list(M.keys())
    periods = []
    for k in keys:
        for p in M[k]['cells']:
            if p not in periods:
                periods.append(p)
    stack = []
    for key in keys:
        row = M[key]
        lab = norm_label(row['label'])
        vals = {p: cellval(row['cells'].get(p)) for p in periods}
        has = [p for p in periods if row['cells'].get(p) is not None and vals[p] is not None]
        if not has:
            continue
        if TOTAL_RE.match(row['leaf']) and not row['child']:
            found = None
            n = len(stack)
            for k in list(range(2, n + 1)) + [1]:
                items = stack[-k:]
                okall = True
                for p in has:
                    terms = []
                    for it in items:
                        v = cellval(M[it]['cells'].get(p))
                        terms.append(0.0 if v is None and M[it]['cells'].get(p) is None else v)
                    if any(t is None for t in terms):
                        okall = False; break
                    decs = [row['cells'][p].decimals] + [M[it]['cells'][p].decimals for it in items if M[it]['cells'].get(p) is not None]
                    if abs(sum(terms) - vals[p]) > tolerance(decs, len(items)):
                        okall = False; break
                if okall:
                    found = k; break
            if found:
                for it in stack[-found:]:
                    for p in has:
                        c = M[it]['cells'].get(p)
                        if c is not None:
                            c.ok('subtotal_sum:' + norm_label(row['label'])[:40])
                for p in has:
                    row['cells'][p].ok('subtotal_sum_total')
                stack = stack[:-found]
            else:
                for p in has:
                    row['cells'][p].flag('identity_failed:subtotal(' + norm_label(row['label'])[:40] + ')')
                for it in stack:
                    for p in has:
                        c = M[it]['cells'].get(p)
                        if c is not None:
                            c.flag('identity_failed:subtotal_of(' + norm_label(row['label'])[:40] + ')')
                stack = []
            stack.append(key)
        else:
            stack.append(key)

def find_row(M, rx, exclude=None):
    for key, row in M.items():
        lab = norm_label(row['label'])
        if re.search(rx, lab, re.I) and not (exclude and re.search(exclude, lab, re.I)):
            return key
    return None

def eq_check(cells_terms, target, p, signs):
    """cells_terms: list of fields; signs list of +1/-1; target field."""
    vals = []
    for f, s in zip(cells_terms, signs):
        v = cellval(f)
        if v is None:
            return None
        vals.append(s * v)
    tv = cellval(target)
    if tv is None:
        return None
    decs = [f.decimals for f in cells_terms + [target]]
    return abs(sum(vals) - tv) <= tolerance(decs, len(cells_terms))

def tag(fs, ok, name):
    for f in fs:
        if f is None:
            continue
        if ok:
            f.ok(name)
        else:
            f.flag('identity_failed:' + name)

def apply_bs_identity(fields):
    M = matrix(fields)
    ta = find_row(M, r'^total assets$'); te = find_row(M, r'^total equity$'); tl = find_row(M, r'^total liabilities$')
    tel = find_row(M, r'^total equity (and|&) liabilities$')
    periods = set()
    for k in (ta, te, tl, tel):
        if k: periods |= set(M[k]['cells'])
    for p in periods:
        a = M[ta]['cells'].get(p) if ta else None
        e = M[te]['cells'].get(p) if te else None
        l = M[tl]['cells'].get(p) if tl else None
        el = M[tel]['cells'].get(p) if tel else None
        if a and e and l:
            r = eq_check([e, l], a, p, [1, 1]); 
            if r is not None: tag([a, e, l], r, 'assets=equity+liabilities')
        if a and el:
            r = eq_check([el], a, p, [1])
            if r is not None: tag([a, el], r, 'assets=total_equity_and_liabilities')
        if e and l and el:
            r = eq_check([e, l], el, p, [1, 1])
            if r is not None: tag([e, l, el], r, 'equity+liabilities=total_equity_and_liabilities')

def apply_pl_identity(fields):
    M = matrix(fields)
    rev = find_row(M, r'^revenue from operations'); oi = find_row(M, r'^other income')
    ti = find_row(M, r'^total income'); te = find_row(M, r'^total expenses?')
    pre = find_row(M, r'before exceptional'); exc = find_row(M, r'^exceptional')
    pbt = find_row(M, r'profit.*before tax', r'exceptional')
    pat = find_row(M, r'profit.*(for the (period|year)|after tax|net of tax)|^(restated )?profit.*for the', r'before')
    toci = find_row(M, r'^total other comprehensive'); tci = find_row(M, r'^total comprehensive')
    ttax = find_row(M, r'^total tax')
    keys = list(M.keys())
    periods = []
    for k in keys:
        for p in M[k]['cells']:
            if p not in periods: periods.append(p)
    for p in periods:
        g = lambda k: M[k]['cells'].get(p) if k else None
        if g(ti) and g(te) and g(pre):
            r = eq_check([g(ti), g(te)], g(pre), p, [1, -1]); 
            if r is not None: tag([g(ti), g(te), g(pre)], r, 'income-expenses=pbt_before_exceptional')
        base = g(pre) or None
        if g(pbt):
            if g(pre):
                if g(exc):
                    r1 = eq_check([g(pre), g(exc)], g(pbt), p, [1, -1]); r2 = eq_check([g(pre), g(exc)], g(pbt), p, [1, 1])
                    r = bool(r1) or bool(r2)
                    tag([g(pre), g(exc), g(pbt)], r, 'pbt=pbt_before_exceptional±exceptional')
                else:
                    r = eq_check([g(pre)], g(pbt), p, [1])
                    if r is not None: tag([g(pre), g(pbt)], r, 'pbt=pbt_before_exceptional')
            elif g(ti) and g(te):
                terms = [g(ti), g(te)]; signs = [1, -1]
                if g(exc): terms.append(g(exc))
                ok = False
                for sg in ([1, -1, -1], [1, -1, 1]) if g(exc) else ([1, -1],):
                    if eq_check(terms, g(pbt), p, list(sg)): ok = True
                tag(terms + [g(pbt)], ok, 'pbt=income-expenses±exceptional')
        if g(pbt) and g(pat) and pbt and pat:
            ib, ia = keys.index(pbt), keys.index(pat)
            if ia > ib:
                between = [k for k in keys[ib + 1:ia] if p in M[k]['cells'] and cellval(M[k]['cells'][p]) is not None]
                if ttax and ttax in between:
                    between = [ttax]
                if between:
                    terms = [g(pbt)] + [M[k]['cells'][p] for k in between]
                    r = eq_check(terms, g(pat), p, [1] + [-1] * len(between))
                    tag(terms + [g(pat)], bool(r), 'pbt-tax=pat')
        if g(pat) and g(toci) and g(tci):
            r = eq_check([g(pat), g(toci)], g(tci), p, [1, 1])
            if r is not None: tag([g(pat), g(toci), g(tci)], r, 'pat+oci=total_comprehensive')

def apply_cf_identity(fields_cf, fields_pl):
    Mc = matrix(fields_cf); Mp = matrix(fields_pl)
    npbt = find_row(Mc, r'(net )?profit.*before tax')
    pbt = find_row(Mp, r'profit.*before tax', r'exceptional')
    if npbt and pbt:
        for p, f in Mc[npbt]['cells'].items():
            g = Mp[pbt]['cells'].get(p)
            if g is not None:
                r = eq_check([f], g, p, [1])
                if r is not None: tag([f, g], r, 'cf_profit_before_tax=pl_pbt')

def apply_cash_reconciliation(fields_cf):
    Mc = matrix(fields_cf)
    net = find_row(Mc, r'^net (increase|decrease|\(decrease\)|change)|^net \(?increase')
    op = find_row(Mc, r'cash and (cash )?(equivalents|bank balances).*(beginning|opening)')
    cl = find_row(Mc, r'cash and (cash )?(equivalents|bank balances).*(end|closing)')
    if not (net and op and cl):
        return
    for p, f in Mc[net]['cells'].items():
        a, b = Mc[op]['cells'].get(p), Mc[cl]['cells'].get(p)
        if a is None or b is None:
            continue
        r = eq_check([a, f], b, p, [1, 1])
        if r is not None:
            tag([a, f, b], r, 'cash_reconciliation')
    # positive-only evidence that the period labels run in order: opening(next period) == closing(previous period)
    pers = sorted(p for p in Mc[cl]['cells'] if p in Mc[op]['cells'])
    for p0, p1 in zip(pers, pers[1:]):
        c0, o1 = Mc[cl]['cells'].get(p0), Mc[op]['cells'].get(p1)
        if cellval(c0) is not None and cellval(o1) is not None and abs(cellval(c0) - cellval(o1)) <= 0.0051:
            for g in (c0, o1):
                g.ok('cash_continuity')

def apply_eps_ties(pl_fields, basis_eps_fields):
    Mp = matrix(pl_fields)
    bas = find_row(Mp, r'^basic earnings per'); dil = find_row(Mp, r'^diluted earnings per')
    if not basis_eps_fields:
        return
    for f in basis_eps_fields:
        if f.period in (None, 'statistic'):
            continue
        which = None
        if re.search(r'basic', f.column_label, re.I): which = bas
        elif re.search(r'diluted', f.column_label, re.I): which = dil
        if not which:
            continue
        g = Mp[which]['cells'].get(f.period)
        if g is None:
            continue
        r = eq_check([f], g, f.period, [1])
        if r is not None:
            tag([f, g], r, 'eps_tie_pl_vs_basis')

def apply_wavg(fields, ttype):
    byc = defaultdict(list)
    def ck(f):
        l = f.column_label.lower()
        return 'weight' if 'weight' in l else ('basic' if 'basic' in l else ('diluted' if 'diluted' in l else (l or 'unlabelled')))
    for f in fields:
        byc[ck(f)].append(f)
    wcol = 'weight' if 'weight' in byc else None
    if wcol is None:
        return
    weights = {}
    for f in byc[wcol]:
        if f.value_status == 'ok':
            weights[f.row_index] = f.value
    for k, fs in byc.items():
        if k == wcol: continue
        wrow = [f for f in fs if STAT_ROW.match(f.row_label) and re.match(r'^weighted', f.row_label, re.I)]
        items = [f for f in fs if f.row_index in weights and f.value_status == 'ok' and weights[f.row_index] > 0 and not STAT_ROW.match(f.row_label)]
        if not wrow or not items:
            continue
        w = wrow[0]
        if w.value_status != 'ok': continue
        sw = sum(weights[f.row_index] for f in items)
        calc = sum(f.value * weights[f.row_index] for f in items) / sw
        decs = [w.decimals] + [f.decimals for f in items]
        if abs(calc - w.value) <= 0.5 * 10 ** (-max([d for d in decs if d is not None] + [0])) * 1.01 + 1e-9:
            tag(items + [w], True, 'weighted_average_recompute')
        else:
            tag(items + [w], False, 'weighted_average_recompute')

def colrole(col_label):
    l = col_label.lower()
    if re.search(r'\bp/?e\b', l) and 'ev' not in l: return 'pe'
    if 'closing' in l or 'price' in l and 'closing' in l: return 'close'
    if 'basic' in l and 'eps' in l: return 'eps_basic'
    if 'diluted' in l and 'eps' in l: return 'eps_diluted'
    if 'ronw' in l or 'return on net worth' in l: return 'ronw'
    if 'nav' in l or 'net asset' in l: return 'nav'
    if 'revenue' in l: return 'revenue'
    return None

def apply_peer_checks(peer_tables, pe_summaries, eps_fields, ronw_fields, nav_fields, pl_fields):
    for tf in peer_tables:
        by_row = defaultdict(dict)
        for f in tf:
            r = colrole(f.column_label)
            if r and r not in by_row[f.row_index]:
                by_row[f.row_index][r] = f
        ridx = sorted(by_row)
        if not ridx:
            continue
        issuer = ridx[0]
        peers = ridx[1:]
        for ri in peers:
            d = by_row[ri]
            if all(k in d for k in ('pe', 'close', 'eps_diluted')) and all(d[k].value_status == 'ok' for k in ('pe', 'close', 'eps_diluted')) and d['eps_diluted'].value:
                calc = d['close'].value / d['eps_diluted'].value
                tol = 0.5 * 10 ** (-(d['eps_diluted'].decimals or 2)) * d['close'].value / (d['eps_diluted'].value ** 2) + 0.006 + 0.0006 * abs(d['pe'].value)
                tag([d['pe'], d['close'], d['eps_diluted']], abs(calc - d['pe'].value) <= tol, 'peer_pe=close/diluted_eps')
        # summary vs peers
        pes = [by_row[ri]['pe'] for ri in peers if 'pe' in by_row[ri] and by_row[ri]['pe'].value_status == 'ok']
        for sm in pe_summaries:
            if not pes: continue
            vals = [f.value for f in pes]
            for f in sm:
                lab = f.row_label.lower()
                if f.value_status != 'ok': continue
                if lab.startswith('highest'): calc, tol = max(vals), 0.0051
                elif lab.startswith('lowest'): calc, tol = min(vals), 0.0051
                elif lab.startswith('average'): calc, tol = sum(vals) / len(vals), 0.0051 + 0.0
                else: continue
                okk = abs(calc - f.value) <= tol
                tag([f] + (pes if not okk else []), okk, 'peer_pe_summary=f(peer_pe_column)')
                if okk:
                    for g in pes:
                        g.ok('peer_pe_in_summary')
        # issuer row ties
        d = by_row[issuer]
        def latest_fy(fs):
            c = [f for f in fs if f.period and re.match(r'^\d{4}-03-31$', f.period or '')]
            if not c: return None
            m = max(f.period for f in c)
            return [f for f in c if f.period == m]
        eb = latest_fy([f for f in eps_fields if re.search('basic', f.column_label, re.I)])
        ed = latest_fy([f for f in eps_fields if re.search('diluted', f.column_label, re.I)])
        rr = latest_fy(ronw_fields)
        nv = latest_fy(nav_fields)
        for role, ref in (('eps_basic', eb), ('eps_diluted', ed), ('ronw', rr), ('nav', nv)):
            if role in d and ref and d[role].value_status == 'ok' and ref[0].value_status == 'ok':
                tag([d[role], ref[0]], abs(d[role].value - ref[0].value) <= 0.0051, 'issuer_peer_row_ties_basis_' + role)
        if 'revenue' in d and d['revenue'].period and d['revenue'].value_status == 'ok':
            Mp = matrix(pl_fields)
            rv = find_row(Mp, r'^revenue from operations')
            if rv and d['revenue'].period in Mp[rv]['cells']:
                g = Mp[rv]['cells'][d['revenue'].period]
                tag([d['revenue'], g], bool(eq_check([d['revenue']], g, d['revenue'].period, [1])), 'issuer_revenue_ties_pl')

def apply_kpi_cross(kpi_fields):
    """The issuer's own KPI table (period columns) must agree with the 'Our Company' column of the peer-KPI tables
    for the same KPI name and period."""
    def nl(t):
        return re.sub(r'[^a-z0-9%]', '', strip_footnote_ref(t or '').lower())
    own = {}
    for f in kpi_fields:
        if f.period_basis == 'column_header' and f.value_status == 'ok' and f.period:
            own.setdefault((nl(f.row_label), f.period), []).append(f)
    for f in kpi_fields:
        if f.period_basis == 'context_heading' and f.value_status == 'ok' and re.search(r'our company|^the company$', f.column_label or '', re.I):
            cands = own.get((nl(f.row_label), f.period))
            if cands and len(cands) == 1:
                g = cands[0]
                ok = abs(f.value - g.value) <= 0.5 * 10 ** (-max(f.decimals or 0, g.decimals or 0)) * 1.0001 + 1e-9
                tag([f, g], ok, 'kpi_issuer_own_vs_peer_table')

def apply_kpi_ties(kpi_fields, pl_fields):
    Mp = matrix(pl_fields)
    rv = find_row(Mp, r'^revenue from operations')
    pt = find_row(Mp, r'profit.*(for the (period|year)|after tax|net of tax)', r'before')
    for f in kpi_fields:
        if f.value_status != 'ok' or not f.period or f.period in ('statistic',):
            continue
        issuer = bool(re.search(r'our company|^the company|^company$', f.column_label, re.I)) or not f.column_label or bool(re.search(r'(period|year|fiscal|ended|march|june)', f.column_label, re.I))
        if not issuer:
            continue
        lab = norm_label(f.row_label)
        if re.match(r'^revenue from operations', lab, re.I) and rv and f.period in Mp[rv]['cells']:
            g = Mp[rv]['cells'][f.period]
            tag([f, g], bool(eq_check([f], g, f.period, [1])), 'kpi_revenue_ties_pl')
        elif re.match(r'^(pat|profit after tax|profit for the (year|period)|restated profit)', lab, re.I) and not re.search(r'margin|growth|%|ratio|per share', lab, re.I) and pt and f.period in Mp[pt]['cells']:
            g = Mp[pt]['cells'][f.period]
            tag([f, g], bool(eq_check([f], g, f.period, [1])), 'kpi_pat_ties_pl')
    # revenue growth
    by_tbl = defaultdict(list)
    for f in kpi_fields:
        by_tbl[(f.table_id, f.column_label if not f.period else '')].append(f)
    for key, fs in by_tbl.items():
        revs = {f.period: f for f in fs if re.match(r'^revenue from operations', norm_label(f.row_label), re.I) and f.value_status == 'ok' and f.period}
        grs = {f.period: f for f in fs if re.match(r'^revenue growth', norm_label(f.row_label), re.I) and f.value_status == 'ok' and f.period}
        pers = sorted(revs)
        for i, p in enumerate(pers):
            if i == 0 or p not in grs: continue
            prev = pers[i - 1]
            y0, y1 = int(prev[:4]), int(p[:4])
            if p[5:] == prev[5:] and y1 - y0 == 1 and revs[prev].value:
                calc = (revs[p].value / revs[prev].value - 1) * 100
                tag([grs[p], revs[p], revs[prev]], abs(calc - grs[p].value) <= 0.0051 + 0.0001 * abs(calc), 'revenue_growth_recompute')

# ---------------------------------------------------------------- orchestration
BASIS_EXPECTED = ['eps', 'ronw', 'nav', 'pe_band', 'peer_pe_summary', 'peer_comparison', 'kpi', 'transactions']
STMT_EXPECTED = {'assets_liabilities': 'bs', 'profit_loss': 'pl', 'cash_flow': 'cf'}

def inherit_dates(prev, bt):
    if prev is None:
        return
    vp = [k for k in range(len(prev['cols'])) if k not in prev['notes_cols']]
    vb = [k for k in range(len(bt['cols'])) if k not in bt['notes_cols']]
    if len(vp) != len(vb):
        return
    if any(bt['cols'][k]['dates'] for k in vb):
        return
    if all(abs(prev['cols'][a]['c'] - bt['cols'][b]['c']) <= 6 for a, b in zip(vp, vb)):
        for a, b in zip(vp, vb):
            bt['cols'][b]['dates'] = list(prev['cols'][a]['dates'])
            bt['cols'][b]['hdr_text'] = prev['cols'][a]['hdr_text']
            bt['cols'][b]['inherited'] = True

def post_table_dates(b):
    lines = b['lines']
    txt = ' '.join(l.strip() for l in lines[b['last'] + 1: b['last'] + 22])
    segs = re.findall(r'[^.]*?(?:financial year|fiscal|year ended|for the year)[^.]*\d{4}', txt, re.I)
    ds = []
    for sgm in segs:
        for d in canon_dates(sgm):
            if d not in ds: ds.append(d)
    return ds

class _LazyPages:
    def __init__(self, loader, n):
        self.loader = loader; self.n = n; self.cache = {}
    def __len__(self):
        return self.n
    def __getitem__(self, i):
        if i < 0:
            i += self.n
        if i not in self.cache:
            self.cache[i] = self.loader(i)
        return self.cache[i]

class PlumberDoc:
    """Second, independent text source: pdfplumber word boxes re-laid-out into character-column lines."""
    def __init__(self, base):
        import pdfplumber
        self.pdf = base.pdf; self.n = base.n; self.printed = base.printed; self.offset = base.offset
        self._pp = pdfplumber.open(base.pdf)
        self.pages = _LazyPages(self._load, base.n)
    def printed_page(self, p):
        if p in self.printed:
            return self.printed[p]
        return (p - self.offset) if self.offset is not None else None
    def first_lines(self, p, k=12):
        return [l.strip() for l in self.pages[p - 1] if l.strip()][:k]
    def _load(self, i):
        pg = self._pp.pages[i]
        words = pg.extract_words(x_tolerance=3, y_tolerance=2, keep_blank_chars=False, use_text_flow=False)
        if not words:
            return []
        wl = [(w['x1'] - w['x0']) / max(1, len(w['text'])) for w in words if len(w['text']) >= 3]
        wl.sort()
        cw = wl[len(wl) // 2] if wl else 4.5
        cw = max(3.0, min(cw, 7.0))
        words = sorted(words, key=lambda w: (round(w['top']), w['x0']))
        mw = []
        for w in words:
            if mw and abs(mw[-1]['top'] - w['top']) < 1.0 and 0 <= (w['x0'] - mw[-1]['x1']) <= 0.6:
                mw[-1] = dict(mw[-1], text=mw[-1]['text'] + w['text'], x1=w['x1'])
            else:
                mw.append(dict(w))
        words = mw
        lines = []
        for w in words:
            if lines and abs(lines[-1]['top'] - w['top']) <= 2.5:
                lines[-1]['w'].append(w)
            else:
                lines.append(dict(top=w['top'], w=[w]))
        out = []
        last_top = None
        for ln in lines:
            if last_top is not None:
                gap = ln['top'] - last_top
                if gap > 20:
                    out.extend([''] * min(3, int(gap // 14)))
            last_top = ln['top']
            ws = sorted(ln['w'], key=lambda w: w['x0'])
            s = ''; prev_x1 = None
            for w in ws:
                col = int(round(w['x0'] / cw))
                if prev_x1 is None:
                    s = ' ' * col + w['text']
                else:
                    gap_pts = w['x0'] - prev_x1
                    need = 2 if gap_pts >= 1.6 * cw else 1
                    sp = max(need, col - len(s))
                    if need == 2 and sp < 2:
                        sp = 2
                    if need == 1 and sp > 1 and gap_pts < 1.2 * cw:
                        sp = 1
                    s += ' ' * sp + w['text']
                prev_x1 = w['x1']
            out.append(s)
        return out

def _norm_key_text(t, n):
    return re.sub(r'[^a-z0-9]', '', (t or '').lower())[:n]

def field_key(f):
    return (f.table_type, f.pdf_page, f.period or '', re.sub(r'[^0-9a-z.\-]', '', (f.raw or '').lower()),
            _norm_key_text(f.row_label, 14), _norm_key_text(f.column_label, 10))

def _toks(t):
    return set(w for w in re.findall(r'[a-z]{4,}', (t or '').lower()))

def loose_key(f):
    return (f.table_type, f.pdf_page, f.period or '', re.sub(r'[^0-9a-z.\-]', '', (f.raw or '').lower()))

def labels_agree(a, b):
    ra, rb = _norm_key_text(a.row_label, 10), _norm_key_text(b.row_label, 10)
    if not (ra == rb or (_toks(a.row_label) & _toks(b.row_label)) or (not _toks(a.row_label) and not _toks(b.row_label))):
        return False
    if a.period_basis == 'column_header' and b.period_basis == 'column_header':
        return True
    ca, cb = a.column_label, b.column_label
    if not ca and not cb:
        return True
    return bool(_toks(ca) & _toks(cb)) or _norm_key_text(ca, 8) == _norm_key_text(cb, 8)

TXN_START_RE = re.compile(r'weighted average cost of acquisition|price per share of (our|the) company|primary issuances?|secondary (sale|transactions?)', re.I)

def transaction_token_fields(doc, basis, table_id):
    """Recent-share-transaction tables (primary issuances, secondary transactions, WACA) are multi-line, text-heavy
    tables that this extractor does not parse. Every numeric token inside them is still emitted, flagged, so that the
    table is neither silently skipped nor silently counted as correct."""
    fields = []
    started = False
    ri = 0
    for p in range(basis[0], basis[1] + 1):
        lines = doc.pages[p - 1]
        n = len(lines)
        for i, l in enumerate(lines):
            t = l.strip()
            if not t:
                continue
            if not started:
                if TXN_START_RE.search(t) and len(t) < 160:
                    started = True
                else:
                    continue
            if re.match(r'^\d{1,4}$', t) and i >= n - 4:
                continue
            segs = split_segments(clean_line(l))
            # paragraph prose (no wide gaps) carries no table values
            if len(t) > 100 and not re.search(r'\S {3,}\S', t):
                continue
            for (s_, e_, txt) in segs:
                if re.match(r'^\d{1,2},?\s+(19|20)\d\d$', txt.strip()):
                    continue
                toks = [(s_ + m.start(), s_ + m.end(), m.group()) for m in re.finditer(r'\S+', txt)]
                if not toks or not all(NUMLIKE.match(x[2]) for x in toks):
                    continue
                for (a, b, x) in toks:
                    if not re.search(r'\d', x) or re.match(r'^(19|20)\d\d$', x):
                        continue
                    if re.match(r'^\d{1,2}[.)]?$', x) and a < 8:
                        continue
                    pn = parse_num(x)
                    f = Field(table_type='transactions', table_id=table_id, row_index=ri, col_index=0, row_label=t[:60], row_label_raw=t[:60],
                              section='', column_label='', raw=x, value=pn['value'], value_status=pn['status'], unit=None,
                              pdf_page=p, printed_page=doc.printed_page(p), parse_flags=pn['flags'], period=None, period_basis=None,
                              decimals=pn.get('dec'))
                    f.flag('unsupported_text_heavy_table')
                    f.flag('period_unresolved')
                    fields.append(f)
            ri += 1
    return fields

def extract_all(doc, basis, runs, out):
    """One complete extraction pass over `doc`. Returns the list of Field objects (identity checks applied)."""
    by_type = defaultdict(list)
    tid = [0]
    def new_tid():
        tid[0] += 1; return tid[0]

    # ---------- Basis for Offer Price
    if basis is None:
        for t in BASIS_EXPECTED:
            out['not_found'].append(dict(table=t, reason='Basis for Offer Price section heading not found', flagged=True))
    else:
        try:
            blocks = gather_blocks(doc, range(basis[0], basis[1] + 1))
        except Exception as e:
            blocks = []; out['errors'].append('basis_blocks:' + repr(e) + traceback.format_exc()[-300:])
        merged_tid = {}
        offsets = defaultdict(int)
        for b in blocks:
            try:
                bt = build_block_table(doc, b)
                tt = bt['ttype']
                if tt == 'other':
                    out['skipped_tables'].append(dict(pdf_page=b['page'], first_label=(bt['rows'][0].label_parts[0] if bt['rows'] and bt['rows'][0].label_parts else ''), n_rows=len(bt['rows']), reason='numeric block inside Basis section not matching any mandated table type'))
                    continue
                if tt == 'transactions':
                    continue
                if tt == 'peer_comparison' or (tt == 'kpi' and not bt['num']):
                    entity_repair(bt)
                post = post_table_dates(b) if tt == 'peer_comparison' else None
                if tt not in merged_tid:
                    merged_tid[tt] = new_tid()
                fs, per = emit_fields(doc, bt, tt, merged_tid[tt], post_dates=post)
                for f in fs:
                    f.row_index += offsets[tt]
                    f.block_page = b['page']
                offsets[tt] += len(bt['rows'])
                by_type[tt].append(fs)
                out['tables'].append(dict(table_id=merged_tid[tt], type=tt, pdf_page=b['page'], rows=len(bt['rows']), cols=[c['hdr_text'] for c in bt['cols']], orient=per['orient'], numbered=bt['num']))
            except Exception as e:
                out['errors'].append('basis_block_p%s:%s' % (b['page'], repr(e)) + ' ' + traceback.format_exc()[-300:])
        try:
            tf = transaction_token_fields(doc, basis, new_tid())
            if tf:
                by_type['transactions'].append(tf)
                out['tables'].append(dict(table_id=tf[0].table_id, type='transactions', pdf_page=sorted(set(f.pdf_page for f in tf)), rows=None, note='numeric tokens only; table layout not parsed; all flagged'))
        except Exception as e:
            out['errors'].append('transactions:' + repr(e) + traceback.format_exc()[-300:])
        for t in BASIS_EXPECTED:
            if not by_type.get(t):
                out['not_found'].append(dict(table=t, reason='no table with the mandated headings/line names found in the Basis for Offer Price section', flagged=True))

    # ---------- restated statements (every run of pages that carries a statement title)
    recs = []
    for kind, abbr in STMT_EXPECTED.items():
        cand = [r for r in runs if r['kind'] == kind and r['after_basis']]
        if not cand:
            cand = [r for r in runs if r['kind'] == kind and not r['summary']]
            for r in cand:
                out['errors'].append('statement %s located before the Basis section only (pages %s); used anyway' % (kind, r['pages']))
        for r in runs:
            if r['kind'] == kind and r not in cand:
                out['skipped_tables'].append(dict(pdf_page=r['pages'][0], first_label=r['title'], n_rows=None, reason='statement title found in a summary section or before the Basis section (condensed copy); not extracted'))
        if not cand:
            out['not_found'].append(dict(table=abbr, reason='no statement title with numeric rows found (%s)' % kind, flagged=True))
            continue
        for r in cand:
            try:
                blocks = gather_blocks(doc, r['pages'])
                blocks = [b for b in blocks if (b['last'] - b['first'] + 1) >= 2]
                prev = None; offs = 0; tidk = new_tid(); fl = []
                for b in blocks:
                    bt = build_block_table(doc, b, forced_type=abbr)
                    inherit_dates(prev, bt)
                    fs, per = emit_fields(doc, bt, abbr, tidk)
                    for f in fs:
                        f.row_index += offs; f.block_page = b['page']; f.variant = r['variant']
                    offs += len(bt['rows'])
                    fl += fs; prev = bt
                    out['tables'].append(dict(table_id=tidk, type=abbr, variant=r['variant'], pdf_page=b['page'], rows=len(bt['rows']), cols=[c['hdr_text'] for c in bt['cols']], orient=per['orient'], periods=sorted(set(f.period for f in fs if f.period))))
                if not fl:
                    out['not_found'].append(dict(table=abbr, reason='statement pages found but no rows parsed (pages %s)' % r['pages'], flagged=True))
                else:
                    recs.append(dict(abbr=abbr, variant=r['variant'], pages=r['pages'], fields=fl))
            except Exception as e:
                out['errors'].append('statement_%s_p%s:%s' % (abbr, r['pages'][0], repr(e)) + ' ' + traceback.format_exc()[-300:])
                out['not_found'].append(dict(table=abbr, reason='processing error on pages %s: %s' % (r['pages'], repr(e)), flagged=True))
    out['meta']['statement_runs'] = [dict(type=x['abbr'], variant=x['variant'], pages=x['pages']) for x in recs]

    # ---------- identity checks (each guarded)
    def guard(name, fn, *a):
        try:
            fn(*a)
        except Exception as e:
            out['errors'].append('identity_%s:%s' % (name, repr(e)) + ' ' + traceback.format_exc()[-300:])
    def first(abbr, variant=None):
        c = [x for x in recs if x['abbr'] == abbr]
        if variant:
            cv = [x for x in c if x['variant'] == variant]
            if cv:
                return cv[0]
        cc = [x for x in c if x['variant'] == 'consolidated']
        return (cc or c or [None])[0]
    for x in recs:
        guard('subtotal_' + x['abbr'], apply_subtotal_checks, x['fields'], x['abbr'])
        if x['abbr'] == 'bs': guard('bs', apply_bs_identity, x['fields'])
        if x['abbr'] == 'pl': guard('pl', apply_pl_identity, x['fields'])
        if x['abbr'] == 'cf':
            pl = first('pl', x['variant'])
            if pl: guard('cf_pl', apply_cf_identity, x['fields'], pl['fields'])
            guard('cash_rec', apply_cash_reconciliation, x['fields'])
    pl_main = first('pl')
    plf = pl_main['fields'] if pl_main else []
    flat = lambda t: [f for fl in by_type.get(t, []) for f in fl]
    eps_f, ronw_f, nav_f = flat('eps'), flat('ronw'), flat('nav')
    if eps_f:
        guard('wavg_eps', apply_wavg, eps_f, 'eps')
        if plf: guard('eps_tie', apply_eps_ties, plf, eps_f)
    if ronw_f: guard('wavg_ronw', apply_wavg, ronw_f, 'ronw')
    pe_sum = by_type.get('peer_pe_summary', [])
    peer_tabs = [flat('peer_comparison')] if by_type.get('peer_comparison') else []
    guard('peer', apply_peer_checks, peer_tabs, pe_sum, eps_f, ronw_f, nav_f, plf)
    kpi_f = flat('kpi')
    if kpi_f and plf: guard('kpi', apply_kpi_ties, kpi_f, plf)
    if kpi_f: guard('kpi_cross', apply_kpi_cross, kpi_f)

    # statement completeness gates: the principal identity must have actually been verified for each statement run
    need = dict(bs=('assets=',), pl=('pbt-tax=pat', 'pbt=income-expenses', 'income-expenses=pbt'), cf=('cash_reconciliation',))
    for x in recs:
        have = any(c.startswith(need[x['abbr']]) for f in x['fields'] for c in f.checks)
        if not have:
            for f in x['fields']:
                f.flag('statement_principal_identity_not_verified(%s)' % x['abbr'])
    all_fields = []
    for t, fls in by_type.items():
        for fl in fls: all_fields += fl
    for x in recs:
        all_fields += x['fields']
    cnt = defaultdict(list)
    for f in all_fields:
        cnt[(f.table_type, getattr(f, 'variant', ''), f.row_label, f.section, f.column_label, f.period)].append(f)
    for k, fs in cnt.items():
        if len(fs) > 1 and k[4] != '':
            if k[0] in ('bs', 'pl', 'cf'):
                for n_, f in enumerate(sorted(fs, key=lambda x: (x.pdf_page, x.row_index))):
                    f.occurrence = n_ + 1
            else:
                for f in fs:
                    f.flag('duplicate_key_across_table')
    for f in all_fields:
        if f.table_type in ('bs', 'pl', 'cf') and not f.checks and not f.reasons:
            f.flag('no_identity_check_applicable_or_passed')
    return all_fields

def run(pdf):
    out = dict(meta=dict(), fields=[], tables=[], not_found=[], skipped_tables=[], errors=[])
    doc = Doc(pdf)
    out['meta'].update(pdf=pdf, pdf_sha256=sha256_file(pdf), pdf_pages=doc.n,
                       extractor_sha256=sha256_file(__file__), run_at=datetime.datetime.now().astimezone().isoformat(timespec='seconds'))
    basis = None
    try:
        basis = find_basis_section(doc)
    except Exception as e:
        out['errors'].append('basis_section:' + repr(e))
    if basis:
        out['meta']['basis_pages'] = list(basis)
    try:
        runs = find_statement_pages(doc, basis[0] if basis else None)
    except Exception as e:
        runs = []; out['errors'].append('statement_pages:' + repr(e))
    fieldsA = extract_all(doc, basis, runs, out)
    # ---------- second, independent text source (pdfplumber geometry); disagreement -> flag
    try:
        docB = PlumberDoc(doc)
        outB = dict(meta={}, fields=[], tables=[], not_found=[], skipped_tables=[], errors=[])
        fieldsB = extract_all(docB, basis, runs, outB)
        grpB = defaultdict(list)
        for g in fieldsB:
            grpB[loose_key(g)].append(g)
        n_dis = 0
        for f in fieldsA:
            cands = grpB.get(loose_key(f), [])
            hit = None
            for g in cands:
                if labels_agree(f, g):
                    hit = g; break
            if hit is not None:
                cands.remove(hit); f.ok('second_method_agrees')
            else:
                n_dis += 1
                f.flag('second_method_disagrees' if cands else 'second_method_missing')
        out['meta']['second_method'] = dict(source='pdfplumber word boxes', fields_B=len(fieldsB), A_not_confirmed_by_B=n_dis, errors_B=outB['errors'][:5])
    except Exception as e:
        out['errors'].append('second_method:' + repr(e) + traceback.format_exc()[-300:])
        for f in fieldsA:
            f.flag('second_method_unavailable')
    all_fields = fieldsA
    out['fields'] = [f.as_dict() for f in all_fields]
    n = len(out['fields']); nf = sum(1 for f in out['fields'] if f['flagged'])
    out['summary'] = dict(fields=n, flagged=nf, unflagged=n - nf, pct_flagged=round(100.0 * nf / n, 2) if n else None,
                          not_found_tables=len(out['not_found']), skipped_tables=len(out['skipped_tables']), errors=len(out['errors']))
    return out

if __name__ == '__main__':
    pdf, outp = sys.argv[1], sys.argv[2]
    try:
        res = run(pdf)
    except Exception as e:
        res = dict(meta=dict(pdf=pdf, extractor_sha256=sha256_file(__file__)), fields=[], tables=[], not_found=[dict(table='ALL', reason='fatal: ' + repr(e), flagged=True)], skipped_tables=[], errors=[traceback.format_exc()], summary=dict(fields=0))
    json.dump(res, open(outp, 'w'), indent=1, ensure_ascii=False)
    print(json.dumps(res['summary']))
