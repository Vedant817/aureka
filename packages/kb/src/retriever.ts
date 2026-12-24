import type { KbAnswerResult, KbChunk, KbDialogueContext } from './types.ts';
import { validateGroundedResponse } from './validator.ts';
import { extractTenure, fdRateExcerpt, statedFdAmount } from './fdTenure.ts';

export { extractTenure, statedFdAmount } from './fdTenure.ts';

const FD_TOPIC = /\bfds?\b|fixed[\s-]*deposit|term[\s-]*deposit|सावधि|एफडी/i;
const LOAN_SUBTYPES = [
  /\b(?:personal|consumer)[\s-]+loan/i,
  /\b(?:education|student)[\s-]+loan/i,
  /\b(?:business|commercial|msme)[\s-]+loan/i,
  /\b(?:home|housing)[\s-]+loan|\bmortgage\b/i,
  /\b(?:auto|vehicle|car)[\s-]+loan/i,
  /\bgold[\s-]+loan/i,
];
const FEE_TOPICS = [
  /\b(?:account\s+)?clos(?:e|ing|ure)\b/i,
  /\b(?:atm|cash)\s+withdrawals?\b/i,
  /\bprocess(?:ing)?\b/i,
  /\b(?:redemption|exit\s+load)\b/i,
  /\b(?:late\s+payment|overdue)\b/i,
  /\b(?:foreclos\w*|pre[\s-]?pay\w*)\b/i,
];
const FEE_TERMS = /\b(?:fees?|charges?|costs?|penalt(?:y|ies)|exit\s+load)\b|फीस|शुल्क/i;
const FEE_FIGURE = /\d+(?:\.\d+)?\s*%|(?:₹|\b(?:inr|rs\.?|rupees))\s*[\d,]+/i;
const WAIVED_FEE = /\b(?:no\s+(?:\w+\s+){0,4}(?:fee|charge)|(?:fee|charge)\s+(?:is\s+)?waived|free\s+of\s+charge)\b/i;

