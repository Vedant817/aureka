import subprocess,re
t=subprocess.run(['pdftotext','-f','332','-l','332','-layout','../raw/s2/Tonbo_RHP.pdf','-'],capture_output=True,text=True).stdout
def num(s):
    s=s.strip()
    if s=='-': return 0.0
    neg=s.startswith('('); s=s.strip('()').replace(',','')
    return -float(s) if neg else float(s)
rows=[]
for ln in t.split('\n'):
    toks=ln.split()
    if len(toks)>=5 and all(re.match(r'^\(?[\d,]+\.\d+\)?$|^-$',x) for x in toks[-4:]):
        label=re.sub(r'\s+\d+$','',' '.join(toks[:-4])).strip()
        rows.append((label,[num(x) for x in toks[-4:]]))
def block(start,end):
    out=[];on=False
    for l,v in rows:
        if l==end: break
        if on: out.append(v)
        if l==start: on=True
    return out
def blk_incl(start,end):
    return [rows[i][1] for i in range(next(i for i,(l,_) in enumerate(rows) if l==start), next(i for i,(l,_) in enumerate(rows) if l==end))]
res=[]
for name,start,end in [('Total Non-Current Assets','Property, Plant and Equipment','Total Non-Current Assets'),('Total Current Assets','Inventories','Total Current Assets')]:
    items=blk_incl(start,end)
    tot=dict(rows_by_label:=[(l,v) for l,v in rows])[name]
    for i,per in enumerate(['Jun-26','Mar-26','Mar-25','Mar-24(STANDALONE col)']):
        ssum=round(sum(x[i] for x in items),2)
        print(name,per,'sum of',len(items),'line items =',ssum,'printed total =',tot[i],'OK' if abs(ssum-tot[i])<0.015 else 'MISMATCH')
