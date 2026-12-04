import importlib.util,copy,re,sys
spec=importlib.util.spec_from_file_location('eg','extract_generic.py'); eg=importlib.util.module_from_spec(spec); spec.loader.exec_module(eg)
doc=eg.Doc('../../raw/s2/Tonbo_RHP.pdf')
basis=eg.find_basis_section(doc); runs=eg.find_statement_pages(doc,basis[0])
def run_with(mut, desc, second=False):
    d=copy.copy(doc); d.pages=[list(p) for p in doc.pages]
    mut(d)
    o=dict(meta={},fields=[],tables=[],not_found=[],skipped_tables=[],errors=[])
    A=eg.extract_all(d,basis,runs,o)
    return A,o
def base():
    return run_with(lambda d:None,'base')[0]
b=base(); bset={(f.table_type,f.pdf_page,f.row_label,f.period,f.raw):f for f in b}
def test(desc,mut):
    A,o=run_with(mut,desc)
    chg=[f for f in A if not f.reasons and (f.table_type,f.pdf_page,f.row_label,f.period,f.raw) not in bset]
    newflag=[f for f in A if f.reasons and not bset.get((f.table_type,f.pdf_page,f.row_label,f.period,f.raw)) or (bset.get((f.table_type,f.pdf_page,f.row_label,f.period,f.raw)) and f.reasons and not bset[(f.table_type,f.pdf_page,f.row_label,f.period,f.raw)].reasons)]
    print(desc,'| new unflagged-with-different-value:',[(f.table_type,f.row_label[:25],f.period,f.raw) for f in chg][:3],'| newly flagged:',len(newflag),'| errors',len(o['errors']))
def sub(page,old,new,count=1):
    def m(d):
        L=d.pages[page-1]
        for i,l in enumerate(L):
            if old in l:
                L[i]=l.replace(old,new,count); return
        raise Exception('not found '+old)
    return m
test('BS value 243.68->243.69',sub(332,'243.68','243.69'))
test('BS total 7,828.65 -> 7,828.55',sub(332,'7,828.65','7,828.55'))
test('PL value 360.08 -> 360.80',sub(334,'360.08','360.80'))
test('CF value (97.22)->(97.12)',sub(336,'(97.22)','(97.12)'))
test('EPS 9.19->9.91 (Basis)',sub(144,'9.19','9.91'))
test('KPI own value 1,851.26->1,851.62 (no identity)',sub(149,'1,851.26','1,851.62'))
test('RoNW 9.75 -> 9.57',sub(145,'9.75','9.57'))
test('peer P/E 117.74 -> 117.47',sub(146,'117.74','117.47'))
test('peer P/E summary 81.62 -> 81.26',sub(144,'81.62','81.26') if any('81.62' in l for l in doc.pages[143]) else sub(145,'81.62','81.26'))
