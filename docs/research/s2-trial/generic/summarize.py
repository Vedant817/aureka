import json,sys
from collections import Counter,defaultdict
d=json.load(open(sys.argv[1]))
F=d['fields']; n=len(F)
unf=[f for f in F if not f['flagged']]
def ident(f): return [c for c in f['checks'] if c!='second_method_agrees']
iv=[f for f in unf if ident(f)]
print('total',n,'flagged',n-len(unf),'(%.1f%%)'%(100*(n-len(unf))/max(n,1)),'unflagged',len(unf),'identity/cross-checked',len(iv),'parse+second-method only',len(unf)-len(iv))
by=defaultdict(lambda:[0,0,0])
for f in F:
    by[f['table_type']][0]+=1; by[f['table_type']][1]+=f['flagged']; by[f['table_type']][2]+= (not f['flagged'] and not ident(f))
for k,v in sorted(by.items()): print('  %-16s fields %4d flagged %4d unflagged-parse-only %4d'%(k,*v))
c=Counter()
for f in F:
    for r in f['reasons']:
        c[r if not r.startswith('identity_failed') else 'identity_failed']+=1
print('reasons',c.most_common(12))
print('not_found',[(x['table'],x['reason'][:60]) for x in d['not_found']]); print('skipped',d['skipped_tables']); print('errors',[e[:150] for e in d['errors']])
print('meta',{k:v for k,v in d['meta'].items() if k not in('run_at',)})
