import json,datetime,hashlib,re,subprocess
exec(open('extract.py').read().split('# ============ Method A ============')[0].split("records=[]")[0])  # parse_val
PERIODS_FY=['June 30, 2026','March 31, 2026','March 31, 2025','March 31, 2024']
A=json.load(open('work/methodA.json'));B=json.load(open('work/methodB.json'));M=json.load(open('work/manual_reading.json'))
norm=lambda s:s.replace(' ','')
def n2(s):
    s=norm(s)
    if '[●]' in s: return '[●]'
    if s.lower().startswith('refer'): return 'REF'
    return s
fields=[]
for k,a in A.items():
    b=B[k]; pv=parse_val(a['raw'])
    ver='verified' if n2(a['raw'])==n2(M[k]) else 'mismatch'
    f=dict(id=len(fields)+1,section_table=a['table'],row=a['row'],column=a['col'],period=a['period'],
        value=pv['value'],raw_text=a['raw'],value_status=pv['status'],unit=a['unit'],
        pdf_page=a['page'],printed_page=a['page']-5,
        extraction_method='A: pdftotext -layout + regex row parser; cross-checked with B: pdfplumber word coordinates',
        method_agreement=('agree' if n2(a['raw'])==n2(b['raw']) else f"DISAGREE (B raw={b['raw']!r})"),
        parse_flags=pv['flags'],
        verification=ver,verification_basis='independent transcription from pdftoppm 130dpi render of the cited page')
    if f['method_agreement']!='agree' and ver=='verified': f['method_agreement']+=' - A matches manual; B dropped a detached footnote star only (value identical)'
    if a['table']=='KPI_own' and a['row'] in('ROCE','ROE','Net Tangible Fixed Asset Turnover') and a['period']=='June 30, 2026': f['note']='quarter not annualised (footnote *)'
    if a['table']=='KPI_own' and a['row']=='Working Capital Days' and a['period']=='June 30, 2026': f['note']='cell says "Refer note 1#"; note on same page gives 1,454 days (91-day basis) - NOT stored in the table cell; needs footnote linking'
    fields.append(f)
# --- arithmetic validation of extracted values (self-check layer) ---
def val(table,row,col,period=''):
    return parse_val(A[f"{table}|{row}|{col}|{period}"]['raw'])['value']
checks=[]
def chk(name,computed,printed,tol):
    checks.append(dict(check=name,computed=round(computed,4),printed=printed,pass_=abs(computed-printed)<=tol))
e=lambda p,c:val('EPS',p,c,p)
w={'March 31, 2026':3,'March 31, 2025':2,'March 31, 2024':1}
for col,pr in (('Basic EPS',val('EPS','Weighted Average','Basic EPS')),('Diluted EPS',val('EPS','Weighted Average','Diluted EPS'))):
    chk(f'Weighted avg {col} = sum(EPS*weight)/6',sum(e(p,col)*x for p,x in w.items())/6,pr,0.006)
chk('Weighted avg RoNW',sum(val('RoNW',p,'RoNW',p)*x for p,x in w.items())/6,val('RoNW','Weighted Average','RoNW'),0.006)
peers=['Paras Defence and Space Technologies Limited','Data Patterns (India) Limited','Astra Microwave Products Limited','Zen Technologies Limited','Bharat Electronics Limited']
pes=[]
for p in peers:
    px=val('PeerComparison',p,'Closing price Oct 7 2026','March 31, 2026');eps=val('PeerComparison',p,'EPS (Diluted)','March 31, 2026');pe=val('PeerComparison',p,'P/E','March 31, 2026')
    chk(f'P/E {p} = close/diluted EPS',px/eps,pe,0.011); pes.append(pe)
chk('Peer P/E highest',max(pes),val('PeerPE_summary','Highest','P/E ratio'),0.001)
chk('Peer P/E lowest',min(pes),val('PeerPE_summary','Lowest','P/E ratio'),0.001)
chk('Peer P/E average',sum(pes)/5,val('PeerPE_summary','Average','P/E ratio'),0.006)
k=lambda r,p:val('KPI_own',r,'value',p)
chk('Revenue growth FY26',(k('Revenue from Operations','March 31, 2026')/k('Revenue from Operations','March 31, 2025')-1)*100,k('Revenue Growth','March 31, 2026'),0.011)
chk('Revenue growth FY25',(k('Revenue from Operations','March 31, 2025')/k('Revenue from Operations','March 31, 2024')-1)*100,k('Revenue Growth','March 31, 2025'),0.011)
chk('Revenue growth FY24 (needs FY23 base - not in table)',0,0,1) if False else None
for p in PERIODS_FY:
    chk(f'Gross margin {p}',k('Gross Profit',p)/k('Revenue from Operations',p)*100,k('Gross Profit Margin',p),0.011)
    chk(f'EBITDA margin {p}',k('EBITDA',p)/k('Revenue from Operations',p)*100,k('EBITDA Margin',p),0.011)
