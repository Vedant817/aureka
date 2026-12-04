import sys,importlib.util
spec=importlib.util.spec_from_file_location('eg','extract_generic.py'); eg=importlib.util.module_from_spec(spec); spec.loader.exec_module(eg)
doc=eg.Doc('../../raw/s2/Tonbo_RHP.pdf')
page=int(sys.argv[1])
bl=eg.gather_blocks(doc,[page])
for b in bl:
    bt=eg.build_block_table(doc,b)
    print('BLOCK first',b['first'],'last',b['last'],'type',bt['ttype'],'rows',len(bt['rows']),'hdr idx',b['hdr'])
    for j in b['hdr']: print('   H|',b['lines'][j][:150])
    for k,c in enumerate(bt['cols']): print('  col',k,round(c['s']),round(c['e']),repr(c['hdr_text']),c['dates'])
    for r in bt['rows'][:int(sys.argv[2]) if len(sys.argv)>2 else 6]: print('  ROW',r.label_parts,[(k,[t[2] for t in v]) for k,v in r.cells.items()],r.merge_notes,getattr(r,'heading_before',None))
