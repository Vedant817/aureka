import importlib.util,sys,json
from collections import Counter
spec=importlib.util.spec_from_file_location('eg','extract_generic.py'); eg=importlib.util.module_from_spec(spec); spec.loader.exec_module(eg)
doc=eg.Doc('../../raw/s2/Tonbo_RHP.pdf')
basis=eg.find_basis_section(doc); runs=eg.find_statement_pages(doc,basis[0])
def go(d):
    o=dict(meta={},fields=[],tables=[],not_found=[],skipped_tables=[],errors=[]); return eg.extract_all(d,basis,runs,o),o
A,oa=go(doc); B,ob=go(eg.PlumberDoc(doc))
print(len(A),len(B),ob['errors'][:3],ob['not_found'])
kb=Counter(eg.field_key(f) for f in B)
dis=[f for f in A if kb.get(eg.field_key(f),0)<=0]
print(len(dis)); 
# loose compare
from collections import defaultdict
bl=defaultdict(list)
for f in B: bl[(f.table_type,f.pdf_page,f.period,f.raw)].append(f)
c=Counter()
for f in dis:
    cand=bl.get((f.table_type,f.pdf_page,f.period,f.raw))
    c[(f.table_type,'val-exists-in-B' if cand else 'val-absent-in-B')]+=1
print(c)
n=0
for f in dis:
    cand=bl.get((f.table_type,f.pdf_page,f.period,f.raw))
    if cand and n<25:
        g=cand[0]; n+=1
        print(f.table_type,f.pdf_page,f.raw,'|A:',f.row_label[:30],'/',f.column_label[:20],'|B:',g.row_label[:30],'/',g.column_label[:20])
n=0
for f in dis:
    if not bl.get((f.table_type,f.pdf_page,f.period,f.raw)) and n<15:
        n+=1; print('ABSENT',f.table_type,f.pdf_page,f.raw,f.row_label[:30],f.period)
