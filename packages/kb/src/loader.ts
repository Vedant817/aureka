import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { extractText, getDocumentProxy } from 'unpdf';
import { extractDocxText } from './docx.ts';
import { sanitizeKbText } from './sanitizer.ts';
import type { KbCategory, KbChunk, KbProvenance } from './types.ts';

const KB_EXTENSIONS = /\.(?:docx|pdf|md|txt|json)$/i;

function categoryHint(value: string): KbCategory | undefined {
  const text = value.replace(/_/g, ' ').toLowerCase();
  if (/rates?[\s-]*at[\s-]*a[\s-]*glance|rate\s+sheet/.test(text)) return 'rates_at_a_glance';
  if (/\bcasa\b|\btd\b|savings\s+account/.test(text)) return 'casa_td';
  if (/mutual\s*fund|health\s*insurance|life\s*insurance|\bmf\b|3[\s-]*in[\s-]*1|wealth/.test(text)) return 'mf_hi_li';
  if (/\bassets?\b|\bloans?\b|\bemi\b|mortgage|vehicle|msme/.test(text)) return 'assets';
  return undefined;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function namedDate(text: string): string | undefined {
  const match = text.match(/(?<!\d)(\d{1,2})(?:st|nd|rd|th)?[\s_-]*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[\s_'’.-]*(20\d{2})\b/i);
  if (!match) return undefined;
  const month = MONTHS.findIndex((name) => name.toLowerCase() === match[2].toLowerCase());
  const day = Number(match[1]);
  const year = Number(match[3]);
  const date = new Date(Date.UTC(year, month, day));
  return date.getUTCMonth() === month ? `${day} ${MONTHS[month]} ${year}` : undefined;
}

function inferAsOf(filename: string, content: string, fallback?: string): string {
  const opening = content.slice(0, 500);
  const effective = opening.match(/\b(?:effective\s*(?:date|from)?|w\.?\s*e\.?\s*f\.?)\s*[:.-]?\s*([^\n]{0,40})/i)?.[1];
  const dateIn = (text: string) => namedDate(text) ?? text.match(/(?<!\d)20\d{2}-\d{2}-\d{2}(?!\d)/)?.[0];
  return dateIn(effective ?? '') ?? dateIn(filename) ?? dateIn(opening) ?? fallback ?? 'undated';
}

function detectSectionHeading(paragraph: string): string | null {
  if (paragraph.includes('\n') || paragraph.includes('|')) return null;
  const trimmed = paragraph.trim();
  if (trimmed.length < 4 || trimmed.length > 78) return null;
  if (/[.,;:!?]$/.test(trimmed)) return null;
  if (/^(?:INR|Rs\.?|Upto|Up to|Note|T&C|\*|Less than|More than|\d+\s*(?:Months?|Days?|Years?)\b)/i.test(trimmed)) return null;
  if (
    /^AU\s+[A-Z]/.test(trimmed) ||
    /\b(?:Savings Account|Salary Account|Current Account|Fixed Deposits?|Term Deposits?|Recurring Deposits?|Personal Loan|Home Loan|Vehicle Loan|Gold Loan|Education(?:al)? Loans?|Business Loans?|Credit Cards?|Debit Cards?|Mutual Funds?|Health Insurance|Life Insurance|3[- ]in[- ]1|NRO\s*\(|NRE\s*\(|FCNR\s*\(|Domestic\b.*Fixed Deposits?)\b/i.test(
      trimmed,
    )
  ) {
    return trimmed;
  }
  return null;
}

function detectSubHeading(paragraph: string): string | null {
  if (paragraph.includes('\n') || paragraph.includes('|')) return null;
  const trimmed = paragraph.trim();
  if (trimmed.length < 4 || trimmed.length > 64 || /[.,;!?]$/.test(trimmed)) return null;
  if (
    /^(?:Key Benefits|Eligibility|Charges|Fees\s*&\s*Charges|Additional Benefits|Documents Required|Notable Conditions|Balance Requirement|Foreclosure\s*\/\s*Prepayment Charges|Processing Fee|How to Apply|Overview|Interest Rates?|Rate of Interest|Minimum Balance|Ideal Customer Profile)$/i.test(
      trimmed,
    )
  ) {
    return trimmed;
  }
  return null;
}

function chunkText(text: string, maxChars = 1050): string[] {
  const paras = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let buf = '';
  let activeTopic: string | null = null;
  let activeSubhead: string | null = null;

  const prefixForNewChunk = (nextPara: string): string => {
    if (!activeTopic) return '';
    if (nextPara.toLowerCase().includes(activeTopic.toLowerCase())) return '';
    return activeSubhead ? `[${activeTopic} - ${activeSubhead}]` : `[${activeTopic}]`;
  };

  for (const p of paras) {
    const topic = detectSectionHeading(p);
    const sub = topic ? null : detectSubHeading(p);
    const isTable = p.includes(' | ') && p.includes('\n');
    const limit = isTable ? Math.max(maxChars, 1600) : maxChars;

    if (!buf) {
      const prefix = topic ? '' : prefixForNewChunk(p);
      buf = prefix ? `${prefix}\n\n${p}` : p;
    } else if (topic && (buf.length > 80 || (activeTopic && topic !== activeTopic))) {
      chunks.push(buf.trim());
      buf = p;
    } else if (buf.length + p.length + 2 <= limit) {
      buf = `${buf}\n\n${p}`;
    } else {
      chunks.push(buf.trim());
      const prefix = prefixForNewChunk(p);
      buf = prefix ? `${prefix}\n\n${p}` : p;
    }

    if (topic) {
      activeTopic = topic;
      activeSubhead = null;
    } else if (sub) {
      activeSubhead = sub;
    }
  }
  if (buf.trim()) chunks.push(buf.trim());
  return chunks;
}

function extractKeywords(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097F%\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  return [...new Set(words)].slice(0, 60);
}

export interface PdfCellSpan {
  x: number;
  endX: number;
  text: string;
}

function cleanPdfSpans(cells: PdfCellSpan[]): PdfCellSpan[] {
  if (cells.length >= 3 && /^(?:\d{1,2}|[a-z]|[A-B])\.$|^\d{1,2}$/.test(cells[0].text)) {
    return cells.slice(1);
  }
  return cells;
}

function collectParentColumnBands(headerRows: PdfCellSpan[][]): PdfCellSpan[] {
  const bands: PdfCellSpan[] = [];
  for (const row of headerRows) {
    for (const cell of row) {
      if (!/\b(?:callable|non-?\s*callable|inr|crore|cr|amount)\b/i.test(cell.text)) continue;
      if (/^term\s+deposits\b|^non-?resident\b|^interest\s+rates?$/i.test(cell.text)) continue;
      // Merge only on genuine X-overlap: two distinct parent bands whose
      // spans merely come within a tolerance gap must never fuse into one
      // ambiguous "Callable Non-Callable" band (B09).
      const existing = bands.find((b) => Math.min(b.endX, cell.endX) > Math.max(b.x, cell.x));
      if (existing) {
        existing.text = `${existing.text} ${cell.text}`.replace(/\s+/g, ' ').replace(/-\s+/g, '-').trim();
        existing.x = Math.min(existing.x, cell.x);
        existing.endX = Math.max(existing.endX, cell.endX);
      } else {
        bands.push({ ...cell });
      }
    }
  }
  return bands;
}

function attachParentBandLabel(col: PdfCellSpan, bands: PdfCellSpan[]): string {
  const mid = (col.x + col.endX) / 2;
  // A column centre must sit (within a small span-estimation tolerance)
  // *inside* its parent band. The old ±36px window labelled gutter columns
  // sitting between bands with a neighbouring band's rate category (B09).
  const matched = bands.filter((b) => mid >= b.x - 8 && mid <= b.endX + 8);
  if (matched.length === 1) return `${col.text} (${matched[0].text})`;
  return col.text;
}

export function normalizePdfPageRows(rawRows: PdfCellSpan[][]): string[] {
  const cleaned = rawRows
    .map((row) => cleanPdfSpans(row.map((c) => ({ ...c, text: c.text.replace(/\s+/g, ' ').trim() })).filter((c) => c.text.length > 0)))
    .filter((r) => r.length > 0);
  const out: string[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const row = cleaned[i];
    const next = cleaned[i + 1];
    // Merge standalone "Tenure" cell above a rate-column subheader row using the actual PDF band text above each X span
    if (
      row.length === 1 &&
      /^tenures?$/i.test(row[0].text) &&
      next &&
      next.length >= 2 &&
      next.some((c) => /\b(?:regular|general|senior)\b/i.test(c.text)) &&
      !next.some((c) => /%/.test(c.text))
    ) {
      // Proximity (B09): only the contiguous header block immediately above
      // the Tenure row may supply parent bands. Walking stops at a data row
      // (percentage cells / tenure ranges) or a standalone section line, so
      // a previous table's bands can never label a later table's columns.
      const recentHeaderRows: PdfCellSpan[][] = [];
      for (let j = i - 1; j >= 0 && recentHeaderRows.length < 3; j--) {
        const above = cleaned[j]!;
        const flat = above.map((c) => c.text).join(' ');
        if (/\d+(?:\.\d+)?\s*%/.test(flat)) break;
        if (/^\d+\s*(?:months?|days?|years?)\b/i.test(flat) && /\bto\b/i.test(flat)) break;
        if (above.length === 1 && !/\b(?:callable|non-?\s*callable|inr|crore|amount|tenures?)\b/i.test(flat)) break;
        recentHeaderRows.unshift(above);
      }
      const bands = collectParentColumnBands(recentHeaderRows);
      const mergedHeader = next.map((col) => {
        if (bands.length === 0 || !/^(?:regular|general|senior citizens?)$/i.test(col.text)) {
          return col.text;
        }
        return attachParentBandLabel(col, bands);
      });
      out.push(['Tenure', ...mergedHeader].join(' | '));
      i++;
      continue;
    }
    out.push(row.map((c) => c.text).join(' | '));
  }
  // Insert blank lines only on genuine major section transitions or after a table block ends
  const formatted: string[] = [];
  for (let i = 0; i < out.length; i++) {
    const line = out[i];
    const prev = out[i - 1];
    if (prev !== undefined) {
      const curIsTable = line.includes(' | ');
      const prevIsTable = prev.includes(' | ');
      const isSectionHead = !curIsTable && /^(?:Deposit Accounts|Term Deposits|Non-Resident Accounts|NRO\s*\(|NRE\s*\(|FCNR|Loans|Housing Loan|Personal Loan|Vehicle Loan|Credit Cards|Debit Cards|Fee Based|Savings Bank)/i.test(line);
      const isContinuationLine = /^(?:Callable\)|Interest Rates?|Tenure|Subject to|Min\.?)/i.test(line);
      if (isSectionHead || (!curIsTable && prevIsTable && !isContinuationLine)) {
        formatted.push('');
      }
    }
    formatted.push(line);
  }
  return formatted;
}

async function extractSpatialPdfText(bytes: Uint8Array): Promise<string> {
  try {
    const pdf = await getDocumentProxy(bytes);
    const pages: string[] = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      type PdfItem = { str: string; x: number; y: number; w: number };
      const items: PdfItem[] = [];
      for (const raw of tc.items as Array<{ str?: string; transform?: number[]; width?: number }>) {
        const str = (raw.str ?? '').trim();
        if (!str || !Array.isArray(raw.transform) || raw.transform.length < 6) continue;
        items.push({ str, x: raw.transform[4], y: raw.transform[5], w: Number(raw.width ?? 0) });
      }
      items.sort((a, b) => (Math.abs(b.y - a.y) > 3.5 ? b.y - a.y : a.x - b.x));
      const rows: { y: number; items: PdfItem[] }[] = [];
      for (const it of items) {
        const last = rows[rows.length - 1];
        if (last && Math.abs(last.y - it.y) <= 3.5) {
          last.items.push(it);
        } else {
          rows.push({ y: it.y, items: [it] });
        }
      }
      const rawRows: PdfCellSpan[][] = [];
      for (const r of rows) {
        r.items.sort((a, b) => a.x - b.x);
        const cells: PdfCellSpan[] = [];
        for (const c of r.items) {
          const prev = cells[cells.length - 1];
          if (prev && c.x - prev.endX <= 10) {
            prev.text += ' ' + c.str;
            prev.endX = Math.max(prev.endX, c.x + c.w);
          } else {
            cells.push({ x: c.x, endX: c.x + c.w, text: c.str });
          }
        }
        rawRows.push(cells);
      }
      pages.push(normalizePdfPageRows(rawRows).join('\n'));
    }
    return pages.filter(Boolean).join('\n\n');
  } catch {
    const { text } = await extractText(bytes, { mergePages: false });
    return text.join('\n\n');
  }
}

async function readDocText(filePath: string): Promise<string> {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.docx') return extractDocxText(fs.readFileSync(filePath));
  if (ext === '.pdf') {
    const bytes = new Uint8Array(fs.readFileSync(filePath));
    return extractSpatialPdfText(bytes);
  }
  if (ext === '.json') {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
    if (Array.isArray(raw)) {
      return raw.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('\n\n');
    }
    return JSON.stringify(raw, null, 2);
  }
  return fs.readFileSync(filePath, 'utf8');
}

export async function loadKbFromPath(
  inputPath: string,
  options: { isOfficial?: boolean; defaultAsOf?: string } = {},
): Promise<{ chunks: KbChunk[]; provenance: KbProvenance }> {
  const abs = path.resolve(inputPath);
  if (!fs.existsSync(abs)) {
    throw new Error(`KB path not found: ${abs}`);
  }
  const stat = fs.statSync(abs);
  const files: string[] = [];
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      if (entry.isFile() && KB_EXTENSIONS.test(entry.name) && !entry.name.startsWith('~$')) {
        files.push(path.join(abs, entry.name));
      }
    }
  } else if (stat.isFile() && KB_EXTENSIONS.test(abs)) {
    files.push(abs);
  }

  if (files.length === 0) {
    throw new Error(`No supported KB files (.docx, .pdf, .md, .txt, .json) found in ${abs}`);
  }

  const isOfficial = options.isOfficial ?? true;
  const chunks: KbChunk[] = [];
  for (const file of files.sort()) {
    const rawText = await readDocText(file);
    const fileName = path.basename(file);
    const base = path.basename(file, path.extname(file));
    const fileTag = createHash('sha256').update(fileName).digest('hex').slice(0, 6);
    const category = categoryHint(base) ?? categoryHint(rawText.slice(0, 400)) ?? 'casa_td';
    const asOf = inferAsOf(base, rawText, options.defaultAsOf);
    const pieces = chunkText(rawText);

    pieces.forEach((piece, idx) => {
      const sanitized = sanitizeKbText(piece);
      if (!sanitized.cleanText) return;
      const slug = base.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24);
      const id = `${slug || 'doc'}_${fileTag}_${idx + 1}`;
      chunks.push({
        id,
        category,
        docTitle: base,
        sourceFile: file,
        asOf,
        isOfficial,
        text: sanitized.cleanText,
        keywords: extractKeywords(sanitized.cleanText),
        profileDependent: /eligib|depend|profile|discretion|subject to|terms/i.test(sanitized.cleanText),
        sanitizationFlags: sanitized.flags,
      });
    });
  }

  if (chunks.length === 0) throw new Error('No readable knowledge-base text found in the selected documents');

  const provenance: KbProvenance = {
    sourceKind: isOfficial ? 'OFFICIAL_UC3_KB' : 'SYNTHETIC_KB_SEED',
    loadedAt: new Date().toISOString(),
    chunkCount: chunks.length,
    flaggedChunks: chunks.filter((c) => c.sanitizationFlags.length > 0).length,
    categoriesPresent: [...new Set(chunks.map((c) => c.category))],
  };

  return { chunks, provenance };
}
