#!/usr/bin/env python3
"""Method B: pdfplumber word coordinates. Independent of method A text parsing (A = pdftotext -layout)."""
import re, json, pdfplumber
exec(open('extract.py').read().split('# ============ Method A ============')[0].split("records=[]")[0])  # reuse parse_val/NUM/PDF consts
exec("KPIS_PLACEHOLDER=1")
PERIODS_FY=['June 30, 2026','March 31, 2026','March 31, 2025','March 31, 2024']
src=open('extract.py').read()
KPIS=eval(re.search(r"KPIS=(\[.*?\])\nKPIU",src,re.S).group(1))
PEERS=['Our Company','Paras Defence and Space Technologies Limited','Data Patterns (India) Limited','Astra Microwave Products Limited','Zen Technologies Limited','Bharat Electronics Limited']
PEERCOLS=['Revenue from Operations','Face Value','Closing price Oct 7 2026','P/E','EPS (Basic)','EPS (Diluted)','RoNW','NAV per share']
PEERUNITS=['INR million','INR','INR','times','INR','INR','percent','INR per share']
KPIU=dict(KPIS)
VAL=re.compile(r'^(\(?-?(?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d+)?%?\)?\*?|NA|-|\[●\]\*?|#?\[●\]#?\*?|Refer)$')
B={}
def put(table,row,col,raw,page,unit,period=None):
    B[f"{table}|{row}|{col}|{period or ''}"]=dict(raw=raw,page=page,unit=unit,row=row,col=col,table=table,period=period)

def page_lines(pno):
    pg=PLUM.pages[pno-1]
    ws=pg.extract_words(x_tolerance=1.5,keep_blank_chars=False)
    ws.sort(key=lambda w:(w['top'],w['x0']))
    # merge detached '*' and 'Refer'+'Note'
    out=[]
    for w in ws:
        if out and w['text'] in('*','#','*#') and abs(w['top']-out[-1]['top'])<2 and w['x0']-out[-1]['x1']<3:
            out[-1]['text']+=w['text']; out[-1]['x1']=w['x1']; continue
        if out and w['text'] in('Note','note') and out[-1]['text']=='Refer' and abs(w['top']-out[-1]['top'])<2:
            out[-1]['text']='Refer'; out[-1]['x1']=w['x1']; continue
        out.append(dict(w))
    return out
def cluster(vals,gap):
    vs=sorted(vals); cl=[[vs[0]]]
    for v in vs[1:]:
        (cl[-1].append(v) if v-cl[-1][-1]<=gap else cl.append([v]))
    return [sum(c)/len(c) for c in cl]
def col_of(x,centres): return min(range(len(centres)),key=lambda i:abs(centres[i]-x))
def linegroup(ws,tol=3):
    ws=sorted(ws,key=lambda w:w['top']); L=[]
    for w in ws:
        if L and abs(w['top']-L[-1][0]['top'])<=tol: L[-1].append(w)
        else: L.append([w])
    return [sorted(l,key=lambda w:w['x0']) for l in L]

def simple_period(page,table,ncols,cols,units,top0,top1):
    ws=[w for w in page_lines(page) if top0<=w['top']<=top1]
    lines=linegroup(ws)
    # value cells = VAL words with x0>250
    cells=[w for w in ws if VAL.match(w['text']) and w['x0']>250]
    cen=cluster([w['x1'] for w in cells],25)
    assert len(cen)==ncols,(table,cen)
    for l in lines:
        label=' '.join(w['text'] for w in l if w['x0']<=250)
        if not re.match(r'(June 30, 2026|March 31, 20\d\d|Weighted Average)$',label): continue
        vc=[w for w in l if w['x0']>250 and VAL.match(w['text'])]
        for w in vc:
            ci=col_of(w['x1'],cen)
            put(table,label,cols[ci],w['text'],page,units[ci],None if label=='Weighted Average' else label)
def toprange(page,start,end):
    ws=page_lines(page)
    t0=[w['top'] for w in ws if w['text'].startswith(start)]
    return t0
# EPS: header 'Basic EPS#' ; table top ~339..400
simple_period(144,'EPS',3,['Basic EPS','Diluted EPS','Weight'],['INR per share','INR per share','weight'],335,400)
# RoNW page 145 : find header
ws=page_lines(145)
h=[w['top'] for w in ws if w['text']=='RoNW'][0]
simple_period(145,'RoNW',2,['RoNW','Weight'],['percent','weight'],h-3,h+90)
# NAV, P/E summary on 144/145 by label
for pg in (144,145):
    for l in linegroup(page_lines(pg)):
        label=' '.join(w['text'] for w in l if w['x0']<250)
        cells=[w for w in l if VAL.match(w['text']) and w['x0']>250]
        if pg==145 and re.match(r'^(As on June 30, 2026|As on March 31, 2026|- At the Floor Price|- At the Cap Price|Offer Price)',label) and cells:
            put('NAV',label.split('%')[0].strip(),'NAV per share',cells[0]['text'],145,'INR per share',label.replace('As on ','') if label.startswith('As on') else None)
        if label in('Highest','Lowest','Average') and len(cells)==1 and re.match(r'^[\d.]+$',cells[0]['text']):
            put('PeerPE_summary',label,'P/E ratio',cells[0]['text'],pg,'times')
        if pg==144 and label.startswith('Based on') and 'Fiscal 2026' in label and len(cells)==2:
            put('PE_price_band',label,'P/E at floor price',cells[0]['text'],144,'times')
            put('PE_price_band',label,'P/E at cap price',cells[1]['text'],144,'times')
