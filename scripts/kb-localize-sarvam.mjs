import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { PUBLIC_KB_CHUNKS } from '@aureka/kb';
import { normalizeNumericTokens, translateSarvamText } from '@aureka/voice';

/**
 * KB localization proof (guarded, --confirm-live): translates two approved
 * public KB chunks EN->HI via Sarvam Translate and verifies every numeric
 * token (rates, dates, amounts) survives translation (Devanagari digits
 * normalized). Writes docs/evidence/kb-localized-hi-sample.json.
 * No quality claim beyond the numeric check; human review still required
 * before any localized chunk serves a caller.
 */
if (!process.argv.includes('--confirm-live')) {
  console.log(JSON.stringify({ status: 'REFUSED', reason: 'pass --confirm-live to spend Sarvam budget' }));
  process.exit(0);
}
if (!process.env.SARVAM_API_KEY) {
  console.log(JSON.stringify({ status: 'BLOCKED', reason: 'SARVAM_API_KEY missing (presence checked only)' }));
  process.exit(3);
}

const wanted = ['public_fd_rates_senior', 'public_savings_rates'];
const chunks = PUBLIC_KB_CHUNKS.filter((c) => wanted.includes(c.id));
const results = [];
for (const chunk of chunks) {
  const { translatedText } = await translateSarvamText(chunk.text, {
    source: 'en-IN',
    target: 'hi-IN',
    mode: 'formal',
  });
  const srcTokens = normalizeNumericTokens(chunk.text);
  const dstTokens = normalizeNumericTokens(translatedText);
  const bag = (arr) => { const m = new Map(); for (const t of arr) m.set(t, (m.get(t) ?? 0) + 1); return m; };
  const srcBag = bag(srcTokens); const dstBag = bag(dstTokens);
  const missing = []; const extra = [];
  for (const [t, n] of srcBag) { const short = n - (dstBag.get(t) ?? 0); for (let i = 0; i < short; i++) missing.push(t); }
  for (const [t, n] of dstBag) { const over = n - (srcBag.get(t) ?? 0); for (let i = 0; i < over; i++) extra.push(t); }
  const numericPreserved = missing.length === 0 && extra.length === 0;
  results.push({
    id: chunk.id,
    sourceLang: 'en-IN',
    targetLang: 'hi-IN',
    sourceChars: chunk.text.length,
    translatedExcerpt: translatedText.replace(/\s+/g, ' ').slice(0, 400),
    numericTokensSource: srcTokens.length,
    numericTokensTranslated: dstTokens.length,
    numericPreserved,
    translatedFull: translatedText,
    ...(numericPreserved ? {} : { missingTokens: missing.slice(0, 20), extraTokens: extra.slice(0, 20) }),
  });
}

const outPath = path.resolve('docs/evidence/kb-localized-hi-sample.json');
fs.writeFileSync(outPath, JSON.stringify({ generated: '2026-12-20', engine: 'Sarvam Translate (mayura formal)', chunks: results }, null, 2));
console.log(JSON.stringify({ status: 'OK', wrote: outPath, chunks: results.map((r) => ({ id: r.id, numericPreserved: r.numericPreserved })) }, null, 2));
