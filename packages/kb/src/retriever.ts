import type { KbAnswerResult, KbChunk, KbDialogueContext } from './types.ts';
import { validateGroundedResponse } from './validator.ts';

const SYNONYMS: [RegExp, string][] = [
  [/सावधि\s*जमा|एफडी|fixed\s*deposit|\bfd\b/i, ' fd fixed deposit term deposit '],
  [/वरिष्ठ\s*नागरिक|senior\s*citizen|varisht|buzurg/i, ' senior citizen '],
  [/ब्याज(\s*दर)?|\bbyaj\b|\binterest\b|\brate\b/i, ' interest rate '],
  [/एक\s*साल|\bek\s*saal\b|\b1\s*(year|yr|saal)\b|\b12\s*months?\b/i, ' 1 year 12 months '],
  [/दो\s*साल|\bdo\s*saal\b|\b2\s*(years?|yrs?|saal)\b|\b24\s*months?\b/i, ' 2 years 24 months '],
  [/तीन\s*साल|\bteen\s*saal\b|\b3\s*(years?|yrs?|saal)\b/i, ' 3 years '],
  [/पाँच\s*साल|पांच\s*साल|\bpaanch\s*saal\b|\b5\s*(years?|yrs?|saal)\b/i, ' 5 years '],
  [/जीरो\s*बैलेंस|शून्य\s*बैलेंस|\bzero\s*balance\b|\bbsbda\b/i, ' bsbda zero balance basic savings '],
  [/लाउंज|\blounge\b|एयरपोर्ट/i, ' lounge airport debit credit card '],
  [/बचत|\bbachat\b|\bsavings\b|\bcasa\b/i, ' savings casa '],
  [/न्यूनतम\s*बैलेंस|\bminimum\s*balance\b|\bamb\b|\bmab\b/i, ' minimum balance charges '],
  [/बीमा|\bbima\b|\binsurance\b|स्वास्थ्य/i, ' health life insurance '],
  [/म्यूचुअल\s*फंड|\bmutual\s*fund\b|\bmf\b|\bsip\b/i, ' mutual fund mf sip wealth '],
  [/ऋण|\bloan\b|\bemi\b|कर्ज़|कर्ज/i, ' loan emi assets '],
  [/ब्लॉक|\bblock\b|\bunblock\b|\becom\b|\bpos\b|\batm\b/i, ' card block unblock ecom pos atm '],
];

const STOP_WORDS = new Set([
  'the', 'is', 'a', 'an', 'of', 'for', 'to', 'in', 'on', 'and', 'or', 'ka', 'ki', 'ke',
  'ko', 'hai', 'hain', 'kya', 'kitna', 'kitni', 'pe', 'par', 'mein', 'aur', 'mujhe', 'mere',
  'mera', 'meri', 'please', 'tell', 'me', 'what', 'which', 'how', 'much', 'do', 'you', 'have',
]);

