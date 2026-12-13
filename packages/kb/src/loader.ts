import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { extractText } from 'unpdf';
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

function chunkText(text: string, maxChars = 750): string[] {
  const paras = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let buf = '';
  for (const p of paras) {
    if (buf.length + p.length + 2 > maxChars && buf.length > 0) {
      chunks.push(buf.trim());
      buf = p;
    } else {
      buf = buf ? `${buf}\n\n${p}` : p;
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
  return [...new Set(words)].slice(0, 40);
}

async function readDocText(filePath: string): Promise<string> {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.docx') return extractDocxText(fs.readFileSync(filePath));
  if (ext === '.pdf') {
    const bytes = new Uint8Array(fs.readFileSync(filePath));
    const { text } = await extractText(bytes, { mergePages: false });
    return text.join('\n\n');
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
