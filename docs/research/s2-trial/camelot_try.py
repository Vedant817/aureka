import camelot, json, re, warnings
warnings.filterwarnings('ignore')
M=json.load(open('work/manual_reading.json'))
out={}
for flavor in ('stream','lattice'):
    for pg in ('144','145','146','149'):
        try:
            t=camelot.read_pdf('../raw/s2/Tonbo_RHP.pdf',pages=pg,flavor=flavor)
            print(flavor,pg,'tables',len(t),[tuple(x.shape) for x in t])
            out[f'{flavor}_{pg}']=[x.df.values.tolist() for x in t]
        except Exception as e:
            print(flavor,pg,'ERR',str(e)[:120])
json.dump(out,open('work/camelot_out.json','w'),ensure_ascii=False)
