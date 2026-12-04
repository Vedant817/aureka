#!/usr/bin/env python3
"""Basis for Offer Price extraction trial: Tonbo Imaging RHP (pdf pages 143-156, printed 138-151).
Two independent methods:
  A = pdftotext -layout + whitespace/regex row parsing
  B = pdfplumber word coordinates (y-row grouping, x-column clustering)
Outputs basis-for-offer-price.json (before verification), and work/disagreements.json
"""
import re, json, subprocess, hashlib, sys, datetime
import pdfplumber
PDF='../../raw/s2/Paras_Healthcare_RHP.pdf'
OFFSET=5   # printed page = pdf page - 5
PLUM=pdfplumber.open(PDF)

# ---------- value parsing ----------
NUM=re.compile(r'^\(?-?[\d,]+(?:\.\d+)?%?\)?\*?$')
def parse_val(raw):
    s=raw.strip()
    flags=[]
    if s in ('NA','N.A.','N/A'): return dict(value=None,status='not_available',flags=[])
    if s in ('-','–'): return dict(value=None,status='dash_nil',flags=[])
    if '[●]' in s or s.startswith('[●'): return dict(value=None,status='placeholder_to_be_determined',flags=[])
    if s.lower().startswith('refer'): return dict(value=None,status='refer_note',flags=[])
    if s.endswith('*'): flags.append('star_footnote'); s=s[:-1]
    neg=False
    if s.startswith('(') :
        neg=True; flags.append('bracket_negative')
        # '(36.21%)' or '(3.20)'
        s=s.strip('()')
    elif s.endswith(')') and '(' in s: raise ValueError(raw)
    pct=False
    if s.endswith('%'): pct=True; s=s[:-1]; flags.append('percent_sign_in_cell')
    if ',' in s:
        flags.append('thousands_commas')
        if re.match(r'^\d{1,2}(,\d{2})+,\d{3}(\.\d+)?$',s): flags.append('indian_grouping')
    s=s.replace(',','')
    v=float(s)
    return dict(value=-v if neg else v,status='ok',flags=flags)

TOK=re.compile(r'\(?[\d,]+(?:\.\d+)?%?\)?\*?|NA|-|\[●\]\*?|#?\[●\]#?|Refer\s+[Nn]ote(?:\s*\d+#?)?')

def layout_lines(p):
    t=subprocess.run(['pdftotext','-f',str(p),'-l',str(p),'-layout',PDF,'-'],capture_output=True,text=True).stdout
    t=re.sub(r'(\d\))\s+\*',r'\1*',t)  # normalise detached footnote star '(3.20) *' -> '(3.20)*'
    return t.split('\n')

def tail_tokens(line,n):
    """right-anchored: last n cells split on 2+ spaces or single-space tokens that look like values"""
    line=re.sub(r'Refer\s+[Nn]ote\s*\d*#?','REFNOTE',line)
    parts=line.split()
    vals=[]
    while parts and len(vals)<n:
        tk=parts.pop()
        if tk=='REFNOTE' or NUM.match(tk) or tk in('NA','-') or '[●]' in tk: vals.append('Refer note' if tk=='REFNOTE' else tk)
        else: break
    vals.reverse(); return vals,' '.join(parts)

records=[]
def add(table,row,col,raw,pdfpage,method,unit,period,extra=None):
    pv=parse_val(raw)
    r=dict(table=table,row=row,column=col,raw=raw,value=pv['value'],value_status=pv['status'],parse_flags=pv['flags'],
           unit=unit,period=period,pdf_page=pdfpage,printed_page=pdfpage-OFFSET,method=method)
    if extra: r.update(extra)
    records.append(r)

# ============ Method A ============
A={}   # key -> raw
def keyf(table,row,col,period=None): return f"{table}|{row}|{col}|{period or ''}"
def putA(table,row,col,raw,page,unit,period=None):
    A[keyf(table,row,col,period)]=dict(raw=raw,page=page,unit=unit,row=row,col=col,table=table,period=period)

PERIODS_FY=['June 30, 2026','March 31, 2026','March 31, 2025','March 31, 2024']
def A_simple_period_table(page,startpat,table,cols,unit_map,rows_re=r'^\s*(June 30, 2026|March 31, 2026|March 31, 2025|March 31, 2024|Weighted Average)'):
    lines=layout_lines(page); on=False; n=0
    for ln in lines:
        if re.search(startpat,ln): on=True; continue
        if not on: continue
        m=re.match(rows_re,ln)
        if m:
            label=m.group(1)
            vals,_=tail_tokens(ln,len(cols))
            if label=='Weighted Average': cc=cols[:len(vals)]
            else:
                cc=cols
                if len(vals)!=len(cols): continue
            for c,v in zip(cc,vals): putA(table,label,c,v,page,unit_map[c],None if label=='Weighted Average' else label)
            n+=1
            if label=='Weighted Average': break
    return n
A_simple_period_table(144,r'Financial Year/ period ended\s+Basic EPS','EPS',['Basic EPS','Diluted EPS','Weight'],{'Basic EPS':'INR per share','Diluted EPS':'INR per share','Weight':'weight'})
# the weight cell for 'June 30, 2026' is '-'
# RoNW on page 145
A_simple_period_table(145,r'Financial Year/ period ended\s+RoNW','RoNW',['RoNW','Weight'],{'RoNW':'percent','Weight':'weight'})
# NAV page 145
lines=layout_lines(145)
for ln in lines:
    m=re.match(r'^\s*(As on June 30, 2026|As on March 31, 2026|- At the Floor Price|- At the Cap Price|Offer Price)\s+(.+?)\s*$',ln)
    if m and 'NAV' not in A.get('x',''):
        v=re.findall(r'[\d,]+\.\d+|\[●\]',m.group(2))
        if v: putA('NAV',m.group(1),'NAV per share',v[0],145,'INR per share',m.group(1).replace('As on ','') if m.group(1).startswith('As on') else None)
