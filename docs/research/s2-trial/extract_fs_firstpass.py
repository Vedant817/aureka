#!/usr/bin/env python3
"""Blind first pass on restated financials. Generic trailing-numeric-column parser.
No per-row templates. Not tuned on these pages (page ranges come from section titles only).
"""
import re, json, subprocess
PDF='../raw/s2/Tonbo_RHP.pdf'
OFFSET=5
NUM=re.compile(r'^\(?-?[\d,]+(?:\.\d+)?\)?$|^-$')

def parse_tok(t):
    t=t.strip()
    if t=='-': return None, t, 'dash_nil'
    neg=t.startswith('(') and t.endswith(')')
    s=t.strip('()').replace(',','')
    try: v=float(s)
    except: return None, t, 'unparsed'
    return (-v if neg else v), t, 'ok'

def lines(p):
    return subprocess.run(['pdftotext','-f',str(p),'-l',str(p),'-layout',PDF,'-'],capture_output=True,text=True).stdout.splitlines()

# statements and the pdf pages that carry the title + continuation
BLOCKS=[
    ('statement_of_assets_and_liabilities',[332,333],4),
    ('statement_of_profit_and_loss',[334,335],4),
    ('statement_of_cash_flows',[336,337],4),
]
# Try to read period headers from the first page of each block (generic: dates in header lines)
DATE=re.compile(r'(June\s+30,\s+\d{4}|March\s+31,\s+\d{4}|March\s+31,\s+\d{4})')

fields=[]
uncertain=[]  # first-pass flags
for stmt,pages,ncols in BLOCKS:
    # header periods: collect date-like tokens from the first ~20 non-empty lines
    hdr=[]
    for ln in lines(pages[0])[:25]:
        hdr += DATE.findall(ln)
    # unique preserving order
    periods=[]
    for h in hdr:
        if h not in periods: periods.append(h)
    # If we find more or fewer than ncols date tokens, flag the whole statement's period mapping as uncertain
    period_uncertain = len(periods)!=ncols
    if period_uncertain:
        # pad or trim later per row
        uncertain.append(dict(statement=stmt,reason='period_header_count',found=periods))
    for p in pages:
        for ln in lines(p):
            parts=ln.split()
            # take trailing numeric tokens (up to 8, in case of extra note numbers)
            vals=[]
            i=len(parts)
            while i>0 and NUM.match(parts[i-1]):
                i-=1; vals.insert(0,parts[i])
            if len(vals)<2:  # need at least some numbers; first pass accepts 2..8
                continue
            label=' '.join(parts[:i]).strip()
            if not label: continue
            # drop a trailing standalone note number stuck to the label if present (already split)
            # If more than ncols trailing numbers, the leftmost may be a notes-number.
            # FIRST PASS: if len(vals)==ncols+1 and re.fullmatch(r'\d{1,2}', vals[0]): treat first as note, rest as amounts.
            # This is a generic heuristic, not tuned to a particular row.
            note=None
            amounts=vals
            conf='ok'
            if len(vals)==ncols+1 and re.fullmatch(r'\d{1,2}', vals[0]):
                note=vals[0]; amounts=vals[1:]; conf='ok_note_stripped'
            elif len(vals)!=ncols:
                # keep all, flag uncertain, do not drop
                conf='uncertain_column_count'
            for idx,tok in enumerate(amounts):
                val,raw,st=parse_tok(tok)
                per=periods[idx] if idx<len(periods) else None
                if period_uncertain or conf.startswith('uncertain') or per is None:
                    flag='uncertain'
                else:
                    flag='none'
                fields.append(dict(
                    statement=stmt,label=label,note_no=note,period=per,column_index=idx,
                    value=val,raw=raw,parse_status=st,pdf_page=p,printed_page=p-OFFSET,
                    first_pass_flag=flag,first_pass_reason=conf if flag!='none' or period_uncertain else None,
                    method='pdftotext-layout trailing-numeric tokens (generic, untuned)'
                ))

json.dump({'n':len(fields),'uncertain':sum(1 for f in fields if f['first_pass_flag']=='uncertain'),
           'period_issues':uncertain,
           'fields':fields}, open('work/fs_firstpass.json','w'), indent=1)
from collections import Counter
print('fields',len(fields),'uncertain',sum(1 for f in fields if f['first_pass_flag']=='uncertain'))
print('by stmt',Counter(f['statement'] for f in fields))
print('col counts sample: labels with unusual amount counts')
# show unique labels first 40
for stmt,pages,_ in BLOCKS:
    print('---',stmt,'periods guessed:', [u for u in uncertain if u['statement']==stmt])
print('period issues',uncertain)
# print a few labels
for f in fields[:15]:
    print(f['statement'][:20], f['pdf_page'], f['label'][:50], f['raw'], f['period'], f['first_pass_flag'])
