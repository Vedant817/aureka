import type { KbChunk, KbDialogueContext } from './types.ts';

/**
 * High-capacity inverted BM25 search index for AUreka KB corpora.
 *
 * Replaces O(N_chunks * N_tokens * doc_len) per-turn regex compilation with
 * O(postings) lookup over pre-tokenized fields and precomputed IDF values.
 * Cached by chunk-array identity via WeakMap so read-mostly callers pay the
 * build cost once per KB load, scaling cleanly to thousands of chunks.
 */

const K1 = 1.2;
const B = 0.75;

const SYNONYMS: [RegExp, string][] = [
  [/सावधि\s*जमा|एफडी|fixed\s*deposit|\bfd\b/i, ' fd fixed deposit term deposit '],
  [/आवर्ती\s*जमा|आरडी|recurring\s*deposit|\brd\b/i, ' rd recurring deposit '],
  [/वरिष्ठ\s*नागरिक|senior\s*citizen|varisht|buzurg/i, ' senior citizen '],
  [/ब्याज(\s*दर)?|\bbyaj\b|\binterest\b|\brate\b/i, ' interest rate '],
  [/एक\s*साल|\bek\s*saal\b|\b1\s*(year|yr|saal)\b|\b12\s*months?\b/i, ' 1 year 12 months '],
  [/दो\s*साल|\bdo\s*saal\b|\b2\s*(years?|yrs?|saal)\b|\b24\s*months?\b/i, ' 2 years 24 months '],
  [/तीन\s*साल|\bteen\s*saal\b|\b3\s*(years?|yrs?|saal)\b/i, ' 3 years '],
  [/पाँच\s*साल|पांच\s*साल|\bpaanch\s*saal\b|\b5\s*(years?|yrs?|saal)\b/i, ' 5 years '],
  [/जीरो\s*बैलेंस|शून्य\s*बैलेंस|\bzero\s*balance\b|\bbsbda\b/i, ' bsbda zero balance basic savings '],
  [/लाउंज|\blounge\b|एयरपोर्ट/i, ' lounge airport card '],
  [/बचत|\bbachat\b|\bsavings\b|\bcasa\b/i, ' savings casa '],
  [/न्यूनतम\s*बैलेंस|\bminimum\s*balance\b|\bamb\b|\bmab\b/i, ' minimum balance amb '],
  [/बीमा|\bbima\b|\binsurance\b|स्वास्थ्य/i, ' health life insurance '],
  [/म्यूचुअल\s*फंड|\bmutual\s*fund\b|\bmf\b|\bsip\b/i, ' mutual fund mf sip wealth '],
  [/ऋण|\bloan\b|\bemi\b|कर्ज़|कर्ज/i, ' loan '],
  [/ब्लॉक|\bblock\b|\bunblock\b|\becom\b|\bpos\b|\batm\b/i, ' card block unblock ecom pos atm '],
  [/क्रेडिट\s*कार्ड|\bcredit\s*cards?\b/i, ' credit card cards '],
  [/डेबिट\s*कार्ड|\bdebit\s*cards?\b/i, ' debit card cards '],
  [/कस्टमर\s*केयर|हेल्पलाइन|\bcustomer\s*care\b|\bhelpline\b|\btoll[\s-]*free\b|\bsupport\s*number\b/i, ' customer care helpline toll free support contact '],
  [/\bgrievance\b|\bnodal\s*officer\b|\bescalat\w*\b/i, ' grievance nodal officer escalation '],
  [/\bombudsman\b|\b14448\b|\bpno\b/i, ' ombudsman rbi pno redressal matrix 14448 '],
  [/\bau\s*0101\b|\bau0101\b|\bauro\b/i, ' au 0101 app card controls '],
  [/\bnri\b|\bnre\b|\bnro\b/i, ' nri nre nro non resident '],
  [/\bcurrent\s*accounts?\b|\bbusiness\s*banking\b/i, ' current account business banking '],
  [/\blockers?\b|\b3-in-1\b|\bdemat\b|\btrading\b/i, ' locker demat trading 3-in-1 '],
  [/\bupi\b|\bneft\b|\brtgs\b|\bimps\b|\btransfer\s+limits?\b/i, ' upi neft rtgs imps limits 0101 '],
  [/\b(?:variants?|types?|options?|lineup)\b/i, ' types variants options '],
];

const STOP_WORDS = new Set([
  'the', 'is', 'a', 'an', 'of', 'for', 'to', 'in', 'on', 'and', 'or', 'ka', 'ki', 'ke',
  'ko', 'hai', 'hain', 'kya', 'kitna', 'kitni', 'pe', 'par', 'mein', 'aur', 'mujhe', 'mere',
  'mera', 'meri', 'please', 'tell', 'me', 'what', 'which', 'how', 'much', 'do', 'you', 'have',
]);

