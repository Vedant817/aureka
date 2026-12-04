import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { extractText } from 'unpdf';
import { sanitizeKbText } from './sanitizer.ts';
import type { KbCategory, KbChunk, KbProvenance } from './types.ts';

function inferCategory(filename: string, content: string): KbCategory {
  const s = (filename + ' ' + content.slice(0, 400)).toLowerCase();
  if (/rates?[\s_-]*at[\s_-]*a[\s_-]*glance|rate\s+sheet/.test(s)) return 'rates_at_a_glance';
  if (/asset|loan|emi|mortgage|vehicle|gold\s+loan|msme/.test(s)) return 'assets';
  if (/mutual\s*fund|health\s*insurance|life\s*insurance|\bmf\b|\bhi\b|\bli\b|3-in-1|wealth/.test(s)) return 'mf_hi_li';
  return 'casa_td';
}

function inferAsOf(filename: string, content: string, fallback?: string): string {
  const sample = filename + ' ' + content.slice(0, 500);
  const m = sample.match(/\b(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+20\d{2})\b/i);
  if (m) return m[1];
  const iso = sample.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (iso) return iso[1];
  return fallback ?? 'undated';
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
  if (ext === '.pdf') {
    const bytes = new Uint8Array(fs.readFileSync(filePath));
    const { text } = await extractText(bytes, { mergePages: true });
    return Array.isArray(text) ? text.join('\n\n') : String(text ?? '');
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
      if (entry.isFile() && /\.(pdf|md|txt|json)$/i.test(entry.name)) {
        files.push(path.join(abs, entry.name));
      }
    }
  } else {
    files.push(abs);
  }

  if (files.length === 0) {
    throw new Error(`No supported KB files (.pdf, .md, .txt, .json) found in ${abs}`);
  }

  const isOfficial = options.isOfficial ?? true;
  const chunks: KbChunk[] = [];
  for (const file of files.sort()) {
    const rawText = await readDocText(file);
    const fileName = path.basename(file);
    const base = path.basename(file, path.extname(file));
    const fileTag = createHash('sha256').update(fileName).digest('hex').slice(0, 6);
    const category = inferCategory(base, rawText);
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

  const provenance: KbProvenance = {
    sourceKind: isOfficial ? 'OFFICIAL_UC3_KB' : 'SYNTHETIC_KB_SEED',
    loadedAt: new Date().toISOString(),
    chunkCount: chunks.length,
    flaggedChunks: chunks.filter((c) => c.sanitizationFlags.length > 0).length,
    categoriesPresent: [...new Set(chunks.map((c) => c.category))],
  };

  return { chunks, provenance };
}
