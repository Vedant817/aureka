import json,sys
from collections import defaultdict
d=json.load(open(sys.argv[1])); page=int(sys.argv[2])
rows=defaultdict(dict); order=[]
for f in d['fields']:
    if f['pdf_page']==page and f['table_type'] in('bs','pl','cf'):
        k=(f['table_type'],f['row_index'])
        if k not in rows: order.append(k); rows[k]['_l']=f['row_label']
        rows[k][f['period']]=(f['raw'],'F' if f['flagged'] else '')
for k in order:
    r=rows[k]; ps=['2026-06-30','2026-03-31','2025-03-31','2024-03-31']
    print('%-62s'%r['_l'][:62],' '.join('%12s'%(((r.get(p) or ('',''))[0]+(r.get(p) or ('',''))[1])) for p in ps))
