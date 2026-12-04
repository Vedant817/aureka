import json
M=json.load(open('work/manual_reading.json'));o=json.load(open('work/camelot_out.json'))
KP=['Revenue from Operations','Revenue Growth','Gross Profit','Gross Profit Margin','EBITDA','EBITDA Margin','PAT','PAT Margin','ROCE','ROE','Net Tangible Fixed Asset Turnover','Working Capital Days','Export Share % in Revenue','Revenue Split (Tactical)','Revenue Split (Platform)','Revenue Split (Others)','Confirmed Order Book','Orderbook Split (Domestic)','Orderbook Split (International)','Orderbook Split (Tactical)','Orderbook Split (Platform)','Orderbook Split (Others)']
PER=['June 30, 2026','March 31, 2026','March 31, 2025','March 31, 2024']
ok=tot=0;bad=[]
n=lambda s:s.replace(' ','').replace('Refer note 1#','Refer note').replace('Refernote1#','Refernote')
for tb in o['stream_149']:
    for r in tb:
        if r[0].strip().isdigit() and 1<=int(r[0])<=22 and len(r)>=7:
            k=int(r[0])
            for per,v in zip(PER,r[3:7]):
                exp=M[f'KPI_own|{KP[k-1]}|value|{per}']; tot+=1
                if n(v)==n(exp): ok+=1
                else: bad.append((k,per,v,exp))
print('camelot stream p149: ',ok,'/',tot,bad)
PEERS=['Our Company','Paras Defence and Space Technologies Limited','Data Patterns (India) Limited','Astra Microwave Products Limited','Zen Technologies Limited','Bharat Electronics Limited']
PC=['Revenue from Operations','Face Value','Closing price Oct 7 2026','P/E','EPS (Basic)','EPS (Diluted)','RoNW','NAV per share']
rows=[r for r in o['stream_146'][0] if r[1] in('Consolidated','Standalone')]
ok=tot=0;bad=[]
for name,r in zip(PEERS,rows):
    for c,v in zip(PC,r[2:10]):
        exp=M[f'PeerComparison|{name}|{c}|March 31, 2026'];tot+=1
        if n(v)==n(exp): ok+=1
        else: bad.append((name,c,v,exp))
print('camelot stream p146:',ok,'/',tot,bad)
