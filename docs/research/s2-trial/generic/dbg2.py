import sys,importlib.util
spec=importlib.util.spec_from_file_location('eg','extract_generic.py'); eg=importlib.util.module_from_spec(spec); spec.loader.exec_module(eg)
doc=eg.Doc('../../raw/s2/Tonbo_RHP.pdf')
b=eg.gather_blocks(doc,[int(sys.argv[1])])[0]
for f in eg.header_fragments(b): print(f)
