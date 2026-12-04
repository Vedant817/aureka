import json,sys,re,datetime
from collections import defaultdict,Counter
d=json.load(open(sys.argv[1]))
truth=json.load(open('../basis-for-offer-price.json'))['fields']
def iso(p):
    if not p: return None
    try: return datetime.datetime.strptime(p.replace('.',''),'%B %d, %Y').strftime('%Y-%m-%d')
    except Exception: return p
T=defaultdict(list)
for t in truth:
    if t['value'] is None: continue
    T[(t['pdf_page'],round(float(t['value']),4))].append(t)
gen=[f for f in d['fields'] if f['table_type'] in('eps','pe_band','peer_pe_summary','ronw','nav','peer_comparison','kpi','transactions') and f.get('value') is not None]
unf=[f for f in gen if not f['flagged']]
def toks(s): return set(re.findall(r'[a-z]{3,}',(s or '').lower()))
bad=[];ok=0;used=set()
for f in unf:
    c=T.get((f['pdf_page'],round(float(f['value']),4)),[])
    hit=None
    for t in c:
        if t['id'] in used: continue
        if iso(t['period'])==f['period'] or t['period'] in (None,'') :
            hit=t;break
    if hit is None: bad.append(('nomatch',f)); continue
    used.add(hit['id'])
    # label check
    ov=len(toks(hit['row'])&toks(f['row_label']))+len(toks(hit['column'])&toks(f['column_label']))
    ov+= len(toks(hit['row'])&toks(f['column_label']))+len(toks(hit['column'])&toks(f['row_label']))
    if ov==0 and (toks(hit['row']) or toks(hit['column'])): bad.append(('label?',f,hit))
    else: ok+=1
print('generic basis numeric fields',len(gen),'unflagged',len(unf),'ok',ok,'bad',len(bad))
for b in bad[:60]:
    f=b[1]; print(b[0],f['pdf_page'],f['table_type'],'|',f['row_label'],'|',f['column_label'],'|',f['period'],'|',f['raw'], '||', (b[2]['row'],b[2]['column'],b[2]['period']) if len(b)>2 else '')
miss=[t for t in truth if t['value'] is not None and t['id'] not in used]
print('truth numeric',sum(1 for t in truth if t['value'] is not None),'not matched by an unflagged generic field',len(miss))
fl=Counter()
fl_ids=set()
for f in gen:
    if f['flagged']:
        pass
print(Counter((m['section_table']) for m in miss))
print('--- missing detail')
for m in miss: print(m['pdf_page'],m['section_table'],m['row'],'|',m['column'],'|',m['period'],'|',m['raw_text'])
print('--- generic flagged basis fields')
for f in d['fields']:
    if f['flagged'] and f['table_type'] in('eps','pe_band','peer_pe_summary','ronw','nav','peer_comparison','kpi'): print(f['pdf_page'],f['table_type'],f['row_label'][:40],'|',f['column_label'][:40],'|',f['period'],'|',f['raw'],'|',f['reasons'])
# NA fields
tn=Counter((t['pdf_page'],iso(t['period']),t['raw_text']) for t in truth if t['value'] is None)
gn=Counter((f['pdf_page'],f['period'],f['raw']) for f in d['fields'] if f.get('value') is None and not f['flagged'] and f['table_type'] in('kpi','peer_comparison','nav','eps','ronw','pe_band','peer_pe_summary'))
print('NA truth',sum(tn.values()),'NA generic unflagged',sum(gn.values()),'generic-not-in-truth',sum((gn-tn).values()),list((gn-tn).items())[:10])