# Peer comparison page 146
ws=page_lines(146)
hdr=[w for w in ws if w['text']=='NAV'][0]
tbl=[w for w in ws if hdr['top']<w['top']<hdr['top']+300]
cells=[w for w in tbl if VAL.match(w['text']) and w['x0']>150]
lines=[l for l in linegroup(cells,4) if len(l)>=8]
assert len(lines)==6,len(lines)
cen=cluster([w['x1'] for l in lines for w in l],8); assert len(cen)==8,cen
for name,l in zip(PEERS,lines):
    for w in l:
        ci=col_of(w['x1'],cen); put('PeerComparison',name,PEERCOLS[ci],w['text'],146,PEERUNITS[ci],'March 31, 2026')
# KPI tables (own + peer comparison)
def kpi_page(pno,table,ncols,names,period_for_page,period_override=None):
    ws=page_lines(pno)
    units=[w for w in ws if w['text']=='Units']
    if not units: return
    ux=units[0]['x1']
    srx=[w for w in ws if w['text']=='Sr.'][0]['x0']
    anchors=[w for w in ws if re.match(r'^\d{1,2}$',w['text']) and w['x0']<srx+40 and 1<=int(w['text'])<=22 and w['top']>units[0]['top']]
    return ws,ux,anchors
def run_kpi(pno,table,names,ncols,period_by_top):
    ws=page_lines(pno)
    hdr=[w for w in ws if w['text']=='Units']
    if not hdr: return
    ux=hdr[0]['x1']; srx=[w for w in ws if w['text']=='Sr.'][0]['x0']
    top0=hdr[0]['top']
    anchors=[w for w in ws if re.match(r'^\d{1,2}$',w['text']) and w['x0']<srx+45 and 1<=int(w['text'])<=22 and w['top']>top0]
    cells=[w for w in ws if VAL.match(w['text']) and w['x0']>ux+8 and w['top']>top0 and w not in anchors]
    # exclude footnote text region: cells must be near some anchor row (within 14pt) and anchors must precede
    cells=[w for w in cells if anchors and min(abs(w['top']-a['top']) for a in anchors)<=16 and w['top']<max(a['top'] for a in anchors)+16]
    cen=cluster([w["x1"] for w in cells],10)
    if len(cen)!=ncols: print([ (w["text"],round(w["x1"])) for w in cells if w["x1"]<470 or 590<w["x1"]<610])
    assert len(cen)==ncols,(pno,len(cen),cen)
    for w in cells:
        a=min(anchors,key=lambda a:abs(a['top']-w['top']+ (0 if True else 0)))
        # nearest-anchor by vertical midpoint of the row: wrapped rows put values between label lines, anchor stays at first line
        k=int(a['text']); ci=col_of(w['x1'],cen)
        per=period_by_top(w['top'])
        if table=='KPI_own': put(table,names[k-1][0],'value',w['text'],pno,KPIU[names[k-1][0]],PERIODS_FY[ci])
        else: put(table,names[k-1][0],PEERS[ci],w['text'],pno,KPIU[names[k-1][0]],per)
run_kpi(149,'KPI_own',KPIS,4,lambda t:None)
# peer KPI pages 150..155: period headings positions
heads=[]
for pno in range(150,156):
    ws=page_lines(pno)
    for l in linegroup(ws):
        txt=' '.join(w['text'] for w in l)
        m=re.search(r'As at (?:and|And) [Ff]or the period ended (June 30, 2026|March 31, 2026|March 31, 2025|March 31, 2024)',txt)
        if m: heads.append((pno,l[0]['top'],m.group(1)))
def per_for(pno):
    def f(top):
        cur=None
        for p,t,per in heads:
            if (p,t)<=(pno,top): cur=per
        return cur
    return f
for pno in range(150,156):
    run_kpi(pno,'KPI_peer_comparison',KPIS,6,per_for(pno))
json.dump(B,open('work/methodB.json','w'),indent=1,ensure_ascii=False)
from collections import Counter
print('Method B fields',len(B),Counter(v['table'] for v in B.values()))
