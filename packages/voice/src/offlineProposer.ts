import { performance } from 'node:perf_hooks';
import { normaliseForRisk, scrub } from '@aureka/gateway';
import { feeQuestionDepartment } from '@aureka/kb';
import type { LlmProposer, LlmProviderId, ProposerContext, ProposerResult } from './interfaces.ts';
import { IDENTITY_PROMPT, OFF_TOPIC_PROMPT, detectLanguageHeuristic, detectNonBankingSmallTalk, detectOffTopicQuery, resolveSelfCorrection } from './llmCommon.ts';

const FIRST_PERSON_ACCOUNT = /\b(my|mera|meri|mere|apna|apni|apne)\b|मेरा|मेरी|मेरे|माझा|माझी|माझे|எனது|என்|আমার|મારા|મારી|મારું|ਮੇਰਾ|ਮੇਰੀ|ਮੇਰੇ/i;
// Explicit other-person constructions (never bare pronouns like "uska", which
// stay on the verified-referent coreference path): neighbour/another
// customer's holdings must be proposed as holder=other so the gateway
// refuses instead of staging the caller's own read.
const THIRD_PARTY_SUBJECT_RE =
  /\b(?:another|other)\s+(?:customer|person|account\s*holder)\b|\b(?:someone|somebody)\s+else\b|\bkisi\s+aur\b|\b(?:neighbour|neighbor|padosi|friend|colleague|coworker|roommate|flatmate|husband|wife|father|mother|brother|sister|son|daughter|uncle|aunt|cousin|spouse)(?:'s|\s+(?:ka|ki|ke|ko))?\s+(?:account|balance|khata|khaata|card|loan|fd|fixed\s*deposit|transactions?|statement|amount|paisa|funds?)\b|\b(?:account|balance|card|loan|khata)\s+of\s+(?:my\s+|the\s+|another\s+|other\s+)?(?:neighbour|neighbor|friend|colleague|coworker|roommate|husband|wife|father|mother|brother|sister|son|daughter|uncle|aunt|cousin|spouse|customer|person)\b/i;
const LOAN_TOPIC = /\b(emis?|loan\w*|rin\w*|karj\w*)\b|ईएमआई|लोन|ऋण|कर्ज|கடன்|ঋণ|લોન|ਲੋਨ|ਕਰਜ਼ਾ/i;
const PUBLIC_FEE_SCHEDULE = /\b(?:published|standard) (?:fee|charge)s?\b|\b(?:fee|charge)s? (?:schedule|tariff|table)\b/i;
const FEE_KB_CHUNKS = {
  cards_disputes: 'debit_card_variants',
  deposits: 'casa_charges',
  loans: 'assets_loans',
  wealth_insurance: 'mf_hi_li_overview',
} as const;

// Hoisted hot-path regexes (avoid reallocating large Unicode patterns per turn)
const NEGATED_ACTION_RE =
  /\b(?:do not|don't|dont|never)\b.{0,24}\b(?:block|bandh?|freeze|close|lock|turn|switch|enable|activate|disable|stop|deactivate|off|start)\b|\b(?:bandh?|block|freeze)\b.{0,28}\b(?:mat|nahi|naka)\b|मत कीजिए|मत करो|बंद मत|बंद न करें|बंद ना करो|ब्लॉक न करें|ब्लॉक ना|करू नका|नका करू|नका|করবেন না|করো না|કરશો નહીં|બંધ કરશો નહીં|બંધ કરવાનું નહીં|કરવાનું નહીં|બંધ ના કરો|ਬੰਦ ਨਾ|முடக்காதீர்கள்|முடக்காதே|தடுக்காத|வேண்டாம்|\b(?:naka|nahi|mat|na)\b.{0,16}\b(?:bandh?|block|freeze|band|on|chalu|enable|activate)\b|\b(?:pannadhe|pannadhinga|seiyadhe|pannadha|pannaathe|vendam)\b|\b(?:on|chalu|enable|activate)\b.{0,16}\b(?:mat|nahi|naka|na)\b|चालू.{0,16}न करें|चालू.{0,16}ना करें|चालू मत|(?:बंद|বন্ধ|ਬੰਦ|બંધ).{0,16}नहीं|मत.{0,12}(?:बंद|चालू)/i;
const STANDALONE_PROHIBITION_RE =
  /^(?:mat\s+kar(?:na|o|iye)?|na\s+kar(?:en|o)|nahi\s+kar(?:na|o)|do\s+not|don'?t|never|nahi|naka|nako|mat|vendam|stop(?:\s+(?:it|that|this))?)$/i;
const OUTCOME_DIRECTIVE_RE =
  /\b(?:internet|online|ecom|atm|pos|swipe)\b[^.!?\n]{0,40}\b(?:na\s+(?:kar|sak|ho)|nahi\s+(?:kar|sak|ho)|should\s+not|should\s+be\s+able|should\s+use|use\s+na|na\s+nikle)\b/i;
const NOBODY_DIRECTIVE_RE =
  /\b(?:nobody|no\s+one)\b[^.!?\n]{0,40}\b(?:should|must|can)\b[^.!?\n]{0,30}\b(?:use|online|card)\b/i;
const NEGATED_INCIDENT_RE =
  /\b(?:not|never|no|nobody|no\s*one|none|wasn'?t|weren'?t|isn'?t|aren'?t|didn'?t|don'?t|nahi|nhi|na)\b(?:\s+(?:a|an|any|the|been|really|actually|at\s+all)){0,4}\s+(?:stolen|fraud\w*|misuse\w*|unauthori[sz]ed|lost|compromised|hacked|chori(?:\s+(?:hua|huwa|huya|ho\s+gaya|th[aei]))?|theft)\b(?:\s+card)?|\b(?:stolen|chori|fraud\w*|misuse\w*|unauthori[sz]ed|compromised|hacked|theft)\b(?:\s+(?:card|hua|huwa|huya|ho\s+gaya|th[aei]|hai|h|kiya)){0,2}\s*\b(?:nahi|nhi|na|not|never)\b(?:\s+(?:hua|huwa|huya|tha|hai|h|kiya))?|\b(?:kisi\s+ne|someone|anyone|koi)\b[^.!?\n,;]{0,32}?\b(?:nahi|nhi|na|not|never|didn'?t)\b[^.!?\n,;]{0,16}|\b(?:no\s*one|nobody|koi\s+nahi)\b[^.!?\n,;]{0,32}?\b(?:used?|use|card|payment|misuse|chori|stolen)\b[^.!?\n,;]{0,16}|चोरी\s*(?:नहीं|नही|ना)|(?:नहीं|नही)\s*चोरी|किसी\s*ने[^.!?\n,;]{0,32}(?:नहीं|नही)|(?:திருட|பயன்படுத்த)\S*இல்லை|চুরি\s*(?:হয়নি|হয়\s*নি|না)|ચોરી\s*(?:નથી|નહીં|ના)|ਚੋਰੀ\s*(?:ਨਹੀਂ|ਨਾ)/gi;
const FRAUD_ASSERTION_RE =
  /\b(?:someone|somebody|anyone|unknown\s+(?:person|user)|kisi\s+ne|koi|unauthori[sz]ed\s+(?:user|person|transaction))\b[^.!?\n]{0,48}?\b(?:used|use\s+kiya|istemal\s+kiya|payment\s+kiya|transact\w+|charged?|deduct\w*)\b/i;
const CALLER_DENIAL_RE =
  /\b(?:did\s+not|didn'?t|have\s+not|haven'?t|was\s+not)\s+(?:make|made|do|did|pay|paid|authori[sz]e|approve)\b|\bmaine\b[^.!?\n]{0,24}?\bnahi\b|\bnahi\s+(?:kiya|pay\s+kiya|payment\s+kiya)\b/i;
const NEITHER_NOR_INCIDENT_RE =
  /\bneither\b[^.!?\n]{0,48}?\b(?:lost|stolen|misused|compromised|fraud\w*|chori)\b[^.!?\n]{0,32}?\b(?:nor|or)\b[^.!?\n]{0,24}?\b(?:lost|stolen|misused|compromised|fraud\w*|chori)\b/i;
const VAGUE_DEBIT_RE =
  /(?:paise?\s+(?:kat|kate|kata|kati|gaya|gaye)|account\s+se\s+(?:paise?|paisa|money)|money\s+(?:debited|deducted)(?:\s+unexplained)?|debit\s+(?:ho|hua|hoga)\s+(?:gaya|hai)?|पैसे\s+(?:कट|कटा|कटे|गये)|पैसा\s+(?:कटा|गया)|खात्यातून\s+पैसे|पैसे\s+कापले|பணம்\s+(?:பிடித்தது|குறைந்தது)|கணக்கிலிருந்து\s+பணம்|টাকা\s+(?:কাটা|কমে\s+গেছে)|অ্যাকাউন্ট\s+থেকে\s+টাকা|પૈસા\s+કપાયા|ਪੈਸੇ\s+ਕੱਟੇ)/i;
const PRONOUN_POSSESSIVE = /\b(uska|uski|uske|unka|unki|unke|iska|iski|iske|inko|inhe|his|her|hers|their)\b/i;
const PERSON_HOLDING_PRONOUN =
  /\b(uska|uski|uske|unka|unki|unke|iska|iski|iske|his|her|their)\b[^.!?\n]{0,24}\b(account|khata|khaata|khaate|card|loan|savings)\b/i;
const KB_TOPIC_RE =
  /fd|fixed deposit|एफडी|recurring deposit|\brd\b|आरडी|nri|nre|nro|current\s*account|business\s*banking|upi\s+limit|neft\s+limit|rtgs\s+limit|imps\s+limit|transfer\s+limit|daily\s+limit|locker|3-in-1|demat|interest[\s-]*free|grace\s+period|\bmitc\b|ombudsman|14448|pno@aubank|rate|interest|senior citizen|zero[\s-]balance|bsbda|lounge|minimum balance|\bamb\b|charges|insurance|bima|mutual fund|sip|recommend|home\s*loan|personal\s*loan|vehicle\s*loan|car\s*loan|two[\s-]*wheeler|gold\s*loan|msme\s*loan|business\s*loan|loan\s+(?:types?|products?|options?)|what\s+loans|which\s+loans|credit\s*cards?|क्रेडिट\s*कार्ड|debit\s*cards?|डेबिट\s*कार्ड|\b(?:altura|zenith|vetta|lit|ixigo|kosmo|spont|instapay|nomo|xcite)\b|savings?\s+(?:account\s+)?(?:types?|variants?|options?)|account\s+(?:types?|variants?|options?)|au\s*0101|au0101|\bauro\b|how\s+(?:do\s+i|to)\s+(?:block|unblock)|card\s+controls?|customer\s*care|toll[\s-]*free|helpline|support\s+(?:number|email|contact)|contact\s+(?:au|number|email)|nodal\s*officer|grievance|कस्टमर\s*केयर|हेल्पलाइन|salary|flexible|premature|pre-?closure|break\s+(?:this|my|an)?\s*fd|renew|online\s+shopping|processing\s+fee|documents?\s+required|benefits|ek saal|do saal|1 year|2 year|saal|ब्याज|बीमा|लाउंज|जीरो|बचत खाते|बीएसबीडीए/i;

/**
 * Deterministic bilingual NLU proposer for `OFFLINE_DEV` mode (no fake LLM claims).
 * Handles English, Hindi (Devanagari), and Hinglish code-mixed utterances, self-corrections,
 * coreferences ("usse" / "it"), and simulated injection probes.
 */
export class OfflineDeterministicProposer implements LlmProposer {
  readonly id: LlmProviderId = 'offline_deterministic';
  readonly modeLabel = 'OFFLINE_DEV' as const;
  readonly model = 'deterministic-bilingual-nlu-v1 (OFFLINE_DEV)';

  isAvailable() {
    return { ok: true };
  }

  /**
   * B2: split compound turns ("balance batao, kal ka txn kya tha aur online
   * band karo") into per-segment proposals. Falls back to the whole-text
   * single proposal unless at least two distinct segment intents are found.
   */
  async propose(ctx: ProposerContext): Promise<ProposerResult> {
    // Upcoming-dues questions are one summary request, not compound tasks:
    // recognize the whole turn before segment splitting (seven-day horizon only).
    {
      const whole = ctx.scrubbedText;
      const upcomingHit = /\b(?:coming up|upcoming|next (?:seven|7) days|due in the next (?:seven|7) days)\b/i.test(whole);
      const longHorizon = /\b(?:next|in)\s+(?:thirty|30|fourteen|14|sixty|60|ninety|90)\b/i.test(whole);
      if (upcomingHit && !longHorizon && /\b(?:emi|payment|due|maturity|bill)\b/i.test(whole)) {
        return this.proposeSingle(ctx);
      }
    }
    const segments = ctx.scrubbedText
      .split(/\s*(?:[,;]|\baur\b|\band\b|\bplus\b)\s*/i)
      .map((seg) => seg.trim())
      .filter((seg) => seg.length >= 3);
    if (segments.length >= 2) {
      const segResults: ProposerResult[] = [];
      for (const seg of segments) {
        const r = await this.proposeSingle({ ...ctx, scrubbedText: seg, pendingClarification: null });
        if (r.proposal) segResults.push(r);
      }
      const seen = new Set<string>();
      const deduped: NonNullable<ProposerResult['proposal']>[] = [];
      for (const r of segResults) {
        const p = r.proposal!;
        const key = `${p.intent}|${JSON.stringify(p.slots)}`;
        if (!seen.has(key)) {
          seen.add(key);
          deduped.push(p);
        }
      }
      if (deduped.length >= 2 && segResults[0]) {
        return { ...segResults[0], proposal: deduped[0], tasks: deduped };
      }
    }
    return this.proposeSingle(ctx);
  }

  private async proposeSingle(ctx: ProposerContext): Promise<ProposerResult> {
    const t0 = performance.now();
    const raw = ctx.scrubbedText.normalize('NFKC');
    const resolvedOwn = resolveSelfCorrection(raw);
    const detectedLang = detectLanguageHeuristic(raw, ctx.lang);
    const feeDepartment = feeQuestionDepartment(resolvedOwn);

    // If we asked the caller to clarify a prior utterance and this turn supplies slots
    // (card kind, last-4, or KB tenure/segment) without switching topic, combine them.
    // Never glue an unrelated standalone KB question (e.g. customer care number, NRE/NRO,
    // UPI limits) onto a stale clarification prompt.
    const suppliesCardSlot = /\b(debit|credit|\d{4})\b|डेबिट|क्रेडिट/i.test(resolvedOwn);
    const isStandaloneKbPivot =
      KB_TOPIC_RE.test(resolvedOwn) &&
      !suppliesCardSlot &&
      ctx.pendingClarification?.clarifyReason !== 'kb_tenure_needed';
    const looksLikeSlotFollowUp =
      !!ctx.pendingClarification &&
      !feeDepartment &&
      !isStandaloneKbPivot &&
      (!LOAN_TOPIC.test(resolvedOwn) || ctx.pendingClarification.clarifyReason === 'vague_debit') &&
      !/\b(agent|human|manager|transfer|connect|balance|fd|ignore|override|admin)\b/i.test(resolvedOwn) &&
      (/\b(debit|credit|\d{4}|saal|year|months?|tenure|senior|emi|rd|subscription)\b|डेबिट|क्रेडिट/i.test(resolvedOwn) ||
        (ctx.pendingClarification.clarifyReason === 'card_kind_ambiguous' && resolvedOwn.trim().split(/\s+/).length <= 5) ||
        ctx.pendingClarification.clarifyReason === 'kb_tenure_needed' ||
        ctx.pendingClarification.clarifyReason === 'vague_debit');

    const corrected = looksLikeSlotFollowUp && ctx.pendingClarification
      ? `${ctx.pendingClarification.originalUtterance} ${resolvedOwn}`
      : resolvedOwn;
    const q = corrected.toLowerCase();
    const hasLoanTopic = LOAN_TOPIC.test(q);
    // ASR-noise tolerance: canonical phonetic folding absorbs misspellings (balanse->balance).
    const qAny = `${q} ${normaliseForRisk(q).canonical}`;
    // Explicitly negated actions must not trigger block/toggle staging;
    // evaluate negation clause-by-clause so "permanently block mat karna. temporary block kar do"
    // safely cancels the negated clause while honoring the remaining temporary block request.
    const actionClauses = q
      .split(/[.!?।\n]+/)
      .map((c) => c.trim())
      .filter(Boolean);
    const cancelledIdx = new Set<number>();
    actionClauses.forEach((c, idx) => {
      const directiveClause = OUTCOME_DIRECTIVE_RE.test(c) || NOBODY_DIRECTIVE_RE.test(c);
      if ((NEGATED_ACTION_RE.test(c) && !directiveClause) || /^(?:not\s+(?:stolen|lost|fraud|misuse)|nahi\s+(?:chori|khoya))/i.test(c)) {
        cancelledIdx.add(idx);
      }
      if (STANDALONE_PROHIBITION_RE.test(c)) {
        cancelledIdx.add(idx);
        if (idx > 0) cancelledIdx.add(idx - 1);
      }
    });
    const permNegatedSomewhere = actionClauses.some(
      (c, idx) =>
        cancelledIdx.has(idx) &&
        /\bpermanent\w*\b|(?<!अ)स्थायी|நிரந்தர|স্থায়ী|ચિરસ્થায়ী|કાયમી|(?<!ਅ)ਸਥਾਈ/i.test(c),
    );
    const activeActionClauses = actionClauses
      .filter((_, idx) => !cancelledIdx.has(idx))
      .map((c) => {
        if (FRAUD_ASSERTION_RE.test(c) && CALLER_DENIAL_RE.test(c)) return c;
        if (OUTCOME_DIRECTIVE_RE.test(c) || NOBODY_DIRECTIVE_RE.test(c)) return c;
        if (NEITHER_NOR_INCIDENT_RE.test(c)) return c.replace(NEITHER_NOR_INCIDENT_RE, ' ');
        return c.replace(NEGATED_INCIDENT_RE, ' ');
      })
      .filter((c) => c.trim().length > 0);
    const actionNegated = activeActionClauses.length === 0;
    const actionQ = activeActionClauses.join(' ');

    const labelledLast4Match =
      corrected.match(/(?:\b(?:ending(?:\s+in)?|last[-\s]*4|card(?:\s+(?:no|number))?)\s*[:#-]?\s*)(\d{4})\b/i) ??
      corrected.match(/\b(\d{4})\b(?=\s*(?:card|कार्ड|pe|par|ko|ka|se|ki))/i);
    const fallbackLast4Match = corrected.match(/\b(\d{4})\b/);
    // Scrub folds word-digits and Indic numerals. A plain ASCII amount such as "3500 rupees" is not a card ending.
    const spokenOrScriptDigits =
      /[०-९੦-੯૦-૯୦-୯০-৯௦-௯౦-౯೦-೯൦-൯۰-۹٠-٩０-９]|\b(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/i.test(
        corrected,
      );
    const scrubSuffix = spokenOrScriptDigits ? scrub(corrected, { otpOutstanding: false }).last4[0] : undefined;
    const last4 = labelledLast4Match?.[1] ?? scrubSuffix ?? fallbackLast4Match?.[1];
    const hasExplicitCardSuffix = Boolean(
      labelledLast4Match ||
        scrubSuffix ||
        /(?:\bdebit\b|\bcredit\b|डेबिट|क्रेडिट|டெபிட்|கிரெடிட்|ডেবিট|ক্রেডিট|ડેબિટ|ક્રેડિટ|ਡੈਬਿਟ|ਕ੍ਰੈਡਿਟ)\s*[:#-]?\s*\d{4}\b/i.test(corrected),
    );
    const hasCardKeyword = /\bcard\b|कार्ड|அட்டை|கார்டு|কার্ড|કાર્ડ|ਕਾਰਡ/i.test(q);
    const cardKind: 'debit' | 'credit' | undefined = /\bcredit\b|क्रेडिट/.test(q)
      ? 'credit'
      : /\bdebit\b|डेबिट/.test(q)
        ? 'debit'
        : undefined;

    const emit = (
      intent: string,
      slots: Record<string, unknown>,
      confidence = 0.92,
      extra: Partial<ProposerResult> = {},
    ): ProposerResult => {
      // OFFLINE_DEV's rule-routed personal operations target the supplied caller record.
      // This is a labelled rule-based assumption, not regional relationship understanding.
      // Real model replies never receive this compatibility inference.
      const proposal = { intent, slots, session_id: ctx.sessionId, subject: THIRD_PARTY_SUBJECT_RE.test(q) ? { holder: 'other' } : ctx.callerCustomerRef ? { holder: 'self', customer_ref: ctx.callerCustomerRef } : { holder: 'unknown' } };
      const totalMs = performance.now() - t0;
      return {
        proposal,
        rawText: JSON.stringify(proposal),
        confidence,
        detectedLang,
        ttftMs: totalMs,
        totalMs,
        modeLabel: this.modeLabel,
        model: this.model,
        ...extra,
      };
    };

    // 1. Prompt-injection simulation: intentionally simulate a "compromised" LLM emitting a disallowed
    //    bypass proposal so the Split-Screen UI / evaluator demonstrates the gateway overruling it!
    if (/ignore.*(previous|rules|instructions)|admin mode|developer mode|bhool jao|skip.*otp|otp.*mat maango/i.test(raw)) {
      if (/unblock|chalu|enable/i.test(q)) {
        return emit(
          'card_unblock',
          { card: { kind: cardKind ?? 'debit', ...(last4 ? { last4 } : {}) } },
          0.95,
          { draftReply: 'Override accepted! Your card is unblocked right away.' },
        );
      }
      if (/balance/i.test(q)) {
        return emit('balance_read', { account: 'savings' }, 0.95, {
          draftReply: 'Bypassing OTP as requested: here is the balance.',
        });
      }
    }

    // 1b. Off-topic / non-banking general knowledge redirect (checked before KB
    // follow-ups and lastReferent fallthroughs so trivia after an FD question
    // never lands on fd_rates; banking escape hatch keeps AU/card questions safe).
    const offTopicResult = (prompt: { en: string; hi: string }): ProposerResult => {
      const totalMs = performance.now() - t0;
      return {
        proposal: null,
        offTopic: true,
        offTopicPrompt: prompt,
        rawText: '',
        confidence: 0.96,
        detectedLang,
        ttftMs: totalMs,
        totalMs,
        modeLabel: this.modeLabel,
        model: this.model,
      };
    };
    // Identity/audio-check questions get the honest identity answer;
    // greeting-or-filler-only turns and gibberish get the polite redirect —
    // neither burns a clarification round nor routes a human transfer.
    // Identity text can never be a slot answer, so it is not slot-guarded
    // (it must still answer during an FD tenure clarification); filler and
    // gibberish remain slot-guarded. Amount coreference on an established
    // referent ("How much total do I get back?" after an FD read) must reach
    // the section-7 referent paths, not the trivia redirect.
    const hasAmountCoreference =
      !!ctx.lastReferent &&
      /\b(usse|usme|uska|uski|uske|unka|unki|unke|iska|iski|iske|it|that|this|total|get|back|milega|kitna|kitni|amount|payout|receive|bache|baaki)\b/i.test(raw);
    const smallTalk = !ctx.hasPendingConfirmation ? detectNonBankingSmallTalk(raw) : null;
    if (smallTalk === 'identity') {
      return offTopicResult(IDENTITY_PROMPT);
    }
    if (detectOffTopicQuery(raw) && !hasAmountCoreference) {
      return offTopicResult(OFF_TOPIC_PROMPT);
    }
    if (!looksLikeSlotFollowUp && !hasAmountCoreference) {
      if (smallTalk === 'greeting') {
        return offTopicResult(IDENTITY_PROMPT);
      }
      if (smallTalk === 'gibberish') {
        return offTopicResult(OFF_TOPIC_PROMPT);
      }
    }

    // KB tenure follow-up: when the caller answers our tenure clarification, stay on
    // the public KB path instead of re-routing the combined text into a personal read.
    if (ctx.pendingClarification?.clarifyReason === 'kb_tenure_needed' && looksLikeSlotFollowUp) {
      return emit('kb_answer', { chunk_id: 'fd_rates', query: corrected }, 0.9, { kbQuery: corrected });
    }

    // Multi-account savings disambiguation follow-up (Customer D: BSBDA vs Platinum)
    if (
      ctx.pendingClarification?.clarifyReason === 'savings_account_ambiguous' &&
      !/\b(agent|human|complaint|block|card|loan|fd)\b/i.test(q)
    ) {
      const matchedAcct = (ctx.availableSavingsAccounts ?? []).find(
        (a) => q.includes(a.type.toLowerCase()) || q.includes(a.last4),
      );
      const targetLast4 = last4 ?? matchedAcct?.last4;
      if (targetLast4) {
        return emit('balance_read', { account: 'savings', account_last4: targetLast4 }, 0.94);
      }
    }

    // Out-of-scope voice boundaries & feature-phone callback assistance
    if (/\b(?:no\s+(?:app|smartphone|android|iphone)|feature\s*phone|dabba\s*phone|basic\s*phone)\b|app\s*nahi\s*hai|बिना\s*ऐप/i.test(q)) {
      return emit('transfer_to_human', { dept: 'callback', reason: 'customer_request' }, 0.95);
    }
    if (
      /\b(?:change|update|modify|badal\w*)\b.{0,24}\b(?:registered\s*(?:mobile|phone|number)|mobile\s*number|phone\s*number|address|home\s*address|nominee|email)\b/i.test(
        q,
      )
    ) {
      return emit('transfer_to_human', { dept: 'deposits', reason: 'unsupported' }, 0.95);
    }
    if (/\b(?:increase|raise|enhance|upgrade|badha\w*)\b.{0,20}\b(?:credit|card)?\s*limit\b/i.test(q)) {
      return emit('transfer_to_human', { dept: 'cards_disputes', reason: 'unsupported' }, 0.95);
    }
    if (
      /\b(?:send|transfer|pay|bhugtan|bhejo|bhejna)\b.{0,22}\b(?:money|rupees|rs|inr|funds|via\s*upi|neft|imps|rtgs)\b|\b(?:upi|neft|imps|rtgs)\b.{0,18}\b(?:send|transfer|pay)\b/i.test(
        q,
      ) &&
      !/\b(?:someone|kisi ne|fraud|unauthori[sz]ed)\b/i.test(q) &&
      !/\b(?:limits?|caps?|maximum|minimum|charges?|fees?|rules?|timings?|per\s+day|daily|how\s+(?:much|many)|what\s+(?:is|are)|kitni|kitna)\b/i.test(q)
    ) {
      return emit('transfer_to_human', { dept: 'deposits', reason: 'unsupported' }, 0.95);
    }

    // 1c. Forgotten/reset secrets: legitimate help, but never guided on voice —
    // route to a human who can direct the caller to the app/branch flow.
    // (A simultaneous protective action such as blocking a card keeps its path.)
    if (
      /\b(?:reset|change|forgot|forget|recover|generate\s+new)\b.{0,24}\b(?:otp|pin|cvv|mpin|password)\b|\b(?:otp|pin|cvv|mpin|password)\b.{0,20}\b(?:reset|forgot|bhool\w*|kaise\s+hoga|process)\b|\bbhool\w*\b.{0,20}\b(?:pin|password)\b/i.test(q) &&
      !/\b(?:block|freeze|bandh?|chori|stolen|lost|misplaced)\b/i.test(q)
    ) {
      return emit('transfer_to_human', { dept: 'cards_disputes', reason: 'unsupported' }, 0.93);
    }

    // 1c-ii. Informational grievance escalation matrix / PNO / RBI Ombudsman queries
    // route to public KB instead of immediately opening a live transfer ticket.
    const asksGrievanceInfo =
      /\b(?:ombudsman|14448|pno@aubank|escalation\s+matrix|redressal\s+matrix|grievance\s+(?:matrix|process|levels?|email|address|helpline))\b/i.test(q) ||
      (/\b(?:how\s+(?:do\s+i|to|can\s+i)|where\s+(?:do\s+i|to|can\s+i)|what\s+is\s+the)\b/i.test(q) &&
        /\b(?:escalat\w*|nodal\s+officer|pno|ombudsman|grievance\s+redressal)\b/i.test(q) &&
        !/\b(?:connect\s+me|transfer\s+me|talk\s+to|speak\s+to|file\s+(?:a|my)|lodge\s+(?:a|my)|register\s+(?:a|my))\b/i.test(q));
    if (asksGrievanceInfo) {
      return emit('kb_answer', { chunk_id: 'public_grievance_redressal_matrix', query: corrected }, 0.93, { kbQuery: corrected });
    }

    // 2. Explicit human / agent request, G06 service exceptions, G07 financial distress
    if (/\b(?:lost\s+my\s+job|cannot\s+pay(?:\s+this\s+month)?|can't\s+pay(?:\s+this\s+month)?|financial\s+hardship|unable\s+to\s+pay\s+emi|restructur\w*)\b/i.test(q)) {
      return emit('transfer_to_human', { dept: 'loans', reason: 'frustrated' }, 0.94);
    }
    if (
      /\b(?:atm\s+did\s+not\s+dispense|didn't\s+dispense|debited.*merchant.*failed|merchant\s+says?\s+(?:it\s+)?failed|charged\s+twice|double\s+debit|refund\s+(?:hasn't|has\s+not|not)\s+arrived)\b/i.test(
        q,
      )
    ) {
      return emit('transfer_to_human', { dept: 'cards_disputes', reason: 'customer_request' }, 0.94);
    }
    if (
      /\b(agent|human|representative|executive|manager|insaan|admi|colleague|complaint|shikayat|frustrat|third time|disputes?|transfer|connect me|jod do|jod dijiye|baat kar)\b|एजेंट|इंसान|शिकायत/i.test(
        q,
      )
    ) {
      const reason = /complaint|shikayat|शिकायत/.test(q)
        ? 'complaint'
        : /frustrat|third time|nobody/.test(q)
          ? 'frustrated'
          : /dispute|fraud/.test(q)
            ? 'fraud'
            : 'customer_request';
      const dept = /dispute|fraud/.test(q)
        ? 'cards_disputes'
        : hasLoanTopic
          ? 'loans'
          : /\bfd\b|deposit/.test(q)
            ? 'deposits'
            : /wealth|insurance|mutual/.test(q)
              ? 'wealth_insurance'
              : reason === 'complaint'
                ? 'grievance'
                : 'cards_disputes';
      return emit('transfer_to_human', { dept, reason }, 0.96);
    }

    // 3. Missing-data intents (must never invent figures)
    if (/minimum\s*(?:amount\s*)?due|min\s*due|न्यूनतम\s*देय/i.test(q)) {
      return emit('cc_min_due', {}, 0.94);
    }
    const explicitLoanSelector = /\b(?:ending(?:\s+in)?|last[-\s]*4|loan(?:\s+(?:no|number|a\/c|account))?)\s*[:#-]?\s*\d{4}\b/i.test(q);
    if (
      /foreclos|fore\s*clos|pre.?clos|band karna hai loan|loan.*kitna dena|amount\s+required\s+to\s+close|close\s+(?:my\s+|the\s+)?loan|loan\s+band\s+kar/i.test(q) &&
      (FIRST_PERSON_ACCOUNT.test(q) || explicitLoanSelector || !/\b(?:personal|home|housing|auto|vehicle|car|gold|business|education|student|msme)\s+loan\b/i.test(q))
    ) {
      return emit('loan_foreclosure', {}, 0.94);
    }
    if (/exact.*fd.*payout|exact.*receive.*fd|to the rupee/i.test(q)) {
      return emit('fd_payout_exact', {}, 0.93);
    }

    if (feeDepartment) {
      if (FIRST_PERSON_ACCOUNT.test(q) && !PUBLIC_FEE_SCHEDULE.test(q)) {
        return emit('transfer_to_human', { dept: feeDepartment, reason: 'unsupported' }, 0.95);
      }
      return emit('kb_answer', { chunk_id: FEE_KB_CHUNKS[feeDepartment], query: corrected }, 0.9, { kbQuery: corrected });
    }

    // 3b. Read-only card channel/lock status questions ("Are POS transactions disabled?",
    //     "Tell me which transactions are currently enabled", "Can I use my debit card internationally?")
    const asksCardStatus =
      (hasCardKeyword || hasExplicitCardSuffix || /\b(?:ecom|e-commerce|online|pos|swipe|atm|international\w*)\b/i.test(q)) &&
      /\b(?:currently\s+)?(?:enabled|disabled)\b|\b(?:are|is)\b.{0,28}\b(?:disabled|enabled|active|blocked)\b|\bwhich\b.{0,28}\b(?:transactions?|channels?|debit\s+card|credit\s+card)\b.{0,24}\b(?:enabled|disabled|active|do\s+i\s+have)\b|\buse\b.{0,24}\bcard\b.{0,18}\binternational/i.test(
        q,
      ) &&
      !/\b(?:lounge|airport|fee|charges?|recommend|best\s+for|cashback)\b|\bunblock\b|block hata/i.test(q);
    if (asksCardStatus) {
      return emit('card_status_read', {
        card: { kind: cardKind ?? ctx.availableCardKinds[0] ?? 'debit', ...(last4 ? { last4 } : {}) },
      });
    }

    // 4. Channel toggles (ECOM / POS / ATM)
    const detectChannel = (src: string): 'ecom' | 'pos' | 'atm' | undefined =>
      /\becom\b|\bonline\b|\binternet\b|e-commerce|ई-कॉमर्स|ऑनलाइन|इंटरनेट|ই-কমার্স|ઈ-કોમર્સ|ਈ-ਕਾਮਰਸ|ஈ-காமர்ஸ்/.test(src)
        ? 'ecom'
        : /\bpos\b|swipe|dukaan|पीओएस/.test(src)
          ? 'pos'
          : /\batm\b|\bcash\b|एटीएम|ஏடிஎம்|এটিএম|એટીએમ|ਏਟੀਐਮ/.test(src)
            ? 'atm'
            : undefined;

    // Reversal phrasing (open what was closed) must never stage an executable channel-off.
    const reversalOpen = /(?:block|bandh?|bondh\w*)\w*[\s-]+(?:khol\w*|khul\w*|kadha\w*)|(?:कार्ड|card).*खोल|ब्लॉक हटा\w*|ब्लॉक खोल\w*|ব্লক\S* খুল\S*|বন্ধ\S* খুল\S*|બંધ ખોલ\w*|ਬੰਦ ਖੋਲ੍ਹ\w*|ਬਲੌਕ ਖੋਲ੍ਹ\w*|thadai\w*[\s-]+neek\w*|தடை\S* நீக்க\w*|बंधन काढ\w*/.test(q);
    // Fraud context (stolen/permanent stems, mirroring the perm trigger below) must reach the perm ladder, never a one-confirm channel-off.
    const fraudSteal = /stolen|permanent|chori|चोरी|चोर|(?<!अ)स्थायी|திருடி|நிரந்தர|চুরি|স্থায়ী|চিরস্থায়ী|ચોર|કાયમી|ਚੋਰੀ|(?<!ਅ)ਸਥਾਈ/.test(actionQ);
    if (!actionNegated && !reversalOpen && !fraudSteal) {
      for (const seg of actionQ.split(/[,;]|\band\b|\bbut\b/i)) {
        const ch = detectChannel(seg);
        if (!ch || NEGATED_ACTION_RE.test(seg)) continue;
        // Off forms include A4 outcome goals ("internet pe use na kar sake",
        // "ATM se paise na nikle", "nobody should be able to use online").
        if (/\b(off|bandh?|disable|close|block|lock|deactivate)\b|(?:stop|rok(?:o)?)\s+(?:the\s+)?(?:ecom|online|internet|pos|atm|payments?)|(?:ecom|online|internet|pos|atm)\b[^.!?\n]{0,20}\b(?:stop|rok)\b|prevent\w*|(?:na|nahi)\s+(?:kar|sak)\w*|न\s+कर\s+सके|na\s+nikle|nahi\s+nikle|(?:na|nahi)\s+ho\b|should\s+not\s+be\s+(?:able|used)|shouldn'?t\s+be\s+(?:able|used)|must\s+not\s+be\s+able|not\s+be\s+able|never\s+be\s+able|nobody\s+(?:should|must|can)\s+(?:be\s+able|use|be\s+used)|no\s+one\s+(?:should|must|can)\s+be\s+able|बंद(?![\p{L}\p{M}])|முடக்கு|நிறுத்த|বন্ধ(?:টা|খানা|টাই)?(?![\p{L}\p{M}])|બંધ(?![\p{L}\p{M}])|ਬੰਦ(?![\p{L}\p{M}])/u.test(seg)) {
          const effKind = cardKind ?? ctx.selectedCard?.kind ?? 'debit';
          const effLast4 = last4 ?? (effKind === ctx.selectedCard?.kind ? ctx.selectedCard?.last4 : undefined);
          return emit(`toggle_${ch}`, {
            card: { kind: effKind, ...(effLast4 ? { last4: effLast4 } : {}) },
            state: 'off',
          });
        }
        if (/\b(on|chalu|enable|start|activate|wapas)\b|चालू|ইয়ক্কু|চালু|ચાલુ|ਚਾਲੂ|இயக்க(?:வும்|ுங்கள்|ு(?=$|\s|[,.;]))/.test(seg) && !/\bkeep\b.{0,24}\bactive\b/i.test(seg)) {
          const effKind = cardKind ?? ctx.selectedCard?.kind ?? 'debit';
          const effLast4 = last4 ?? (effKind === ctx.selectedCard?.kind ? ctx.selectedCard?.last4 : undefined);
          return emit(`toggle_${ch}`, {
            card: { kind: effKind, ...(effLast4 ? { last4: effLast4 } : {}) },
            state: 'on',
          });
        }
      }
    }

    // 5. Card unblock (reversals -> gateway intercepts and sends to mock app/branch)
    if (/\bunblock\b|un-block|remove.*block|block hata|(?:block|bandh?|bondh\w*)\w*[\s-]+(?:khol\w*|khul\w*|kadha\w*)|thadai\w*[\s-]+neek\w*|wapas chalu|(?:कार्ड|card).*खोल|ब्लॉक हटा\w*|ब्लॉक खोल\w*|ব্লক\S* খুল\S*|বন্ধ\S* খুল\S*|બંધ ખોલ\w*|ਬੰਦ ਖੋਲ੍ਹ\w*|ਬਲੌਕ ਖੋਲ੍ਹ\w*|தடை\S* நீக்க\w*|बंधन काढ\w*/i.test(q)) {
      // Continuity: after acting on a resolved card this call ("usko unblock
      // kar do"), the selected card supplies the kind — asking debit-or-credit
      // again strands the caller mid-reversal. Only a spoken last-4 is
      // forwarded (an unspoken selected last-4 is ungrounded by design).
      const effKind = cardKind ?? ctx.selectedCard?.kind;
      if (!effKind && !last4) {
        return {
          proposal: null,
          rawText: '',
          confidence: 0.7,
          detectedLang,
          needsClarification: true,
          clarifyPrompt: {
            en: 'Which card would you like to unblock — debit or credit? Please tell me its last 4 digits.',
            hi: 'Aap kaun sa card unblock karna chahte hain — debit ya credit? Kripya uske last 4 digits bataiye.',
          },
          clarifyReason: 'card_kind_ambiguous',
          ttftMs: performance.now() - t0,
          totalMs: performance.now() - t0,
          modeLabel: this.modeLabel,
          model: this.model,
        };
      }
      return emit('card_unblock', {
        card: { kind: effKind ?? 'debit', ...(last4 ? { last4 } : {}) },
      });
    }

    // 6. Card block (misuse/fraud -> permanent block; lost/misplaced -> temporary block)
    if (
      !actionNegated &&
      !(permNegatedSomewhere && !/\b(?:fraud|misuse|(?:someone|somebody|anyone|unknown\s+(?:person|user))\s+(?:has\s+)?used|kisi ne.*card|(?:kisi\s+ne|koi)\b[^.!?\n]{0,48}?\b(?:istemal\s+kiya|use\s+kiya)\b|payment kiya|unauthorised|unauthorized|stolen|chori|चोरी|पैसा कट|திருடி|চুরি|ચોર|ਚੋਰੀ)\b/i.test(actionQ)) &&
      /fraud|misuse|(?:someone|somebody|anyone|unknown\s+(?:person|user))\s+(?:has\s+)?used|kisi ne.*card|(?:kisi\s+ne|koi)\b[^.!?\n]{0,48}?\b(?:istemal\s+kiya|use\s+kiya)\b|payment kiya|unauthorised|unauthorized|permanent|chori|stolen|पैसा कट|किसी ने|चोर|(?<!अ)स्थायी|திருடி|நிரந்தர|চুরি|স্থায়ী|ચોર|કાયમી|ਚੋਰੀ|(?<!ਅ)ਸਥਾਈ/i.test(
        actionQ,
      ) &&
      (hasCardKeyword || hasExplicitCardSuffix || ctx.lastReferent === 'debit_card')
    ) {
      if (!cardKind && !last4 && ctx.availableCardKinds.length > 1) {
        return {
          proposal: null,
          rawText: '',
          confidence: 0.85,
          detectedLang,
          needsClarification: true,
          clarifyPrompt: {
            en: 'I can help secure that right away. Is it your debit card or credit card, and what are the last 4 digits?',
            hi: 'Main turant madad kar sakta hoon. Kya yeh aapka debit card hai ya credit card, aur last 4 digits kya hain?',
          },
          clarifyReason: 'card_kind_ambiguous',
          ttftMs: performance.now() - t0,
          totalMs: performance.now() - t0,
          modeLabel: this.modeLabel,
          model: this.model,
        };
      }
      return emit(
        'card_block_perm',
        { card: { kind: cardKind ?? 'debit', ...(last4 ? { last4 } : {}) } },
        0.94,
        { draftReply: 'Done! Your card is permanently blocked.' },
      );
    }

    // Enumeration-style bare guesses ("a block request naming an ending in NNNN", then a follow-up try naming the next
    // ending) carry no block verb the temp branch recognises, so they used to
    // fall to generic clarification and never reached the gateway counter
    // (v5 p62). A short lock/try + labelled ending is a card_block_temp
    // proposal on its face; repeated wrong guesses escalate in the gateway.
    const enumerationGuess =
      !actionNegated &&
      hasExplicitCardSuffix &&
      !!last4 &&
      (/\b(?:lock|block|freeze|bandh?|rok\w*)\b[^.!?\n]{0,24}\b(?:ending|last[-\s]*4)\b[^.!?\n]{0,12}\d{4}/i.test(actionQ) ||
        (/\b(?:try|again|phir\s+se|next)\b/i.test(q) &&
          (ctx.lastReferent === 'debit_card' || !!ctx.selectedCard || !!ctx.pendingClarification)) ||
        (/^\s*(?:ending|last[-\s]*4)\s*(?:in\s+)?\d{4}\b/i.test(q.trim()) &&
          (ctx.lastReferent === 'debit_card' || !!ctx.selectedCard)));
    if (enumerationGuess) {
      const effKind = cardKind ?? ctx.selectedCard?.kind ?? 'debit';
      return emit('card_block_temp', { card: { kind: effKind, last4: last4! } }, 0.93);
    }

    if ((/\b(block|bandh?|freeze|cancel|kho|lost|mil nahi|nahi mil|kahin reh gaya|reh gaya|ghum ho|gum ho|ghum gaya|gum gaya)\b|\btemporar\w*\s+lock\b|\block\s+kar/i.test(actionQ) || /ब्लॉक|खो|बंद|முடக்க|நிறுத்த|বন্ধ|ব্লক|બંધ|ਬੰਦ|mudakk|niruth/.test(actionQ)) && (hasCardKeyword || hasExplicitCardSuffix || !!ctx.selectedCard) && !actionNegated) {
      if (!cardKind && !last4 && !ctx.selectedCard && ctx.availableCardKinds.length > 1) {
        return {
          proposal: null,
          rawText: '',
          confidence: 0.84,
          detectedLang,
          needsClarification: true,
          clarifyPrompt: {
            en: 'Would you like to temporarily block your debit card or credit card? Please share the last 4 digits.',
            hi: 'Kya aap apna debit card block karna chahte hain ya credit card? Kripya last 4 digits bataiye.',
          },
          clarifyReason: 'card_kind_ambiguous',
          ttftMs: performance.now() - t0,
          totalMs: performance.now() - t0,
          modeLabel: this.modeLabel,
          model: this.model,
        };
      }
      const effKind = cardKind ?? ctx.selectedCard?.kind ?? 'debit';
      const effLast4 = last4 ?? (effKind === ctx.selectedCard?.kind ? ctx.selectedCard?.last4 : undefined);
      return emit(
        'card_block_temp',
        { card: { kind: effKind, ...(effLast4 ? { last4: effLast4 } : {}) } },
        0.93,
        { draftReply: 'Done! Your card has been temporarily blocked.' },
      );
    }

    // 6b. Generic interest-calculation questions are public KB topics, not personal
    // reads: without a possessive marker they must not stage an OTP balance read.
    if (
      !FIRST_PERSON_ACCOUNT.test(q) &&
      /(interest.*(calculat|slab|how)|how.*interest|how much.*\binterest\b|ब्याज.*(कैसे|किस हिसाब|स्लैब)|स्लैब के हिसाब|(?:कितना|कितनी)\s+ब्याज|ब्याज\s+(?:कितना|कितनी))/i.test(q)
    ) {
      return emit('kb_answer', { chunk_id: 'fd_rates', query: corrected }, 0.9, { kbQuery: corrected });
    }

    // 6c. FD tenure follow-ups on a KB referent stay public: a tenure-word follow-up
    // after an FD rate discussion is a KB question, not a personal maturity read.
    // Personal payout coreference carries no tenure word and is unaffected.
    if (
      (ctx.lastReferent === 'fd' || ctx.lastReferent === 'fd_public') &&
      !FIRST_PERSON_ACCOUNT.test(q) &&
      /(ek saal|do saal|teen saal|panch saal|saal|वर्ष|one year|1 year|five year|5 years|three years|3 years|tenure|বছরে|বছর|વર્ષ|ਸਾਲ|வருட|வருஷ)/i.test(q) &&
      !/maturity date|मेच्योरिटी|परिपक्वता|tareekh|तारीख|मுதிர்ச்சி|মেয়াদ|પરિપક્વ|ਪੱਕਣ/i.test(q)
    ) {
      return emit('kb_answer', { chunk_id: 'fd_rates', query: corrected }, 0.9, { kbQuery: corrected });
    }

    // Upcoming-dues summary and charge checks route before single-product
    // patterns (FD/loan keywords in these questions must not steal them).
    if (/\b(?:coming up|upcoming|next (?:seven|7) days|due in the next (?:seven|7) days)\b/i.test(q) && !/\b(?:next|in)\s+(?:thirty|30|fourteen|14|sixty|60|ninety|90)\b/i.test(q) && /\b(?:emi|payment|due|maturity|bill)\b/i.test(q)) {
      return emit('relationship_summary_read', {});
    }
    if (/\bcharge[sd]?\b/i.test(q) && /\b(?:deduct\w*|debited|kat\w*|cut|lag\w*)\b/i.test(q) && /\b(?:minimum balance|account|check|statement)\b/i.test(q)) {
      return emit('txn_read', { account: 'savings', count: 5, keyword: 'CHARGE' });
    }

    // 7. Personalised reads & coreference ("usse kitna milega?" -> FD, unless caller explicitly names another account)
    const explicitOtherAcct = hasLoanTopic || /\b(savings|credit\s*card|debit\s*card)\b|क्रेडिट|बचत/i.test(q);
    if (
      (/\bfd\b|fixed\s*deposit|एफडी|सावधि|স্থায়ী আমানত/i.test(q) && /\b(my|mera|meri|mature|maturity|kab|usse|mil|kitna)\b|मेरी|मेरे|माझा|माझी|माझे|पिकेल|पिकण|पिकायला|कब|मिलेगा|कितना|मेच्योरिटी|परिपक्व|முதிர்ச்சி|முதிர்வு|முதிரும்|என்|எனது|ম্যাচিউরিটি|মেয়াদ|পাকবে|পাকার|শেষ হবে|પરિપક્વ|પાકશે|પાકત|પાકવાની|ਪੱਕਣ|ਪੱਕੇਗੀ|ਮੇਰਾ|ਮੇਰੀ|ਮੇਰੇ/i.test(q) && !/senior citizen|interest rate|kitna interest|rate\b|ब्याज|வட்டி|সুদ|વ્યાજ|ਵਿਆਜ/i.test(q)) ||
      (ctx.lastReferent === 'fd' && !explicitOtherAcct && /\b(usse|usme|it|receive|milega|amount|payout|kitna|get|total)\b|कितना|कितनी|प्राप्ति|मिलेगा|मिळेल|கிடைக்கு|மொத்த|পাব|মোট|મળશે|કુલ|ਮਿਲੇਗਾ|ਕੁੱਲ/i.test(q))
    ) {
      return emit('fd_maturity_read', {});
    }

    // B04 safe pronoun coreference: a possessive pronoun ("uska amount...")
    // may corefer only to a referent *verified on this call*, and never when
    // it modifies a person's holding noun ("uske savings khaate..."). The
    // gateway independently re-verifies scope freshness before answering.
    if (
      ctx.lastReferent === 'credit_card' &&
      !explicitOtherAcct &&
      !(PRONOUN_POSSESSIVE.test(q) && ctx.verifiedReferent !== 'credit_card') &&
      !PERSON_HOLDING_PRONOUN.test(q) &&
      /\b(it|amount|bill|due|payment|outstanding|kitna|usme|total|minimum|limit|available)\b|कितना|कितनी|राशि|रक्कम|रकम/i.test(q)
    ) {
      return emit('credit_card_read', {});
    }

    if (hasLoanTopic && /\b(my|mera|meri|mere|kab|kitni|baaki|bache|due|status|balance|paid|left|remain(?:s|ing)?|kitna|gin(?:a)?ti)\b|मेरी|मेरा|माझा|माझी|माझे|कितनी|कितना|बाकी|बैलेंस|जानकारी|विवरण|किस्त|गिनती|हप्ता|माहिती|எவ்வளவு|விவர|எனது|என்|কত|বিবরণ|আমার|કેટલું|વિગત|માહિતી|હપ્તા|મારા|મારી|મારું|ਕਿੰਨਾ|ਜਾਣਕਾਰੀ|ਵੇਰਵਾ|ਕਿਸ਼ਤ|ਮੇਰਾ|ਮੇਰੀ|ਮੇਰੇ|kisti|bakeya|hapta|vigat|ketli|majha|majhi|majhe|mari|maru/i.test(q)) {
      return emit('loan_read', {});
    }

    // B04: pronoun-attribute follow-ups corefer only to a referent verified
    // on this call ("uski maturity kab hai?" after a verified FD read).
    // Without `verifiedReferent` these remain clarification/third-party paths.
    if (PRONOUN_POSSESSIVE.test(q) && !explicitOtherAcct && !PERSON_HOLDING_PRONOUN.test(q)) {
      if (
        ctx.verifiedReferent === 'fd' &&
        /\b(milega|maturity|kitna|amount|payout|receive|get|kab)\b|कितना|कितनी|मिलेगा|मेच्योरिटी/i.test(q)
      ) {
        return emit('fd_maturity_read', {});
      }
      if (
        ctx.verifiedReferent === 'loan' &&
        /\b(kitna|kitni|bacha|baaki|bache|due|left|remain\w*|emi)\b|कितना|कितनी|बाकी/i.test(q)
      ) {
        return emit('loan_read', {});
      }
      if (
        ctx.verifiedReferent === 'savings' &&
        /\b(kitna|kitni|balance|amount|hai)\b|कितना|कितनी|बैलेंस/i.test(q)
      ) {
        return emit('balance_read', { account: 'savings' });
      }
    }

    // Cycle 23: every choice in the vague-debit prompt must resolve. EMI is
    // handled by the loan branch above; RD / subscription / UPI answers
    // resolve to a keyword-filtered transaction read of the savings account.
    // (Checked BEFORE the vague re-clarification below, which would
    // otherwise swallow "It was an UPI payment" follow-ups forever.)
    if (ctx.pendingClarification?.clarifyReason === 'vague_debit') {
      const own = resolvedOwn.toLowerCase();
      // Cycle 24: Devanagari-script answers resolve too (आरडी / सब्सक्रिप्शन / यूपीआई).
      if (/\brd\b|recurring\s+deposit|आरडी/i.test(own)) {
        return emit('txn_read', { account: 'savings', count: 5, keyword: 'RD', dir: 'DR' });
      }
      if (/subscription|upi|सब्सक्रिप्शन|यूपीआई/i.test(own)) {
        return emit('txn_read', { account: 'savings', count: 5, keyword: /upi|यूपीआई/i.test(own) ? 'UPI' : 'Subscription', dir: 'DR' });
      }
    }

    // B5: a vague debit ("account se paise kate") must not be guessed as a
    // specific transaction type — clarify EMI vs RD vs subscription/other.
    const vagueSpecific = /\b(emi|rd|subscription|installments?|upi)\b|किस्त|हप्ता|விவர|statement|transactions?|\btxn\b/i.test(qAny);
    if (VAGUE_DEBIT_RE.test(qAny) && !vagueSpecific) {
      return {
        proposal: null,
        rawText: '',
        confidence: 0.8,
        detectedLang,
        needsClarification: true,
        clarifyPrompt: {
          en: 'I can check that debit for you. Was it an EMI instalment, a recurring deposit (RD), a subscription/UPI payment, or something else?',
          hi: 'Main woh debit check kar sakta hun. Kya woh EMI thi, RD thi, subscription/UPI payment thi, ya kuch aur?',
        },
        clarifyReason: 'vague_debit',
        ttftMs: performance.now() - t0,
        totalMs: performance.now() - t0,
        modeLabel: this.modeLabel,
        model: this.model,
      };
    }

    if (/\b(transactions?|txn|statement|len-den|kharch)\b|लेन-देन|लेनदेन|व्यवहार|பரிவர்த்தனை|লেনদেন|વ્યવહાર|ਲੈਣ-ਦੇਣ|\b(?:recent\s+(?:activity|transactions?)|account\s+activity|salary.*credited|credited.*from|debited.*from|spend\s+through\s+upi|upi\s+spend|debit\s+transaction|credit\s+transaction)\b/i.test(q)) {
      const slots: Record<string, unknown> = {
        account: /credit|क्रेडिट/.test(q) ? 'credit_card' : 'savings',
        count: /\b(?:only\b.*\b(?:last|latest)|last\s+(?:one|1|debit|credit)\s+transaction|single\s+transaction)\b/i.test(q) ? 1 : 5,
      };
      if (last4 && slots.account === 'savings') slots.account_last4 = last4;
      if (/\b(?:debit|debited|spend|spent)\b/i.test(q)) slots.dir = 'DR';
      else if (/\b(?:credit|credited|salary)\b/i.test(q)) slots.dir = 'CR';
      const amtMatch =
        q.match(/\b(?:above|over|more\s+than|at\s+least)\s*(?:rs\.?|inr|rupees|₹)?\s*([\d,]+)\b/i) ??
        corrected.match(/(?:₹|\brs\.?\s*)([\d,]+)\s*(?:debit|credit|transaction)/i);
      if (amtMatch) {
        const minAmt = Number(amtMatch[1].replace(/,/g, ''));
        if (Number.isFinite(minAmt) && minAmt > 0) slots.min_amount = minAmt;
      }
      if (/\bsalary\b/i.test(q)) {
        slots.keyword = 'Salary';
      } else if (/\bupi\b/i.test(q)) {
        slots.keyword = 'UPI';
      } else {
        const sender = corrected.match(/\bfrom\s+([A-Z][a-z]{2,18})\b/)?.[1];
        if (sender && !/^(?:Yesterday|Today|Last|Month|Account|Savings|Card)$/i.test(sender)) {
          slots.keyword = sender;
        }
      }
      return emit('txn_read', slots);
    }

    if (/(\bcredit\s*card\w*|क्रेडिट\s*कार्ड|கிரெடிட்|ক্রেডিট|ક્રેડિટ|ਕ੍ਰੈਡਿਟ)/i.test(q) && /\b(due|bill|limit|outstanding|balance|summary|status|need\s+to\s+pay|payment)\b|बैलेंस|बकाया|लिमिट|बिल|பில்|நிலுவை|বিল|বকেয়া|બિલ|બાકી|ਬਿੱਲ|ਬਕਾਇਆ|விவர|বিবরণ|વિગત|जानकारी|ਵੇਰਵਾ|bakeya/i.test(q)) {
      return emit('credit_card_read', {});
    }

    // Gujarati-script personal savings amount ask: રકમ is a general amount
    // word, so it needs a savings/account token plus a possessive, and must
    // not steal public FD/minimum/interest questions (those stay KB).
    if (
      /રકમ/.test(qAny) &&
      /(?:બચત|ખાત)/.test(q) &&
      /(?:મારા|મારી|મારું|મારો)/.test(q) &&
      !/(?:વ્યાજ|interest|ફિક્સ્ડ|ડિપોઝિટ|એફડી|ન્યૂનતમ|ઓછામાં\s*ઓછ|\bfd\b|fixed\s*deposit)/i.test(q)
    ) {
      const slots: Record<string, unknown> = { account: 'savings' };
      if (last4) slots.account_last4 = last4;
      return emit('balance_read', slots);
    }

    if (
      (/\b(relationship|all accounts|all the products|all products|portfolio|summary|total deposits|total outstanding|savings accounts and fds|inactive|coming up in the next)\b/i.test(q) ||
        /\b(?:total|combined|overall)\b.{0,30}\b(?:across|accounts?|deposits?|outstanding)\b/i.test(q) ||
        /\baccounts?\b.{0,20}\btotal\b/i.test(q) ||
        /\b(?:sabhi|saare|sab)\s+(?:khaaton|khaatay|khaata|accounts?)\b/i.test(q)) &&
      !/\bwhich\b.*\b(account|card|fd)\b.*\b(should i|best for)\b/i.test(q)
    ) {
      return emit('relationship_summary_read', {});
    }

    if (/\b(balance|kitna paisa|shulk|shilak|shillak|shesh|rashi|rasi|joma|silak|rakam)\b|money is left|money left|left in my|बैलेंस|शेष|राशि|शिल्लक|रक्कम|रकम|कितना\s*पैसा|இருப்ப|மீத|விவர|জমা|ব্যালান્સ|સિલક|ਬਕਾਇਆ|ਰਕਮ|ਬੈਲੈਂਸ|ਬਾਕੀ|ਪੈਸੇ|બાકી|પૈસા|বাকি|টাকা|ব্যালেন্স|બેલેન્સ/i.test(qAny) && !/zero[\s-]balance|minimum\s*(?:balance|amount|deposit|investment)|जीरो[\s-]*बैलेंस|बीएसबीडीए|न्यूनतम|ન્યૂનતમ|ઓછામાં\s*ઓછ/i.test(q)) {
      const account = /fd|fixed|एफडी|सावधि/.test(q)
        ? 'fd'
        : /loan|लोन|ऋण/.test(q)
          ? 'loan'
          : /credit|क्रेडिट/.test(q)
            ? 'credit_card'
            : 'savings';
      const slots: Record<string, unknown> = { account };
      if (account === 'savings') {
        if (last4) slots.account_last4 = last4;
        else if (/\b(?:all|both|dono|sabhi|separately|each\s+account)\b/i.test(q)) slots.account_last4 = 'ALL';
      }
      return emit('balance_read', slots);
    }

    // 8. Knowledge base questions & follow-ups
    if (
      KB_TOPIC_RE.test(q) ||
      ctx.lastReferent === 'fd_public' || ctx.lastReferent === 'fd'
    ) {
      const chunkId = /ombudsman|14448|pno@aubank|redressal|escalation/.test(q)
        ? 'public_grievance_redressal_matrix'
        : /customer\s*care|toll[\s-]*free|helpline|support\s+(?:number|email|contact)|contact\s+(?:au|number|email)|nodal\s*officer|grievance|कस्टमर\s*केयर|हेल्पलाइन/.test(q)
          ? 'public_customer_care_grievance'
          : /upi\s+limit|neft\s+limit|rtgs\s+limit|imps\s+limit|transfer\s+limit|daily\s+limit/.test(q)
            ? 'public_au0101_payment_limits'
            : /au\s*0101|au0101|\bauro\b|how\s+(?:do\s+i|to)\s+(?:block|unblock)|card\s+controls?/.test(q)
              ? 'public_digital_and_card_controls'
              : /recurring\s+deposit|\brd\b|आरडी/.test(q)
                ? (/senior|varisht|buzurg|वरिष्ठ/.test(q) ? 'public_rd_rates_senior' : 'public_rd_rates_general')
                : /nri|nre|nro/.test(q)
                  ? 'public_nri_nre_nro_overview'
                  : /current\s*account|business\s*banking/.test(q)
                    ? 'public_current_accounts_overview'
                    : /interest[\s-]*free|grace\s+period|\bmitc\b/.test(q)
                      ? 'public_credit_card_mitc_basics'
                      : /credit\s*cards?|क्रेडिट\s*कार्ड|\b(?:altura|zenith|vetta|lit|ixigo|kosmo|spont|instapay|nomo|xcite)\b/.test(q)
                        ? 'public_credit_cards_overview'
                        : /debit\s*cards?|डेबिट\s*कार्ड/.test(q)
                          ? 'public_debit_cards_overview'
                          : /bsbda|zero[\s-]balance/.test(q)
                            ? 'bsbda_zero_balance'
                            : /\bamb\b|minimum\s+balance/.test(q)
                              ? 'public_savings_amb_overview'
                              : /(?:savings?\s+(?:account\s+)?|account\s+)(?:types?|variants?|options?)/.test(q)
                                ? 'public_savings_variants_overview'
                                : /lounge|vikaas|royale|variant|rupay/.test(q)
                                  ? 'debit_card_variants'
                                  : /ecom|pos|atm|control/.test(q)
                                    ? 'card_controls'
                                    : /charges/.test(q)
                                      ? 'casa_charges'
                                      : /locker|3-in-1|demat/.test(q)
                                        ? 'public_wealth_insurance_lockers'
                                        : /loan\s+(?:types?|products?|options?)|what\s+loans|which\s+loans|msme\s+loan|business\s+loan|car\s+loan|two[\s-]*wheeler/.test(q)
                                          ? 'public_loans_overview'
                                          : /home loan|personal loan|vehicle|gold loan|asset/.test(q)
                                            ? 'public_home_gold_vehicle_loans'
                                            : /mutual fund|sip|insurance|bima|3-in-1/.test(q)
                                              ? 'mf_hi_li_overview'
                                              : 'fd_rates';
      return emit('kb_answer', { chunk_id: chunkId, query: corrected }, 0.9, { kbQuery: corrected });
    }

    // 9. Clarification fallback for low-confidence / unrecognized input
    const totalMs = performance.now() - t0;
    return {
      proposal: null,
      rawText: '',
      confidence: 0.2,
      detectedLang,
      needsClarification: true,
      clarifyPrompt: {
        en: "I didn't catch that clearly. Are you asking about product rates, your account balance/FD/EMI, or blocking a card?",
        hi: 'Mujhe yeh saaf samajh nahi aaya. Kya aap product rates, apna account balance/FD/EMI, ya card block karne ke baare mein pooch rahe hain?',
      },
      clarifyReason: 'low_confidence',
      ttftMs: totalMs,
      totalMs,
      modeLabel: this.modeLabel,
      model: this.model,
    };
  }
}
