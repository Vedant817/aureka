import JSZip from 'jszip';
import { SaxesParser } from 'saxes';

const WORD_NAMESPACES = new Set([
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  'http://purl.oclc.org/ooxml/wordprocessingml/main',
]);

interface TableText {
  rows: string[];
  cells: string[];
  paragraphs: string[];
}

export async function extractDocxText(bytes: Uint8Array): Promise<string> {
  try {
    const archive = await JSZip.loadAsync(bytes);
    const document = archive.file('word/document.xml');
    if (!document) throw new Error('Missing Word document body');
    const xml = await document.async('string');
    const parser = new SaxesParser({ xmlns: true });
    const blocks: string[] = [];
    const tables: TableText[] = [];
    let paragraph: string[] = [];
    let inBody = false;
    let inText = false;

    const append = (value: string) => {
      if (value.trim()) (tables.at(-1)?.paragraphs ?? blocks).push(value.trim());
    };
    parser.on('opentag', (tag) => {
      if (!WORD_NAMESPACES.has(tag.uri)) return;
      if (tag.local === 'body') inBody = true;
      if (!inBody) return;
      const table = tables.at(-1);
      switch (tag.local) {
        case 'p': paragraph = []; break;
        case 't': inText = true; break;
        case 'tab': paragraph.push(' '); break;
        case 'br':
        case 'cr': paragraph.push('\n'); break;
        case 'tbl': tables.push({ rows: [], cells: [], paragraphs: [] }); break;
        case 'tr': if (table) table.cells = []; break;
        case 'tc': if (table) table.paragraphs = []; break;
      }
    });
    parser.on('text', (value) => {
      if (inBody && inText) paragraph.push(value);
    });
    parser.on('closetag', (tag) => {
      if (!inBody || !WORD_NAMESPACES.has(tag.uri)) return;
      const table = tables.at(-1);
      switch (tag.local) {
        case 'body': inBody = false; break;
        case 't': inText = false; break;
        case 'p': append(paragraph.join('')); break;
        case 'tc': if (table) table.cells.push(table.paragraphs.join(' ')); break;
        case 'tr': if (table?.cells.some(Boolean)) table.rows.push(table.cells.join(' | ')); break;
        case 'tbl': append(tables.pop()?.rows.join('\n') ?? ''); break;
      }
    });
    parser.write(xml).close();
    return blocks.join('\n\n');
  } catch {
    throw new Error('Could not extract text from the DOCX document body');
  }
}