# Peer P/E summary (pages 144/145 - table split across page break)
for pg in (144,145):
    for ln in layout_lines(pg):
        m=re.match(r'^\s*(Highest|Lowest|Average)\s+([\d.]+)\s*$',ln)
        if m: putA('PeerPE_summary',m.group(1),'P/E ratio',m.group(2),pg,'times')
# P/E at floor/cap p144
for ln in layout_lines(144):
    m=re.match(r'^\s*(Based on (?:basic|diluted) EPS for Fiscal 2026)\s+(\[●\])\s+(\[●\])',ln)
    if m:
        putA('PE_price_band',m.group(1),'P/E at floor price',m.group(2),144,'times')
        putA('PE_price_band',m.group(1),'P/E at cap price',m.group(3),144,'times')
# Peer comparison page 146
PEERS=['Our Company','Paras Defence and Space Technologies Limited','Data Patterns (India) Limited','Astra Microwave Products Limited','Zen Technologies Limited','Bharat Electronics Limited']
PEERCOLS=['Revenue from Operations','Face Value','Closing price Oct 7 2026','P/E','EPS (Basic)','EPS (Diluted)','RoNW','NAV per share']
PEERUNITS=['INR million','INR','INR','times','INR','INR','percent','INR per share']
rows=[]
for ln in layout_lines(146):
    if re.search(r'\b(Standalone|Consolidated)\b',ln) and len(re.findall(r'\S+',ln))>=9:
        vals,_=tail_tokens(ln,8)
        if len(vals)==8: rows.append(vals)
assert len(rows)==6,len(rows)
for name,vals in zip(PEERS,rows):
    for c,u,v in zip(PEERCOLS,PEERUNITS,vals): putA('PeerComparison',name,c,v,146,u,'March 31, 2026' )
# KPI own table p149
KPIS=[('Revenue from Operations','INR million'),('Revenue Growth','percent'),('Gross Profit','INR million'),('Gross Profit Margin','percent'),('EBITDA','INR million'),('EBITDA Margin','percent'),('PAT','INR million'),('PAT Margin','percent'),('ROCE','percent'),('ROE','percent'),('Net Tangible Fixed Asset Turnover','times'),('Working Capital Days','days'),('Export Share % in Revenue','percent'),('Revenue Split (Tactical)','INR million'),('Revenue Split (Platform)','INR million'),('Revenue Split (Others)','INR million'),('Confirmed Order Book','INR million'),('Orderbook Split (Domestic)','INR million'),('Orderbook Split (International)','INR million'),('Orderbook Split (Tactical)','INR million'),('Orderbook Split (Platform)','INR million'),('Orderbook Split (Others)','INR million')]
KPIU=dict(KPIS)
for ln in layout_lines(149):
    m=re.match(r'^\s{0,12}(\d{1,2})\s{2,}(\S.*?)\s{2,}(?:₹ million|%|Times|No of Days)\s{2,}(.+)$',ln)
    if m:
        k=int(m.group(1)); 
        vals,_=tail_tokens(m.group(3),4)
        if len(vals)!=4: print('A KPI row issue',ln); continue
        name=KPIS[k-1][0]
        for per,v in zip(PERIODS_FY,vals): putA('KPI_own',name,'value',v,149,KPIU[name],per)
# KPI peer comparison pages 150-155
KPICOMP=['Our Company','Paras Defence and Space Technologies Limited','Data Patterns (India) Limited','Astra Microwave Products Limited','Zen Technologies Limited','Bharat Electronics Limited']
period=None
PERHEAD=re.compile(r'As at (?:and|And) [Ff]or the period ended (June 30, 2026|March 31, 2026|March 31, 2025|March 31, 2024)')
for pg in range(150,156):
    pending=None
    for ln in layout_lines(pg):
        m=PERHEAD.search(ln)
        if m: period=m.group(1); continue
        if period is None: continue
        m=re.match(r'^\s{0,14}(\d{1,2})\s{2,}(\S.*)$',ln)
        if m and 1<=int(m.group(1))<=22:
            pending=[int(m.group(1)),m.group(2)]
            refnote_pending = bool(re.search(r'Refer\s+Note\s*$',m.group(2)))
            vals,_=tail_tokens(re.sub(r'(₹ million|No of Days|Refer\s+Note\s*$)','',m.group(2)),6)
            # careful: name may contain NA-looking tokens? no
            if len(vals)==6: 
                for comp,v in zip(KPICOMP,vals): putA('KPI_peer_comparison',KPIS[pending[0]-1][0],comp,v,pg,KPIU[KPIS[pending[0]-1][0]],period)
                pending=None
            continue
        if pending:
            vals,_=tail_tokens(re.sub(r'(₹ million|No of Days)','',ln),6)
            if len(vals)==5 and refnote_pending: vals=['Refer note 1#']+vals
            if len(vals)==6 and re.search(r'\S',ln):
                # wrapped row: values appear on continuation line
                for comp,v in zip(KPICOMP,vals): putA('KPI_peer_comparison',KPIS[pending[0]-1][0],comp,v,pg,KPIU[KPIS[pending[0]-1][0]],period)
                pending=None
json.dump(A,open('work/methodA.json','w'),indent=1,ensure_ascii=False)
print('Method A fields',len(A))
from collections import Counter
print(Counter(v['table'] for v in A.values()))