const FOLLOW_UP_WORDS = new Set([
  'can', 'could', 'would', 'will', 'may', 'should', 'it', 'its', 'that', 'this', 'there',
  'they', 'we', 'also', 'allow', 'when', 'if', 'about', 'still', 'now', 'after', 'before',
]);

const NON_TOKEN_RE = /[^a-z0-9\u0900-\u097F%\s]/g;
const SPLIT_WS_RE = /\s+/;
const NRI_HEAD_RE = /\b(?:non[\s-]*resident|nri|fcnr)\b|(?:nre|nro)\s*\(all maturities\)/i;
const DOMESTIC_RE = /\bdomestic\b/i;
const NRI_QUERY_RE = /\b(?:nri|nre|nro|fcnr|non[\s-]*resident|usd|gbp|eur|cad)\b/i;
const RATES_GLANCE_RE = /rates[\s_-]*at[\s_-]*a[\s_-]*glance/i;
const SAVINGS_RATE_QUERY_RE = /savings.*(?:interest|rate)|(?:interest|rate).*savings/i;
const SAVINGS_LESS_1L_RE = /For balances less than INR 1 Lakh/i;
const NAMED_SAVINGS_TIERS = /\b(royale|platinum|digital|value|vikaas|bsbda|ivy|eternity|swadesh|kisan)\b/i;

const AUDIENCE_QUALIFIERS: [RegExp, RegExp, number][] = [
  [/\b(?:company\s+secretar\w*|chartered\s+accountant\w*)\b/i, /\bcompany\s+secretar\w*|\bchartered\s+accountant\w*|\bcs\b|\bca\b/i, 0.45],
  [/\b(?:kids|student|women|swadesh|kisan)\b/i, /\b(?:kids|child|minor|student|women|lady|ladies|swadesh|kisan|farmer)\b/i, 0.45],
  [/\bsenior\s+citizen\s+savings\b/i, /senior\s*citizens?|varisht|buzurg|वरिष्ठ/i, 0.5],
];

