import json,sys
from collections import defaultdict
d=json.load(open(sys.argv[1])); page=int(sys.argv[2])
pers=sorted({f['period'] for f in d['fields'] if f['pdf_page']==page and f['table_type'] in('bs','pl','cf') and f['period']},reverse=True)
rows=defaultdict(dict); order=[]
for f in d['fields']:
    if f['pdf_page']==page and f['table_type'] in('bs','pl','cf'):
        k=(f['table_type'],f['row_index'])
        if k not in order: order.append(k); rows[k]['_l']=f['row_label']
        rows[k][f['period']]=(f['raw'],'F' if f['flagged'] else '')
print('periods',pers)
for k in order:
    r=rows[k]
    print('%3d %-58s'%(k[1],r['_l'][:58]),' '.join('%11s'%((r.get(p) or ('',''))[0]+(r.get(p) or ('',''))[1]) for p in pers))
