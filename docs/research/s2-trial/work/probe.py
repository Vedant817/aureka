import pdfplumber,sys
pdf=pdfplumber.open('../raw/s2/Tonbo_RHP.pdf')
for p in [144,145,146,149,151]:
    pg=pdf.pages[p-1]
    print('PAGE',p,'lines',len(pg.lines),'rects',len(pg.rects),'words',len(pg.extract_words()),'size',pg.width,pg.height, 'images',len(pg.images))
    ts=pg.extract_tables()
    print(' default tables',len(ts),[ (len(t),len(t[0])) for t in ts])
    ts=pg.extract_tables({"vertical_strategy":"text","horizontal_strategy":"text"})
    print(' text tables',len(ts),[ (len(t),len(t[0])) for t in ts])
