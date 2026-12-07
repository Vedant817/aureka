import markdown, re, html, pathlib

DOCS_DIR = pathlib.Path(__file__).resolve().parents[1]
src = (DOCS_DIR / 'final' / 'AUreka-idea-doc.md').read_text(encoding='utf-8')
# strip YAML front matter
m = re.match(r'^---\n(.*?)\n---\n', src, re.S)
meta = {}
if m:
    for line in m.group(1).splitlines():
        k, v = line.split(':', 1); meta[k.strip()] = v.strip().strip('"')
    src = src[m.end():]
def fix_indent(text):
    out=[]; infence=False
    for line in text.split('\n'):
        if line.startswith('```'): infence=not infence
        if not infence:
            n=len(line)-len(line.lstrip(' '))
            if 0<n<4 and line.strip(): line='    '+line.lstrip(' ')
            elif 4<n<8 and line.strip(): line='        '+line.lstrip(' ')
        out.append(line)
    return '\n'.join(out)
src=fix_indent(src)
# blank line before lists that directly follow a paragraph line
src=re.sub(r'(\n[^\n\-\d\s|>][^\n]*)\n(- |1\. )', r'\1\n\n\2', src)
# pull mermaid blocks out before markdown
blocks = []
def keep(mm):
    blocks.append(mm.group(1)); return f'\n\nMERMAIDBLOCK{len(blocks)-1}\n\n'
src = re.sub(r'```mermaid\n(.*?)```', keep, src, flags=re.S)
body = markdown.markdown(src, extensions=['tables', 'fenced_code', 'sane_lists', 'toc'])
for i, b in enumerate(blocks):
    body = body.replace(f'<p>MERMAIDBLOCK{i}</p>', f'<div class="mermaid">{html.escape(b)}</div>')
css = """
@page { size: A4; margin: 16mm 14mm; }
body { font-family: 'Segoe UI', 'Nirmala UI', Arial, sans-serif; font-size: 9.6pt; line-height: 1.42; color: #111; }
h1 { font-size: 15pt; border-bottom: 2px solid #7a1f2b; padding-bottom: 3px; margin-top: 22px; color: #7a1f2b; page-break-after: avoid; }
h1[id^='appendix-c-'] { break-before: page; }
h2 { font-size: 12pt; margin-top: 16px; page-break-after: avoid; }
h3 { font-size: 10.5pt; page-break-after: avoid; }
table { border-collapse: collapse; width: 100%; margin: 8px 0; font-size: 8.4pt; page-break-inside: auto; }
tr { page-break-inside: avoid; }
th, td { border: 1px solid #bbb; padding: 3px 5px; vertical-align: top; text-align: left; }
th { background: #f1e6e8; }
a { color: #6d276d; text-decoration: underline; overflow-wrap: anywhere; }
td { overflow-wrap: anywhere; }
td:first-child, th:first-child { min-width: 40px; overflow-wrap: normal; }
thead { display: table-header-group; }
code { font-family: 'DejaVu Sans Mono', monospace; font-size: 8.2pt; background: #f4f4f4; padding: 0 2px; word-break: break-all; }
blockquote { border-left: 4px solid #7a1f2b; margin: 8px 0; padding: 4px 10px; background: #faf5f6; }
.titleblock { text-align: left; margin-bottom: 14px; }
.titleblock .t { font-size: 20pt; font-weight: bold; color: #7a1f2b; }
.titleblock .s { font-size: 11.5pt; margin-top: 4px; }
.titleblock .m { font-size: 9pt; color: #555; margin-top: 6px; }
.mermaid svg { max-height: 235mm; } .mermaid { text-align: center; margin: 10px 0; page-break-inside: avoid; }
"""
title = f"""<div class="titleblock"><div class="t">{html.escape(meta.get('title',''))}</div>
<div class="s">{html.escape(meta.get('subtitle',''))}</div>
<div class="m">{html.escape(meta.get('author',''))} · {html.escape(meta.get('date',''))}</div></div>"""
page = f"""<!doctype html><html><head><meta charset="utf-8"><title>{html.escape(meta.get('title',''))}</title>
<style>{css}</style><script src="mermaid.min.js"></script></head><body>{title}{body}
<script>
mermaid.initialize({{startOnLoad:false, theme:'neutral', flowchart:{{useMaxWidth:true, htmlLabels:false}}, securityLevel:'loose'}});
mermaid.run({{querySelector:'.mermaid'}}).then(()=>{{document.body.setAttribute('data-done','1');}})
 .catch(e=>{{document.body.insertAdjacentHTML('afterbegin','<p style="color:red">MERMAID_ERROR '+e+'</p>');}});
</script></body></html>"""
(DOCS_DIR / 'pdf-work' / 'AUreka-idea-doc.html').write_text(page, encoding='utf-8')
print('ok', len(blocks))