function expandTokens(query: string): string[] {
  let enriched = query.normalize('NFKC').toLowerCase();
  for (const [rx, rep] of SYNONYMS) {
    if (rx.test(enriched)) {
      enriched += ' ' + rep;
    }
  }
  return enriched
    .replace(/[^a-z0-9\u0900-\u097F%\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

export function extractTenure(query: string): string | undefined {
  const q = query.toLowerCase();
  if (/\b(?:ek\s*saal|1\s*(?:year|yr|saal)|12\s*months?)\b|एक\s*साल/.test(q)) return '1 year';
  if (/\b(?:do\s*saal|2\s*(?:years?|yrs?|saal)|24\s*months?)\b|दो\s*साल/.test(q)) return '2 years';
  if (/\b(?:teen\s*saal|3\s*(?:years?|yrs?|saal)|36\s*months?)\b|तीन\s*साल/.test(q)) return '3 years';
  if (/\b(?:paanch\s*saal|panch\s*saal|5\s*(?:years?|yrs?|saal))\b|पा[ंँ]च\s*साल/.test(q)) return '5 years';
  const m = q.match(/\b(\d+)\s*(year|yr|years|month|months|day|days|saal|mahine)\b/);
  return m ? `${m[1]} ${m[2]}` : undefined;
}

function detectContextUpdate(query: string, prev: KbDialogueContext): { ctx: KbDialogueContext; asksExactRate: boolean } {
  const q = query.toLowerCase();
  const ctx: KbDialogueContext = { ...prev };
  let detectedProduct: KbDialogueContext['product'] | undefined;
  if (/\bfd\b|fixed\s*deposit|term\s*deposit|सावधि|एफडी/.test(q)) detectedProduct = 'fd';
  else if (/savings|casa|bsbda|zero\s*balance|minimum\s*balance|bachat|बचत/.test(q)) detectedProduct = 'savings';
  else if (/lounge|debit\s*card|credit\s*card|card\s*benefit/.test(q)) detectedProduct = 'card';
  else if (/loan|emi|foreclos|assets|ऋण/.test(q)) detectedProduct = 'loan';
  else if (/mutual\s*fund|insurance|3-in-1|wealth|बीमा|म्यूचुअल/.test(q)) detectedProduct = 'mf_hi_li';

  if (detectedProduct) {
    if (prev.product && detectedProduct !== prev.product) {
      delete ctx.tenure;
      delete ctx.customerSegment;
    }
    ctx.product = detectedProduct;
  }

  if (/senior\s*citizen|varisht|वरिष्ठ/.test(q)) ctx.customerSegment = 'senior_citizen';
  const tenure = extractTenure(q);
  if (tenure) ctx.tenure = tenure;

  const asksExactRate =
    /\b(?:rate|interest|kitna|percent|%|byaj)\b|ब्याज|कितना/.test(q) ||
    (!!tenure && ctx.product === 'fd');

  return { ctx, asksExactRate };
}

function fallbackDept(product: KbDialogueContext['product'], category?: KbChunk['category']): KbAnswerResult['transferDept'] {
  if (product === 'loan' || category === 'assets') return 'loans';
  if (product === 'mf_hi_li' || category === 'mf_hi_li') return 'wealth_insurance';
  if (product === 'card') return 'cards_disputes';
  return 'deposits';
}

export function retrieveChunks(
  chunks: KbChunk[],
  query: string,
  context: KbDialogueContext = {},
  topK = 3,
): { chunk: KbChunk; score: number; matches: number; queryTokenCount: number }[] {
  const contextHints = [
    context.product === 'fd' ? 'fd fixed deposit interest rate' : '',
    context.customerSegment === 'senior_citizen' ? 'senior citizen' : '',
    context.tenure ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  const qTokens = [...new Set(expandTokens(`${query} ${contextHints}`))];
  if (qTokens.length === 0) return [];

  const avgLen = chunks.reduce((a, c) => a + c.text.length, 0) / Math.max(1, chunks.length);
  const scored = chunks.map((chunk) => {
    const docText = `${chunk.docTitle} ${chunk.text} ${chunk.keywords.join(' ')}`.toLowerCase();
    let score = 0;
    let matches = 0;
    for (const tok of qTokens) {
      const re = new RegExp(`(?:^|[^a-z0-9\\u0900-\\u097F])${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[^a-z0-9\\u0900-\\u097F])`, 'gi');
      const tf = (docText.match(re) ?? []).length;
      if (tf > 0) {
        matches++;
        const k1 = 1.2;
        const b = 0.75;
        const dl = Math.max(20, chunk.text.length) / Math.max(20, avgLen);
        score += (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * dl));
      }
      if (chunk.keywords.some((k) => k.toLowerCase() === tok)) {
        score += 0.6;
      }
    }
    if (chunk.isOfficial) score *= 1.15;
    if (matches === 0) score = 0;
    return { chunk, score, matches, queryTokenCount: qTokens.length };
  });

  return scored
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

/**
 * Answers a knowledge-base query strictly from loaded chunks.
 * Never invents rates; clarifies tenure for FD rates; appends effective date and
 * "final terms depend on your profile" when applicable; verifies every spoken number.
 */
export function answerKbQuery(
  chunks: KbChunk[],
  query: string,
  prevContext: KbDialogueContext = {},
): KbAnswerResult {
  const { ctx, asksExactRate } = detectContextUpdate(query, prevContext);

  // Call 1 clarification: senior citizen / FD rate asked without tenure
  if (ctx.product === 'fd' && asksExactRate && !ctx.tenure) {
    const en =
      'Fixed deposit interest rates depend on the tenure you choose (and senior citizens receive a separate slab). Which tenure are you looking for?';
    const hi =
      'Fixed deposit ka interest rate aapki chuni hui tenure par depend karta hai (senior citizens ke liye alag rate hota hai). Aap kitne time ki tenure dekh rahe hain?';
    return {
      answered: true,
      needsClarification: true,
      clarifyPrompt: { en, hi },
      score: 1,
      asOf: '23 Apr 2026',
      speak: { en, hi },
      validation: { ok: true, ungroundedNumbers: [] },
      updatedContext: ctx,
    };
  }

  const hits = retrieveChunks(chunks, query, ctx, 3);
  const top = hits[0];
  const minMatches = top && top.queryTokenCount >= 2 ? 2 : 1;
  if (!top || top.matches < minMatches || top.score < 1.8) {
    const en = "I don't have a reliable answer for that in AU's approved knowledge base. Let me connect you to a colleague who can help.";
    const hi = 'Mere paas AU ki approved knowledge base mein iska pakka jawab nahi hai. Main aapko colleague se jod raha hoon jo madad karenge.';
    return {
      answered: false,
      needsTransfer: true,
      transferDept: fallbackDept(ctx.product),
      score: top?.score ?? 0,
      speak: { en, hi },
      validation: { ok: true, ungroundedNumbers: [] },
      updatedContext: ctx,
    };
  }

  // Prefer an official rate chunk when answering an exact rate query with tenure.
  // Segment match outranks generic score: a senior-citizen query must never be
  // answered with the general slab (different figures).
  const segmentChunk =
    ctx.customerSegment === 'senior_citizen' && ctx.product === 'fd'
      ? hits.find((h) => /senior/.test(h.chunk.id) || /senior citizen/i.test(h.chunk.docTitle))?.chunk
      : undefined;
  const bestHit =
    hits.find((h) => h.chunk === segmentChunk) ??
    (ctx.product === 'fd' && asksExactRate ? hits.find((h) => h.chunk.isOfficial) : undefined) ??
    hits[0];
  const best = bestHit.chunk;
  const citation = best.sourceUrl
    ? `${best.id} (${best.sourceUrl}, fetched ${best.fetchedAt ?? 'unknown'})`
    : best.id;

  // Critical honesty rule: if caller asks for an exact numeric rate (e.g. "1 year senior citizen FD")
  // and ONLY the synthetic placeholder KB is loaded (no official Rates at a Glance PDF imported),
  // NEVER invent a rate — state clearly that the official rate sheet isn't loaded yet and offer transfer!
  if (ctx.product === 'fd' && asksExactRate && ctx.tenure && !best.isOfficial) {
    const en = `As of ${best.asOf}, exact FD rates for ${ctx.tenure}${ctx.customerSegment === 'senior_citizen' ? ' (senior citizen)' : ''} require the official Rates at a Glance PDF, which is not loaded in this workspace yet. I will not invent a rate — I can connect you to the deposits team for the exact figure.`;
    const hi = `${best.asOf} ki rate sheet (${best.docTitle}) abhi is workspace mein load nahi hui hai, isliye main ${ctx.tenure}${ctx.customerSegment === 'senior_citizen' ? ' senior citizen' : ''} FD ka exact interest rate invent nahi karunga. Exact rate ke liye main aapko deposits team se jod sakta hoon.`;
    return {
      answered: true,
      needsTransfer: true,
      transferDept: 'deposits',
      chunk: best,
      score: bestHit.score,
      citation,
      asOf: best.asOf,
      speak: { en, hi },
      validation: { ok: true, ungroundedNumbers: [] },
      updatedContext: ctx,
    };
  }

  const profileNoteEn = best.profileDependent ? ' Final terms depend on your profile.' : '';
  const profileNoteHi = best.profileDependent ? ' Final shartein aur eligibility aapki profile par depend karti hain.' : '';

  const en = `As per ${best.docTitle} (${best.asOf}): ${best.text}${profileNoteEn}`;
  const hi = `${best.asOf} ke ${best.docTitle} ke hisaab se: ${best.text}${profileNoteHi}`;

  const validation = validateGroundedResponse(en, best);
  if (!validation.ok) {
    const safeEn = "I couldn't verify the exact figures against the approved source document, so I won't guess. I can connect you to a colleague.";
    const safeHi = 'Main approved document se exact figures verify nahi kar paaya, isliye andaza nahi lagaunga. Main aapko colleague se jod sakta hoon.';
    return {
      answered: false,
      needsTransfer: true,
      transferDept: fallbackDept(ctx.product, best.category),
      chunk: best,
      score: bestHit.score,
      citation,
      asOf: best.asOf,
      speak: { en: safeEn, hi: safeHi },
      validation,
      updatedContext: ctx,
    };
  }

  const transferDept = fallbackDept(ctx.product, best.category);

  return {
    answered: true,
    chunk: best,
    score: bestHit.score,
    citation,
    asOf: best.asOf,
    transferDept,
    speak: { en, hi },
    validation,
    updatedContext: ctx,
  };
}
