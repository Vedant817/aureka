import pdfplumber, json, re
pdf=pdfplumber.open('../raw/s2/Tonbo_RHP.pdf')
low=[];img=[];tbl=0;rows=[]
for i,pg in enumerate(pdf.pages,1):
    w=pg.extract_words()
    if len(w)<40: low.append((i,len(w),len(pg.images)))
    if pg.images: img.append(i)
    if len(pg.rects)>40: tbl+=1
    rows.append((i,len(w),len(pg.images),len(pg.rects)))
print('pages',len(pdf.pages),'low-text pages (<40 words)',len(low),low[:40])
print('pages with embedded images',len(img),img[:40])
print('pages with >40 rects (table-like)',tbl)
json.dump(rows,open('work/survey.json','w'))