const SYNONYMS: [RegExp, string][] = [
  [/सावधि\s*जमा|एफडी|fixed\s*deposit|\bfd\b/i, ' fd fixed deposit term deposit '],
  [/वरिष्ठ\s*नागरिक|senior\s*citizen|varisht|buzurg/i, ' senior citizen '],
  [/ब्याज(\s*दर)?|\bbyaj\b|\binterest\b|\brate\b/i, ' interest rate '],
  [/एक\s*साल|\bek\s*saal\b|\b1\s*(year|yr|saal)\b|\b12\s*months?\b/i, ' 1 year 12 months '],
  [/दो\s*साल|\bdo\s*saal\b|\b2\s*(years?|yrs?|saal)\b|\b24\s*months?\b/i, ' 2 years 24 months '],
  [/तीन\s*साल|\bteen\s*saal\b|\b3\s*(years?|yrs?|saal)\b/i, ' 3 years '],
  [/पाँच\s*साल|पांच\s*साल|\bpaanch\s*saal\b|\b5\s*(years?|yrs?|saal)\b/i, ' 5 years '],
  [/जीरो\s*बैलेंस|शून्य\s*बैलेंस|\bzero\s*balance\b|\bbsbda\b/i, ' bsbda zero balance basic savings '],
  [/लाउंज|\blounge\b|एयरपोर्ट/i, ' lounge airport card '],
  [/बचत|\bbachat\b|\bsavings\b|\bcasa\b/i, ' savings casa '],
  [/न्यूनतम\s*बैलेंस|\bminimum\s*balance\b|\bamb\b|\bmab\b/i, ' minimum balance charges '],
  [/बीमा|\bbima\b|\binsurance\b|स्वास्थ्य/i, ' health life insurance '],
  [/म्यूचुअल\s*फंड|\bmutual\s*fund\b|\bmf\b|\bsip\b/i, ' mutual fund mf sip wealth '],
  [/ऋण|\bloan\b|\bemi\b|कर्ज़|कर्ज/i, ' loan emi assets '],
  [/ब्लॉक|\bblock\b|\bunblock\b|\becom\b|\bpos\b|\batm\b/i, ' card block unblock ecom pos atm '],
  [/क्रेडिट\s*कार्ड|\bcredit\s*cards?\b/i, ' credit card cards '],
  [/डेबिट\s*कार्ड|\bdebit\s*cards?\b/i, ' debit card cards '],
  [/कस्टमर\s*केयर|हेल्पलाइन|\bcustomer\s*care\b|\bhelpline\b|\btoll[\s-]*free\b|\bsupport\s*number\b/i, ' customer care helpline toll free support contact '],
  [/\bgrievance\b|\bnodal\s*officer\b|\bescalat\w*\b/i, ' grievance nodal officer escalation '],
  [/\bau\s*0101\b|\bau0101\b|\bauro\b/i, ' au 0101 app card controls '],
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

function detectProduct(q: string): KbDialogueContext['product'] {
  if (FD_TOPIC.test(q)) return 'fd';
  if (/savings|casa|bsbda|zero[\s-]*balance|minimum\s*balance|bachat|बचत/i.test(q)) return 'savings';
  if (/lounge|debit\s*card|credit\s*card|card\s*benefit|\batm\b/i.test(q)) return 'card';
  if (/loan|emi|foreclos|assets|floating|ऋण/i.test(q)) return 'loan';
  if (/mutual\s*fund|insurance|3-in-1|wealth|बीमा|म्यूचुअल/i.test(q)) return 'mf_hi_li';
  return undefined;
}

function detectContextUpdate(query: string, prev: KbDialogueContext): { ctx: KbDialogueContext; asksExactRate: boolean } {
  const q = query.toLowerCase();
  const ctx: KbDialogueContext = { ...prev };
  const detectedProduct = detectProduct(q);
  if (detectedProduct) {
    if (prev.product && detectedProduct !== prev.product) {
      delete ctx.tenure;
      delete ctx.customerSegment;
      delete ctx.fdAmount;
      delete ctx.fdNonCallable;
    }
    ctx.product = detectedProduct;
  }

  const segments = [...q.matchAll(/\b(?:non[\s-]*senior|regular|general|standard)\b|senior\s*citizens?|varisht|buzurg|वरिष्ठ/gi)];
  const segment = ctx.product === 'fd' ? segments.at(-1)?.[0] : undefined;
  if (segment) ctx.customerSegment = /^(?:senior|varisht|buzurg|वरिष्ठ)/i.test(segment) ? 'senior_citizen' : 'general';
  const tenure = extractTenure(q);
  if (tenure) ctx.tenure = tenure;
  const fdAmount = ctx.product === 'fd' ? statedFdAmount(q) : undefined;
  if (fdAmount !== undefined) ctx.fdAmount = fdAmount;
  // Callable qualification persists across FD follow-ups ("And for 24 months?")
  // until the caller states a different one; a bare tenures-only follow-up
  // must not silently fall back to the Callable slab.
  if (ctx.product === 'fd') {
    if (/non-?\s*callable/i.test(q)) ctx.fdNonCallable = true;
    else if (/\bcallable\b/i.test(q)) ctx.fdNonCallable = false;
  }

  const asksExactRate =
    /\b(?:rates?|interest|kitna|percent|byaj)\b|%|ब्याज|कितना/.test(q) ||
    ((Boolean(tenure || segment) || fdAmount !== undefined) && ctx.product === 'fd');

  return { ctx, asksExactRate };
}

function fallbackDept(product: KbDialogueContext['product'], category?: KbChunk['category']): KbAnswerResult['transferDept'] {
  if (product === 'loan' || category === 'assets') return 'loans';
  if (product === 'mf_hi_li' || category === 'mf_hi_li') return 'wealth_insurance';
  if (product === 'card') return 'cards_disputes';
  return 'deposits';
}

function requestedFeeTopic(query: string): RegExp | undefined {
  return FEE_TERMS.test(query) ? FEE_TOPICS.find((topic) => topic.test(query)) : undefined;
}

export function feeQuestionDepartment(query: string): KbAnswerResult['transferDept'] {
  const product = detectProduct(query);
  return product && requestedFeeTopic(query) ? fallbackDept(product) : undefined;
}

const AUDIENCE_QUALIFIERS: [RegExp, RegExp, number][] = [
  [/\b(?:company\s+secretar\w*|chartered\s+accountant\w*)\b/i, /\bcompany\s+secretar\w*|\bchartered\s+accountant\w*|\bcs\b|\bca\b/i, 0.45],
  [/\b(?:kids|student|women|swadesh|kisan)\b/i, /\b(?:kids|child|minor|student|women|lady|ladies|swadesh|kisan|farmer)\b/i, 0.45],
  [/\bsenior\s+citizen\s+savings\b/i, /senior\s*citizens?|varisht|buzurg|वरिष्ठ/i, 0.5],
];

const NAMED_SAVINGS_TIERS = /\b(royale|platinum|digital|value|vikaas|bsbda|ivy|eternity|swadesh|kisan)\b/i;

function feePassage(chunk: KbChunk, topic: RegExp): string | undefined {
  if (!chunk.isOfficial) return undefined;
  const OTHER_FEE_HEADING =
    /^(?:Stamp Duty|Overdue Interest|Documentation|Administration|Important|Best Suited|Processing Fee|Foreclosure|Prepayment|Pre-?closure|Account Closure|Late Payment|Exit Load|Cheque Return|ECS|NACH|Bounce|SMS Alert|Locker|Statement|Duplicate|Re-?issue|Collection|Valuation|Legal|NOC)\b/i;
  const CONTINUATION_FEE_MODIFIER =
    /^(?:minimum|maximum|max|min|standard|applicable|service|total|base|actual|additional|revised|effective|plus|incl\w*|gst|tax)\b/i;
  const PRODUCT_HEADING =
    /^(?:AU\s+[A-Z][A-Za-z ]*|(?:Personal|Home|Vehicle|Gold|Education(?:al)?|Business)\s+Loans?|Fixed\s+Deposits?|Term\s+Deposits?|Savings\s+Accounts?|Credit\s+Cards?|Debit\s+Cards?|Mutual\s+Funds?)\b/i;
  const isAnotherFeeHeading = (line: string): boolean => {
    if (topic.test(line)) return false;
    // A new product heading ends this product's fee window, even when the
    // chunk (loader-merged short sections) contains the next product's figure.
    if (line.length <= 78 && !FEE_FIGURE.test(line) && PRODUCT_HEADING.test(line)) return true;
    if (OTHER_FEE_HEADING.test(line)) return true;
    if (FEE_TOPICS.some((ft) => ft !== topic && ft.test(line))) return true;
    return FEE_TERMS.test(line) && !CONTINUATION_FEE_MODIFIER.test(line);
  };
  const single = chunk.text.split(/\n+|;|(?<=\.)\s+(?=[A-Z])/).find((clause) =>
    topic.test(clause) &&
    FEE_TERMS.test(clause) &&
    (FEE_FIGURE.test(clause) || WAIVED_FEE.test(clause)) &&
    FEE_TOPICS.every((ft) => ft === topic || !ft.test(clause)),
  );
  if (single) return single;
  // Multi-line DOCX sections often place the subheading ("Processing Fee" / "Foreclosure / Prepayment Charges")
  // on one line and the figure ("Up to 4%...", "Between 6-12 months: 5%...") on the next 1-3 lines.
  const lines = chunk.text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    if (!topic.test(lines[i])) continue;
    const windowLines: string[] = [lines[i]];
    for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
      // Stop immediately before ANY unrelated fee heading, another fee topic, or a new row label after a collected figure
      const bodySoFar = windowLines.slice(1).join(' ');
      const alreadyHasFigure =
        FEE_FIGURE.test(bodySoFar) || WAIVED_FEE.test(bodySoFar) || /\bNil\.?\b/i.test(bodySoFar);
      const isContinuationTierOrNote =
        FEE_FIGURE.test(lines[j]) ||
        WAIVED_FEE.test(lines[j]) ||
        /^(?:inclusive|excl\w*|plus|gst|tax|subject|note|w\.?e\.?f|between|above|below|up\s*to|more\s+than|less\s+than|from|\(|\d)/i.test(
          lines[j],
        );
      if (isAnotherFeeHeading(lines[j]) || (alreadyHasFigure && !isContinuationTierOrNote)) {
        break;
      }
      windowLines.push(lines[j]);
    }
    const joined = windowLines.join(' ');
    if (
      (FEE_TERMS.test(joined) || WAIVED_FEE.test(joined)) &&
      (FEE_FIGURE.test(joined) || WAIVED_FEE.test(joined) || /\bNil\.?\b/i.test(joined)) &&
      FEE_TOPICS.every((ft) => ft === topic || !ft.test(joined))
    ) {
      return windowLines.join('\n');
    }
  }
  return undefined;
}