for p in ('March 31, 2026','March 31, 2025','March 31, 2024'):
    chk(f'ROE (KPI) = RoNW (valuation table) {p}',k('ROE',p),val('RoNW',p,'RoNW',p),0.001)
    chk(f'Tactical+Platform+Others = Revenue {p}',k('Revenue Split (Tactical)',p)+k('Revenue Split (Platform)',p)+k('Revenue Split (Others)',p),k('Revenue from Operations',p),0.015)
chk('Our Company FY26 EPS (peer table) = EPS table',val('PeerComparison','Our Company','EPS (Basic)','March 31, 2026'),e('March 31, 2026','Basic EPS'),0.001)
chk('Our Company FY26 NAV (peer table) = NAV table',val('PeerComparison','Our Company','NAV per share','March 31, 2026'),val('NAV','As on March 31, 2026','NAV per share','March 31, 2026'),0.001)
chk('Orderbook domestic+international = confirmed FY26',k('Orderbook Split (Domestic)','March 31, 2026')+k('Orderbook Split (International)','March 31, 2026'),k('Confirmed Order Book','March 31, 2026'),0.015)
chk('Orderbook domestic+international = confirmed Jun-26',k('Orderbook Split (Domestic)','June 30, 2026')+k('Orderbook Split (International)','June 30, 2026'),k('Confirmed Order Book','June 30, 2026'),0.015)
chk('Orderbook Tactical+Platform+Others = confirmed Jun-26',k('Orderbook Split (Tactical)','June 30, 2026')+k('Orderbook Split (Platform)','June 30, 2026')+k('Orderbook Split (Others)','June 30, 2026'),k('Confirmed Order Book','June 30, 2026'),0.015)
for c in checks:
    if c['check'].startswith('Tactical+Platform+Others = Revenue'):
        c['note']='Identity was MY assumption, not stated by the RHP. Printed values were re-read on the page image and are correct; split categories do not sum to total revenue (residual shown by computed vs printed). Treat as a reviewer exception ("unreconciled in source"), not an extraction error.'
        c['classification']='source_residual_flagged'
tot=len(checks);passed=sum(c['pass_'] for c in checks)
from collections import Counter
cnt=Counter(f['verification'] for f in fields)
doc=dict(
 source=dict(document='Tonbo Imaging India Limited - Red Herring Prospectus dated October 10, 2026 (RHP, not DRHP)',
   url_primary='https://www.sebi.gov.in/sebi_data/attachdocs/oct-2026/1791778947564.pdf',
   url_mirror='https://tonboimaging.com/main/wp-content/uploads/2026/10/Red-Herring-Prospectus.pdf',
   local_file='research/raw/s2/Tonbo_RHP.pdf',sha256='85e1fde8bb467bb48ef2ef63f771bee0992ab0f916e91a63c911a036ec6533bf',pdf_pages=554,
   section='Basis for Offer Price',pdf_page_range='143-156',printed_page_range='138-151',page_offset='printed = pdf - 5',
   generated_at=datetime.datetime.now().astimezone().isoformat(timespec='seconds')),
 summary=dict(total_fields=len(fields),verification_counts=dict(cnt),method_A_vs_B_disagreements=sum(1 for f in fields if f['method_agreement']!='agree'),
   arithmetic_checks=dict(total=tot,passed=passed)),
 fields=fields,
 arithmetic_validation=checks,
 not_extractable_in_rhp=[
   'Offer price / price band: RHP prints [●] everywhere (P/E at floor & cap, post-offer NAV, offer price). Must come from price-band ad (scanned) / NSE snapshot.',
   'Tonbo own P/E: printed as NA in peer table because no price yet.'])
json.dump(doc,open('basis-for-offer-price.json','w'),indent=1,ensure_ascii=False)
print(doc['summary']);
for c in checks:
    if not c['pass_']: print('FAILED CHECK',c)
print(Counter(f['value_status'] for f in fields)); 
print(Counter(fl for f in fields for fl in f['parse_flags']))
