import json,sys
from collections import Counter,defaultdict
d=json.load(open(sys.argv[1]))
print(d['summary']); print('not_found',d['not_found']); print('skipped',d['skipped_tables']); print('errors',[e[:200] for e in d['errors']])
print('meta',{k:v for k,v in d['meta'].items() if k in('basis_pages','statement_pages')})
byt=defaultdict(lambda:[0,0])
for f in d['fields']:
    byt[f['table_type']][0]+=1; byt[f['table_type']][1]+=f['flagged']
print({k:tuple(v) for k,v in byt.items()})
c=Counter()
for f in d['fields']:
    for r in f['reasons']: c[(f['table_type'],r.split('(')[0] if r.startswith('identity') else r)]+=1
for k,v in c.most_common(40): print(v,k)
print([ (t['type'],t['pdf_page'],t['rows'],t['orient'],t.get('periods')) for t in d['tables']])
