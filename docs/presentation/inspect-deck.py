from pathlib import Path
from PIL import Image, ImageDraw
import json
import re
import zipfile
import argparse
from xml.etree import ElementTree as ET

HERE = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument('--stem', default='AUreka-v2-revised')
args = parser.parse_args()
spec = json.loads((HERE / 'deck.json').read_text(encoding='utf-8'))
metrics = json.loads((HERE/'build/text-metrics.json').read_text(encoding='utf-8-sig'))
overflows = [m for m in metrics if m['boundHeight'] > m['boxHeight'] + 1.2 or m['boundWidth'] > m['boxWidth'] + 1.2]
titles = [m for m in metrics if m['name'].startswith('Title_') and m['slide'] != 1]
title_wraps = [m for m in titles if m['boundHeight'] > m['fontSize'] * 1.5]

cols, cell_w, cell_h = 4, 400, 250
sheet = Image.new('RGB', (cols*cell_w, ((len(spec['slides'])+cols-1)//cols)*cell_h), '#e9e4ec')
draw = ImageDraw.Draw(sheet)
for n in range(1, len(spec['slides'])+1):
    with Image.open(HERE/f'renders/Slide{n}.PNG') as im:
        im.thumbnail((384,216))
        x,y=((n-1)%cols)*cell_w+8,((n-1)//cols)*cell_h+25
        sheet.paste(im,(x,y))
        draw.text((x,y-19),f'{n:02d} '+('Pitch' if n<=spec['linearSlides'] else 'Optional case/reference'),fill='#39123e')
sheet.save(HERE/'build/overview.png')

ns={'p':'http://schemas.openxmlformats.org/presentationml/2006/main','a':'http://schemas.openxmlformats.org/drawingml/2006/main','r':'http://schemas.openxmlformats.org/officeDocument/2006/relationships'}
with zipfile.ZipFile(HERE/'build'/f'{args.stem}.pptx') as z:
    slide_parts=sorted((p for p in z.namelist() if re.fullmatch(r'ppt/slides/slide\d+\.xml',p)),key=lambda p:int(re.search(r'(\d+)\.xml',p).group(1)))
    all_text=[]
    hidden=[]
    hyperlinks=0
    native_text_shapes=0
    images=0
    videos=0
    notes_ok=[]
    link_graph=[]
    for i,p in enumerate(slide_parts,1):
        tree=ET.fromstring(z.read(p))
        all_text.extend(t.text or '' for t in tree.findall('.//a:t',ns))
        if tree.get('show')=='0': hidden.append(i)
        hyperlinks+=len(tree.findall('.//a:hlinkClick',ns))
        native_text_shapes+=len(tree.findall('.//p:sp/p:txBody',ns))
        pics=tree.findall('.//p:pic',ns)
        slide_videos=len([p for p in pics if p.find('.//a:videoFile',ns) is not None])
        videos+=slide_videos
        images+=len(pics)-slide_videos
        note=ET.fromstring(z.read(f'ppt/notesSlides/notesSlide{i}.xml'))
        notes_text='\n'.join(t.text or '' for t in note.findall('.//a:t',ns))
        notes_ok.append('Notes' in notes_text and 'Sources' in notes_text)
        rel_tree=ET.fromstring(z.read(f'ppt/slides/_rels/slide{i}.xml.rels'))
        internal={int(re.search(r'slide(\d+)\.xml',r.get('Target')).group(1)) for r in rel_tree if r.get('Type','').endswith('/slide')}
        external={r.get('Target') for r in rel_tree if r.get('Type','').endswith('/hyperlink')}
        expected_internal={e['target'] for e in spec['slides'][i-1]['items'] if e.get('target')}
        expected_external={e['url'] for e in spec['slides'][i-1]['items'] if e.get('url')}
        assert internal==expected_internal,(i,internal,expected_internal)
        assert external==expected_external,(i,external,expected_external)
        link_graph.append({'slide':i,'targets':sorted(internal),'external_link_count':len(external)})
    text='\n'.join(all_text)
    assert not re.search('[\u2013\u2014;]',text),'Disallowed punctuation'
    assert len(slide_parts)==len(spec['slides'])
    assert hidden==list(range(spec['linearSlides']+1,len(spec['slides'])+1)),hidden
    assert all(notes_ok)
    assert images == sum(e['type']=='image' for slide in spec['slides'] for e in slide['items']) >= 9,images
    media=[n for n in z.namelist() if n.startswith('ppt/media/') and n.lower().endswith(('.mp4','.avi','.wmv'))]
    assert len(media)==videos,(media,videos)
    for e in [f'G{i:02d}' for i in range(1,19)]: assert e in text,e

report={'slide_count':len(slide_parts),'linear_pitch_slides':spec['linearSlides'],'optional_slides':hidden,'native_text_shapes':native_text_shapes,'native_hyperlink_actions':hyperlinks,'native_hyperlink_destinations_verified':True,'link_graph':link_graph,'illustration_images':images,'embedded_videos':videos,'all_native_notes_present':all(notes_ok),'text_overflows':overflows,'wrapped_body_titles':title_wraps}
(HERE/'build/inspection.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps({k:v for k,v in report.items() if k!='link_graph'},indent=2))
