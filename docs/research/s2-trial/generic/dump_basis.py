import json,sys
d=json.load(open(sys.argv[1]))
tabs=sys.argv[2].split(',')
for f in d['fields']:
    if f['table_type'] in tabs:
        print('%s p%d r%d c%d | %s | %s | per=%s | raw=%s val=%s | %s %s'%(f['table_type'],f['pdf_page'],f['row_index'],f['col_index'],f['row_label'][:45],f['column_label'][:30],f['period'],f['raw'],f['value'],'FLAG' if f['flagged'] else 'ok',','.join(r[:30] for r in f['reasons'])))