export function tokenizeForKb(text: string): string[] {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(NON_TOKEN_RE, ' ')
    .split(SPLIT_WS_RE)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

export function expandQueryTokens(query: string): string[] {
  let enriched = query.normalize('NFKC').toLowerCase();
  for (const [rx, rep] of SYNONYMS) {
    if (rx.test(enriched)) {
      enriched += ' ' + rep;
    }
  }
  return enriched
    .replace(NON_TOKEN_RE, ' ')
    .split(SPLIT_WS_RE)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

interface Posting {
  docIdx: number;
  tf: number;
}

interface DocMeta {
  chunk: KbChunk;
  dlNorm: number;
  isNriOnly: boolean;
  audienceFlags: boolean[];
  isRatesGlanceSavings: boolean;
  lowerText: string;
}

export class KbSearchIndex {
  readonly docCount: number;
  readonly termCount: number;
  private readonly docs: DocMeta[];
  private readonly fullPostings = new Map<string, Posting[]>();
  private readonly textPostings = new Map<string, Posting[]>();
  private readonly keywordDocs = new Map<string, Set<number>>();
  private readonly idToIdx = new Map<string, number>();

  constructor(chunks: KbChunk[]) {
    this.docCount = chunks.length;
    const avgLen = chunks.reduce((a, c) => a + c.text.length, 0) / Math.max(1, chunks.length);
    this.docs = chunks.map((chunk, docIdx) => {
      this.idToIdx.set(chunk.id, docIdx);
      const head = `${chunk.docTitle} ${chunk.text.slice(0, 220)}`;
      const isNriOnly = NRI_HEAD_RE.test(head) && !DOMESTIC_RE.test(head);
      const audienceFlags = AUDIENCE_QUALIFIERS.map(([chunkQual]) => chunkQual.test(head));
      const isRatesGlanceSavings =
        RATES_GLANCE_RE.test(`${chunk.docTitle} ${chunk.text.slice(0, 120)}`) &&
        SAVINGS_LESS_1L_RE.test(chunk.text);

      // Build text-only posting counts
      const textCounts = new Map<string, number>();
      for (const tok of tokenizeForKb(chunk.text)) {
        textCounts.set(tok, (textCounts.get(tok) ?? 0) + 1);
      }
      for (const [tok, tf] of textCounts) {
        let list = this.textPostings.get(tok);
        if (!list) {
          list = [];
          this.textPostings.set(tok, list);
        }
        list.push({ docIdx, tf });
      }

      // Build full-field (title + text + keywords) posting counts
      const fullCounts = new Map<string, number>();
      for (const tok of tokenizeForKb(`${chunk.docTitle} ${chunk.text} ${chunk.keywords.join(' ')}`)) {
        fullCounts.set(tok, (fullCounts.get(tok) ?? 0) + 1);
      }
      for (const [tok, tf] of fullCounts) {
        let list = this.fullPostings.get(tok);
        if (!list) {
          list = [];
          this.fullPostings.set(tok, list);
        }
        list.push({ docIdx, tf });
      }

      // Exact lowercased keyword index for +0.6 boost
      for (const kw of chunk.keywords) {
        const lk = kw.toLowerCase();
        let set = this.keywordDocs.get(lk);
        if (!set) {
          set = new Set();
          this.keywordDocs.set(lk, set);
        }
        set.add(docIdx);
      }

      return {
        chunk,
        dlNorm: Math.max(20, chunk.text.length) / Math.max(20, avgLen),
        isNriOnly,
        audienceFlags,
        isRatesGlanceSavings,
        lowerText: chunk.text.toLowerCase(),
      };
    });
    this.termCount = this.fullPostings.size;
  }

  getById(id: string): KbChunk | undefined {
    const idx = this.idToIdx.get(id);
    return idx === undefined ? undefined : this.docs[idx]?.chunk;
  }

  search(
    query: string,
    context: KbDialogueContext = {},
    topK = 3,
    textOnly = false,
    allowedIds?: Set<string>,
  ): { chunk: KbChunk; score: number; matches: number; queryTokenCount: number }[] {
    if (this.docCount === 0) return [];
    const contextHints = [
      context.product === 'fd' ? 'fd deposit term interest rate' : '',
      context.product === 'rd' ? 'rd recurring deposit interest rate' : '',
      context.customerSegment === 'senior_citizen' ? 'senior citizen' : '',
      context.tenure ?? '',
    ]
      .filter(Boolean)
      .join(' ');
    const qTokens = [...new Set(expandQueryTokens(`${query} ${contextHints}`))]
      .filter((token) => !textOnly || !FOLLOW_UP_WORDS.has(token));
    if (qTokens.length === 0) return [];

    const postingsMap = textOnly ? this.textPostings : this.fullPostings;
    const scoreAcc = new Map<number, { score: number; matches: number }>();

    for (const tok of qTokens) {
      const postings = postingsMap.get(tok);
      if (postings) {
        for (let i = 0; i < postings.length; i++) {
          const p = postings[i]!;
          const doc = this.docs[p.docIdx]!;
          if (allowedIds && !allowedIds.has(doc.chunk.id)) continue;
          const contrib = (p.tf * (K1 + 1)) / (p.tf + K1 * (1 - B + B * doc.dlNorm));
          const prev = scoreAcc.get(p.docIdx);
          if (prev) {
            prev.score += contrib;
            prev.matches += 1;
          } else {
            scoreAcc.set(p.docIdx, { score: contrib, matches: 1 });
          }
        }
      }
      if (!textOnly) {
        const kwSet = this.keywordDocs.get(tok);
        if (kwSet) {
          for (const docIdx of kwSet) {
            const doc = this.docs[docIdx]!;
            if (allowedIds && !allowedIds.has(doc.chunk.id)) continue;
            const prev = scoreAcc.get(docIdx);
            if (prev) prev.score += 0.6;
          }
        }
      }
    }

    if (scoreAcc.size === 0) return [];

    const tierMentioned = query.match(NAMED_SAVINGS_TIERS)?.[1];
    const tierRe = tierMentioned ? new RegExp(`\\b${tierMentioned}\\b`, 'i') : null;
    const queryHasNri = NRI_QUERY_RE.test(query);
    const querySavingsRate = SAVINGS_RATE_QUERY_RE.test(query);
    const audienceMatch = AUDIENCE_QUALIFIERS.map(([, queryQual]) => queryQual.test(query));

    const results: { chunk: KbChunk; score: number; matches: number; queryTokenCount: number }[] = [];
    for (const [docIdx, acc] of scoreAcc) {
      if (acc.matches === 0) continue;
      const doc = this.docs[docIdx]!;
      let score = acc.score;
      if (doc.chunk.isOfficial) score *= 1.15;
      if (doc.isNriOnly && !queryHasNri) score *= 0.25;
      for (let i = 0; i < AUDIENCE_QUALIFIERS.length; i++) {
        if (doc.audienceFlags[i] && !audienceMatch[i]) score *= AUDIENCE_QUALIFIERS[i]![2];
      }
      if (tierRe) {
        score *= tierRe.test(doc.lowerText) ? 1.5 : 0.35;
      }
      if (doc.isRatesGlanceSavings && querySavingsRate) {
        score *= 2.4;
      }
      results.push({ chunk: doc.chunk, score, matches: acc.matches, queryTokenCount: qTokens.length });
    }

    results.sort((a, b) => b.score - a.score);
    return topK >= results.length ? results : results.slice(0, topK);
  }
}

const indexCache = new WeakMap<KbChunk[], { len: number; index: KbSearchIndex }>();

export function getKbSearchIndex(chunks: KbChunk[]): KbSearchIndex {
  const cached = indexCache.get(chunks);
  if (cached && cached.len === chunks.length) return cached.index;
  const built = new KbSearchIndex(chunks);
  indexCache.set(chunks, { len: chunks.length, index: built });
  return built;
}