function transferUncovered(ctx: KbDialogueContext, score = 0): KbAnswerResult {
  return {
    answered: false,
    needsTransfer: true,
    transferDept: fallbackDept(ctx.product),
    score,
    speak: {
      en: "I don't have a reliable answer for that in AU's approved knowledge base. Let me connect you to a colleague who can help.",
      hi: 'Mere paas AU ki approved knowledge base mein iska pakka jawab nahi hai. Main aapko colleague se jod raha hoon jo madad karenge.',
    },
    validation: { ok: true, ungroundedNumbers: [] },
    updatedContext: ctx,
  };
}

export function retrieveChunks(
  chunks: KbChunk[],
  query: string,
  context: KbDialogueContext = {},
  topK = 3,
  textOnly = false,
): { chunk: KbChunk; score: number; matches: number; queryTokenCount: number }[] {
  const contextHints = [
    context.product === 'fd' ? 'fd fixed deposit interest rate' : '',
    context.customerSegment === 'senior_citizen' ? 'senior citizen' : '',
    context.tenure ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  const qTokens = [...new Set(expandTokens(`${query} ${contextHints}`))]
    .filter((token) => !textOnly || !FOLLOW_UP_WORDS.has(token));
  if (qTokens.length === 0) return [];

  const tierMentioned = query.match(NAMED_SAVINGS_TIERS)?.[1];
  const avgLen = chunks.reduce((a, c) => a + c.text.length, 0) / Math.max(1, chunks.length);
  const scored = chunks.map((chunk) => {
    const docText = (textOnly ? chunk.text : `${chunk.docTitle} ${chunk.text} ${chunk.keywords.join(' ')}`).toLowerCase();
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
      if (!textOnly && chunk.keywords.some((k) => k.toLowerCase() === tok)) {
        score += 0.6;
      }
    }
    if (chunk.isOfficial) score *= 1.15;
    if (score > 0) {
      const chunkHead = `${chunk.docTitle} ${chunk.text.slice(0, 220)}`;
      if (/\b(?:non[\s-]*resident|nri|fcnr)\b|(?:nre|nro)\s*\(all maturities\)/i.test(chunkHead) && !/\bdomestic\b/i.test(chunkHead) && !/\b(?:nri|nre|nro|fcnr|non[\s-]*resident|usd|gbp|eur|cad)\b/i.test(query)) {
        score *= 0.25;
      }
      for (const [chunkQual, queryQual, factor] of AUDIENCE_QUALIFIERS) {
        if (chunkQual.test(chunkHead) && !queryQual.test(query)) {
          score *= factor;
        }
      }
      if (tierMentioned) {
        score *= new RegExp(`\\b${tierMentioned}\\b`, 'i').test(chunk.text) ? 1.5 : 0.35;
      }
      if (/rates[\s_-]*at[\s_-]*a[\s_-]*glance/i.test(`${chunk.docTitle} ${chunk.text.slice(0, 120)}`) && /savings.*(?:interest|rate)|(?:interest|rate).*savings/i.test(query) && /For balances less than INR 1 Lakh/i.test(chunk.text)) {
        score *= 2.4;
      }
    }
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
    // Cycle 23: provenance must come from a loaded chunk — never attribute
    // this clarification prompt to a document/date that is not in the KB.
    const fdSource = chunks.find((c) => FD_TOPIC.test(c.text) && c.isOfficial) ?? chunks.find((c) => FD_TOPIC.test(c.text));
    const whyAsOf = fdSource?.asOf ?? 'unknown';
    return {
      answered: true,
      needsClarification: true,
      clarifyPrompt: { en, hi },
      score: 1,
      asOf: whyAsOf,
      why: {
        document: fdSource ? fdSource.docTitle : 'No source loaded yet',
        asOf: whyAsOf,
        passage: en,
        conditions: { segment: ctx.customerSegment, amount: ctx.fdAmount, nonCallable: ctx.fdNonCallable },
      },
      speak: { en, hi },
      validation: { ok: true, ungroundedNumbers: [] },
      updatedContext: ctx,
    };
  }

  const tenure = ctx.product === 'fd' && asksExactRate ? ctx.tenure : undefined;
  const contextualFdDetail = ctx.product === 'fd' && !FD_TOPIC.test(query) && !asksExactRate;
  const loanSubtype = ctx.product === 'loan' ? LOAN_SUBTYPES.find((subtype) => subtype.test(query)) : undefined;
  const feeTopic = requestedFeeTopic(query);
  const asksCreditCardOnly = /\bcredit[\s-]*cards?\b|क्रेडिट\s*कार्ड/i.test(query) && !/\bdebit[\s-]*cards?\b|डेबिट\s*कार्ड/i.test(query);
  const asksDebitCardOnly = /\bdebit[\s-]*cards?\b|डेबिट\s*कार्ड/i.test(query) && !/\bcredit[\s-]*cards?\b|क्रेडिट\s*कार्ड/i.test(query);
  const asksComparison = /\b(?:difference\s+between|distinguish|contrast|compar\w*|versus|\bvs\.?)\b/i.test(query);
  const eligibleChunks = chunks.filter((chunk) => {
    const source = `${chunk.docTitle} ${chunk.text}`;
    if (loanSubtype && !loanSubtype.test(source)) return false;
    if (tenure && !FD_TOPIC.test(source)) return false;
    if (contextualFdDetail && !FD_TOPIC.test(chunk.text)) return false;
    if (asksCreditCardOnly && !/\b(?:credit[\s-]*cards?|altura|zenith|vetta|lit\b|xcite|kosmo|nomo|ixigo|swipup|laksya|ananta)\b/i.test(source)) return false;
    if (asksDebitCardOnly && !/\b(?:debit[\s-]*cards?|rupay\s+classic|rupay\s+platinum|visa\s+gold|visa\s+platinum|royale\s+debit|royale\s+business)\b/i.test(source)) return false;
    if (/\bfloating\b/i.test(query) && !/\bfloating\b/i.test(chunk.text)) return false;
    if (asksComparison && (chunk.text.match(/\|/g)?.length ?? 0) >= 6 && !/\b(?:difference|unlike|whereas|compared?\s+to|fixed\s+vs)\b/i.test(chunk.text)) return false;
    return !feeTopic || Boolean(feePassage(chunk, feeTopic));
  });
  const hits = retrieveChunks(eligibleChunks, query, contextualFdDetail ? {} : ctx, eligibleChunks.length, contextualFdDetail);
  const top = hits[0];
  const minMatches = contextualFdDetail || (top && top.queryTokenCount >= 2) ? 2 : 1;
  if (!top || top.matches < minMatches || top.score < 1.8) {
    return transferUncovered(ctx, top?.score);
  }
  if (asksCreditCardOnly && /\b(?:lounge|airport|online\s+shopping|cashback)\b/i.test(query) && !/\b(?:lounge|airport|online\s+shopping)\b/i.test(top.chunk.text)) {
    return transferUncovered(ctx, top.score);
  }

  let bestHit = top;
  let excerpt: string | undefined;
  const queryNonCallable = /non-?\s*callable/i.test(query)
    ? true
    : /\bcallable\b/i.test(query)
      ? false
      : undefined;
  const nonCallableAsk = queryNonCallable ?? ctx.fdNonCallable === true;
  const approvedRateHits = tenure ? hits.filter((hit) => hit.chunk.isOfficial) : [];
  if (tenure && approvedRateHits.length) {
    const candidates: Array<{ hit: (typeof approvedRateHits)[number]; candidate: string; rate: number }> = [];
    for (const hit of approvedRateHits) {
      const candidate = fdRateExcerpt(hit.chunk, tenure, ctx.customerSegment === 'senior_citizen', ctx.fdAmount, nonCallableAsk);
      if (!candidate) continue;
      candidates.push({ hit, candidate, rate: Number(candidate.match(/(\d+(?:\.\d+)?)\s*%/)?.[1]) });
    }
    const distinctRates = new Set(candidates.map((c) => c.rate));
    if (distinctRates.size > 1) {
      // B3: flag conflicting sources instead of guessing either rate.
      const first = candidates[0]!.hit.chunk;
      return {
        ...transferUncovered(ctx, top.score),
        why: {
          document: candidates.map((c) => c.hit.chunk.docTitle).join(' vs '),
          asOf: first.asOf,
          passage: candidates.map((c) => `${c.hit.chunk.id}: ${c.candidate}`).join(' | '),
          conditions: { tenure, segment: ctx.customerSegment, amount: ctx.fdAmount, nonCallable: nonCallableAsk },
          conflicts: candidates.map((c) => c.hit.chunk.id),
        },
      };
    }
    if (candidates.length) {
      bestHit = candidates[0]!.hit;
      excerpt = candidates[0]!.candidate;
    }
    if (!excerpt) return transferUncovered(ctx, top.score);
  }
  const best = bestHit.chunk;
  const citation = best.sourceUrl
    ? `${best.id} (${best.sourceUrl}, fetched ${best.fetchedAt ?? 'unknown'})`
    : best.id;

  // Critical honesty rule: if caller asks for an exact numeric rate (e.g. "1 year senior citizen FD")
  // and ONLY the synthetic placeholder KB is loaded (no official Rates at a Glance PDF imported),
  // NEVER invent a rate — state clearly that the official rate sheet isn't loaded yet and offer transfer!
  const profileNoteEn = best.profileDependent ? ' Final terms depend on your profile.' : '';
  const profileNoteHi = best.profileDependent ? ' Final shartein aur eligibility aapki profile par depend karti hain.' : '';
  if (ctx.product === 'fd' && asksExactRate && ctx.tenure && !best.isOfficial) {
    const en = `As of ${best.asOf}, exact FD rates for ${ctx.tenure}${ctx.customerSegment === 'senior_citizen' ? ' (senior citizen)' : ''} require the official Rates at a Glance PDF, which is not loaded in this workspace yet. I will not invent a rate — I can connect you to the deposits team for the exact figure.${profileNoteEn}`;
    const hi = `${best.asOf} ki rate sheet (${best.docTitle}) abhi is workspace mein load nahi hui hai, isliye main ${ctx.tenure}${ctx.customerSegment === 'senior_citizen' ? ' senior citizen' : ''} FD ka exact interest rate invent nahi karunga. Exact rate ke liye main aapko deposits team se jod sakta hoon.${profileNoteHi}`;
    return {
      answered: true,
      needsTransfer: true,
      transferDept: 'deposits',
      chunk: best,
      score: bestHit.score,
      why: {
        document: best.docTitle,
        asOf: best.asOf,
        passage: excerpt ?? best.text.slice(0, 280),
        conditions: { tenure: ctx.tenure, segment: ctx.customerSegment, amount: ctx.fdAmount, nonCallable: nonCallableAsk },
      },
      citation,
      asOf: best.asOf,
      speak: { en, hi },
      validation: { ok: true, ungroundedNumbers: [] },
      updatedContext: ctx,
    };
  }

  const passage = excerpt ?? (feeTopic && feePassage(best, feeTopic)) ?? best.text;
  const en = `As per ${best.docTitle} (${best.asOf}): ${passage}${profileNoteEn}`;
  const hi = `${best.asOf} ke ${best.docTitle} ke hisaab se: ${passage}${profileNoteHi}`;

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

  // Cycle 23: generalised conflict flagging beyond FD tenure tables. When two
  // or more official sources each state exactly one (unambiguous) percentage
  // for this query and the values disagree, flag the conflict and transfer —
  // never speak one side's rate as settled. Multi-slab tables (many %s in one
  // chunk) are exempt: FD tenure handling above covers those; other slab
  // answers keep their grounded single-chunk citation.
  if (!tenure) {
    const singleRateSources: Array<{ hit: (typeof hits)[number]; rate: number }> = [];
    for (const hit of hits) {
      // Cycle 24: only same-category official sources can conflict with the
      // chosen answer — an unrelated product's rate (e.g. home-loan %) that
      // merely shares a query token is not a competing savings/FD rate.
      if (!hit.chunk.isOfficial || hit.score <= 0 || hit.chunk.category !== best.category) continue;
      const pcts = [...new Set([...hit.chunk.text.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1])))];
      if (pcts.length === 1) singleRateSources.push({ hit, rate: pcts[0]! });
    }
    const distinct = new Set(singleRateSources.map((x) => x.rate));
    if (distinct.size > 1) {
      return {
        ...transferUncovered(ctx, top.score),
        why: {
          document: singleRateSources.map((x) => x.hit.chunk.docTitle).join(' vs '),
          asOf: singleRateSources[0]!.hit.chunk.asOf,
          passage: singleRateSources.map((x) => `${x.hit.chunk.id}: ${x.rate}%`).join(' | '),
          conditions: { segment: ctx.customerSegment, amount: ctx.fdAmount, nonCallable: nonCallableAsk },
          conflicts: singleRateSources.map((x) => x.hit.chunk.id),
        },
      };
    }
  }

  return {
    answered: true,
    chunk: best,
    score: bestHit.score,
    why: {
      document: best.docTitle,
      asOf: best.asOf,
      passage,
      conditions: { tenure, segment: ctx.customerSegment, amount: ctx.fdAmount, nonCallable: nonCallableAsk },
    },
    citation,
    asOf: best.asOf,
    transferDept,
    speak: { en, hi },
    validation,
    updatedContext: ctx,
  };
}
