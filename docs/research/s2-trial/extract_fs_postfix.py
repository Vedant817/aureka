#!/usr/bin/env python3
"""Post-fix pass: still generic (no per-row templates). Fixes only:
- two-line date headers (June 30, / 2026)
- drop signature / place / date footer lines
- merge a numbers-only continuation into the previous label
- merge a no-number wrap line into the previous or next label
This is the post-fix, scored separately from first pass.
"""
import re, json, subprocess
PDF='../raw/s2/Tonbo_RHP.pdf'
OFFSET=5
NUM=re.compile(r'^\(?-?[\d,]+(?:\.\d+)?\)?$|^-$|^#REF!$')
DATE=re.compile(r'(June\s+30|March\s+31),?\s*(\d{4})?')
JUNK=re.compile(r'Place:|Date: September|For Kalyanasundaram|Chartered Accountants|Firm Registration|As per our Report|The accompanying notes|For and on behalf|Membership No|Managing Director|Company Secretary|Chief Financial|ANKITA AGARWALLA|ARVIND KONDANGI|CECILIA D|SIVASHANKAR|K\.M\. RANJITH|^Partner$|^Director$|^DIN:')

def parse_tok(t):
    t=t.strip()
    if t=='-': return None, t, 'dash_nil'
    if t=='#REF!': return None, t, 'spreadsheet_ref_error'
    neg=t.startswith('(') and t.endswith(')')
    try: v=float(t.strip('()').replace(',',''))
    except: return None, t, 'unparsed'
    return (-v if neg else v), t, 'ok'

def raw_lines(p):
    return subprocess.run(['pdftotext','-f',str(p),'-l',str(p),'-layout',PDF,'-'],capture_output=True,text=True).stdout.splitlines()

def periods_from_header(lines):
    # Join "June 30," line with a following year-only line in the header block
    text='\n'.join(lines[:18])
    text=re.sub(r'(June\s+30|March\s+31),?\s*\n\s*(20\d{2})', r'\1, \2', text)
    found=re.findall(r'(June\s+30,\s+20\d{2}|March\s+31,\s+20\d{2})', text)
    periods=[]
    for h in found:
        if h not in periods: periods.append(h)
    return periods

def split_row(ln):
    parts=ln.split()
    vals=[]
    i=len(parts)
    while i>0 and NUM.match(parts[i-1]):
        i-=1; vals.insert(0,parts[i])
    return ' '.join(parts[:i]).strip(), vals

BLOCKS=[
    ('statement_of_assets_and_liabilities',[332,333],4,
     {'March 31, 2024':'standalone','June 30, 2026':'consolidated','March 31, 2026':'consolidated','March 31, 2025':'consolidated'}),
    ('statement_of_profit_and_loss',[334,335],4,
     {'March 31, 2024':'standalone','June 30, 2026':'consolidated','March 31, 2026':'consolidated','March 31, 2025':'consolidated'}),
    ('statement_of_cash_flows',[336,337],4,
     {'March 31, 2024':'standalone','June 30, 2026':'consolidated','March 31, 2026':'consolidated','March 31, 2025':'consolidated'}),
]
fields=[]
meta={}
for stmt,pages,ncols,basis in BLOCKS:
    periods=periods_from_header(raw_lines(pages[0]))
    meta[stmt]={'periods':periods,'period_count_ok':len(periods)==ncols}
    # gather cleaned logical rows
    logical=[]  # (label, vals, page, flag)
    for p in pages:
        pending_label=''
        for ln in raw_lines(p):
            if not ln.strip(): continue
            if JUNK.search(ln) and not split_row(ln)[1]:
                continue
            if JUNK.search(ln) and re.search(r'Date: September|Place:', ln):
                continue
            label,vals=split_row(ln)
            # skip unit/title only
            if re.match(r'^(TONBO|CIN:|RESTATED|All amounts|\(Formerly|ASSETS|EQUITY AND|Non-Current|Current assets|Current liabilities|Financial (Assets|Liabilities)|Liabilities|Equity$|Expenses$|Tax expense|Other Comprehensive|Cash flow from|Particulars\b)', label) and not vals:
                continue
            if not label and not vals: continue
            if label and not vals:
                pending_label=(pending_label+' '+label).strip()
                continue
            if vals and not label:
                if logical and not logical[-1][1]:
                    # shouldn't happen
                    pass
                if pending_label:
                    logical.append([pending_label,vals,p,'merged_values_from_next_line'])
                    pending_label=''
                elif logical:
                    # numbers-only continuation: append? usually a wrap of previous label already stored with values — don't append columns blindly
                    logical.append([logical[-1][0]+' [orphan-values]',vals,p,'uncertain_orphan_values'])
                else:
                    logical.append(['[orphan-values]',vals,p,'uncertain_orphan_values'])
                continue
            # label + values
            if pending_label:
                label=(pending_label+' '+label).strip()
                pending_label=''
                flag='merged_wrapped_label'
            else:
                flag='ok'
            # strip a leading notes number if we have ncols+1
            if len(vals)==ncols+1 and re.fullmatch(r'\d{1,2}', vals[0]):
                vals=vals[1:]
            if len(vals)!=ncols:
                flag='uncertain_column_count'
            logical.append([label,vals,p,flag])
        if pending_label:
            # leftover wrap without values: attach to previous label if any
            if logical:
                logical[-1][0]=(logical[-1][0]+' '+pending_label).strip()
                if logical[-1][3]=='ok': logical[-1][3]='merged_trailing_wrap'
    for label,vals,p,flag in logical:
        for idx,tok in enumerate(vals):
            val,raw,st=parse_tok(tok)
            per=periods[idx] if idx<len(periods) else None
            b=basis.get(per) if per else None
            unc = flag.startswith('uncertain') or per is None or not meta[stmt]['period_count_ok']
            fields.append(dict(statement=stmt,label=label,period=per,basis=b,column_index=idx,
                value=val,raw=raw,parse_status=st,pdf_page=p,printed_page=p-OFFSET,
                flag='uncertain' if unc else 'none', reason=flag,
                method='pdftotext-layout post-fix: wrapped-header dates, footer skip, wrap merge'))
json.dump({'n':len(fields),'uncertain':sum(1 for f in fields if f['flag']=='uncertain'),
           'meta':meta,'fields':fields}, open('work/fs_postfix.json','w'), indent=1)
from collections import Counter
print('postfix fields',len(fields),'uncertain',sum(1 for f in fields if f['flag']=='uncertain'))
print(Counter(f['statement'] for f in fields))
print('meta',meta)
for stmt,_,_,_ in BLOCKS:
    print('\n',stmt)
    seen=set()
    for f in fields:
        if f['statement']==stmt and f['column_index']==0:
            if f['label'] in seen: continue
            seen.add(f['label'])
            vals=[x['value'] for x in fields if x['statement']==stmt and x['label']==f['label']]
            print(' ',f['flag'],f['reason'],f['label'][:70],vals)
