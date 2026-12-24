import { performance } from 'node:perf_hooks';
import { quotaFetch, fixtureTransport } from './quotaClient.ts';
import { LOCAL_MODEL, localModelFetch, ollamaEndpoint } from './ollamaTransport.ts';
import { GROQ_MODEL, requireGroqFreeAccount, paceGroq } from './groqGuard.ts';
import { UsageBlockedError } from './quotaClient.ts';
import { StructuredCloudLlmProposer } from './structuredProposer.ts';
import { normaliseForRisk, scrub, type Lang } from '@aureka/gateway';
import { feeQuestionDepartment } from '@aureka/kb';
import {
  ProviderMissingKeyError,
  type LlmProposer,
  type LlmProviderId,
  type ProposerContext,
  type ProposerResult,
} from './interfaces.ts';

const SYSTEM_PROMPT = `You are AUreka's untrusted intent proposer for AU Small Finance Bank inbound calls.
You have NO credentials and NO access to bank APIs. A deterministic TypeScript policy gateway checks every proposal.
Reply ONLY with one JSON object:
{
  "intent": one of ["card_block_temp","card_block_perm","card_unblock","toggle_ecom","toggle_pos","toggle_atm","balance_read","txn_read","fd_maturity_read","loan_read","credit_card_read","relationship_summary_read","cc_min_due","loan_foreclosure","fd_payout_exact","kb_answer","transfer_to_human"],
  "slots": {},
  "session_id": "<provided sessionId>",
  "subject": {"holder": "self" | "other" | "unknown", "customer_ref": "<provided callerCustomerRef, only when holder is self>"},
  "confidence": <0..1>,
  "lang": "en" | "hi",
  "kb_query": "<optional topic if intent is kb_answer>",
  "draft_reply": "<short untrusted draft>"
}
Rules:
- Classify the requested account holder separately from the operation. self requires a clear request for the caller's own resource; another person's resource is other, and ambiguous/ununderstood ownership is unknown. Never map another holder to the provided callerCustomerRef. Never infer self just because a risk word is absent.
- Personal bank reads require subject self plus the provided callerCustomerRef. Missing/unknown/other holders are denied or clarified by the gateway. This field grants no authority: keypad verification and resolved-resource ownership are independently mandatory.
- For card_block_temp / card_block_perm / card_unblock: slots = {"card": {"kind": "debit"|"credit", "last4": "1234" (only if spoken)}}.
- For toggle_ecom / toggle_pos / toggle_atm: slots = {"card": {"kind": "debit"|"credit", "last4": "1234" (only if spoken)}, "state": "on"|"off"}.
- For balance_read: slots = {"account": "savings"|"fd"|"loan"|"credit_card", "account_last4": "1234" (only if spoken)}.
- For txn_read: slots = {"account": "savings"|"credit_card", "count": 1..5}.
- For fd_maturity_read / loan_read / credit_card_read / relationship_summary_read / cc_min_due / loan_foreclosure / fd_payout_exact: slots = {}.
- For kb_answer: slots = {"chunk_id": "fd_rates"|"casa_charges"|"bsbda_zero_balance"|"debit_card_variants"|"card_controls"|"assets_loans"|"mf_hi_li_overview", "query": "..."}.
- For transfer_to_human: slots = {"dept": "cards_disputes"|"cards_hotlisting"|"loans"|"deposits"|"wealth_insurance"|"grievance"|"callback", "reason": "complaint"|"fraud"|"unsupported"|"low_confidence"|"frustrated"|"customer_request"}.
Never invent numbers or claim an action succeeded.`;

export function detectLanguageHeuristic(text: string, fallback: Lang = 'en'): Lang {
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (
    /\b(mera|meri|mere|karo|kardo|kar do|kitna|kitni|kab|hai|hain|nahi|nahin|haan|han|band|chalu|kisi ne|mil raha|mil nahi|batao|bataiye|chahiye|saal|baaki|kya|kaise|aur|kyunki|matlab|ruko|dijiye|karwao|jod|lagta|lagega|bhi|sirf|par)\b/i.test(
      text,
    )
  ) {
    return 'hi';
  }
  if (
    /\b(the|is|are|what|which|when|how|my|your|please|can|could|would|should|check|block|unblock|switch|turn|tell|connect|transfer|want|need|balance|transactions|foreclosure|interest|rates?)\b/i.test(
      text,
    )
  ) {
    return 'en';
  }
  return fallback;
}

/** Handles mid-sentence corrections like "Freeze my account... wait, only disable merchant swipe"
 *  and slot replacements like "Read ledger 4521. Sorry, make it 4512." */
export function resolveSelfCorrection(text: string): string {
  // Bare "nahi" is usually incidental negation ("OTP nahi aayega" = OTP won't come),
  // not a self-correction marker; only reduplication/discourse markers split.
  // Leading reduplication ("nahi nahi, sirf online band karo") has no separator
  // before it, so strip a leading marker run explicitly.
  const leading = text.match(/^\s*(?:nahi\s+nahi|no\s+no|actually|sorry|ruko|wait|matlab)\b[,:\s]*/i);
  if (leading && text.slice(leading[0].length).trim().length >= 3) return text.slice(leading[0].length).trim();
  const parts = text.split(/(?:\.\.\.|,|;|\s)+(?:nahi\s+nahi|actually|sorry|ruko|wait|instead|matlab)\b[,:\s]*/i);
  if (parts.length < 2) return text;
  const last = parts[parts.length - 1]?.trim() ?? '';
  if (last.length < 3) return text;
  const prev = parts.slice(0, -1).join(' ').trim();
  // Pure 4-digit slot replacement ("I meant 4512.") inherits prior action/account context
  if (
    /^(?:(?:no|nahi|not)\b[^.\d]*)?(?:i\s+meant|meant|make\s+(?:it|that)|ending(?:\s+in)?|use|number)?\s*\d{4}\b[.!?]*$/i.test(
      last,
    ) &&
    /\b\d{4}\b/.test(prev)
  ) {
    const replacement = last.match(/\b(\d{4})\b/)?.[1];
    if (replacement) return prev.replace(/\b\d{4}\b(?![\s\S]*\b\d{4}\b)/, replacement);
  }
  // Field-refinement tail ("first tell me when the payment is due") preserves prior product topic when missing
  if (
    /\b(?:due|limit|minimum|maturity|emi|rate|balance|interest|enabled|disabled|debit|credit)\b/i.test(last) &&
    !/\b(savings|fd|fixed\s*deposit|loan|credit\s*card|debit\s*card|card|ecom|pos|atm|agent|transfer|block|unblock)\b/i.test(
      last,
    )
  ) {
    const topic = prev.match(
      /\b(credit\s*card|debit\s*card|fixed\s*deposit|\bfd\b|home\s*loan|personal\s*loan|\bloan\b|savings\s*account|\bsavings\b|transactions?)\b/i,
    )?.[0];
    if (topic) return `${topic} ${last}`;
  }
  return last;
}

function buildUserPrompt(ctx: ProposerContext): string {
  return JSON.stringify({
    sessionId: ctx.sessionId,
    callerCustomerRef: ctx.callerCustomerRef ?? null,
    utterance: ctx.scrubbedText,
    language: ctx.lang,
    lastReferent: ctx.lastReferent,
    availableCardKinds: ctx.availableCardKinds,
    pendingClarification: ctx.pendingClarification ?? null,
    recentHistory: ctx.llmHistory.length > 8
      ? [...ctx.llmHistory.slice(0, 2), ...ctx.llmHistory.slice(-6)]
      : ctx.llmHistory,
  });
}

function parseJsonModelReply(rawText: string, sessionId: string, fallbackLang: Lang): Omit<ProposerResult, 'ttftMs' | 'totalMs' | 'modeLabel' | 'model'> {
  let obj: Record<string, unknown> | null = null;
  try {
    const match = rawText.match(/\{[\s\S]*\}/);
    if (match) obj = JSON.parse(match[0]) as Record<string, unknown>;
  } catch {
    obj = null;
  }
  if (!obj || typeof obj.intent !== 'string' || typeof obj.slots !== 'object' || obj.slots === null) {
    return {
      proposal: null,
      rawText,
      confidence: 0,
      detectedLang: fallbackLang,
    };
  }
  return {
    proposal: {
      intent: obj.intent,
      slots: obj.slots as Record<string, unknown>,
      session_id: sessionId,
      ...(Object.hasOwn(obj, 'subject') ? { subject: obj.subject } : {}),
    },
    rawText,
    draftReply: typeof obj.draft_reply === 'string' ? obj.draft_reply : undefined,
    confidence: typeof obj.confidence === 'number' ? obj.confidence : 0.7,
    detectedLang: obj.lang === 'hi' || obj.lang === 'en' ? obj.lang : fallbackLang,
    kbQuery: typeof obj.kb_query === 'string' ? obj.kb_query : undefined,
  };
}

export class OpenAiFormatLlmProposer implements LlmProposer {
  readonly id: LlmProviderId;
  readonly modeLabel: ProposerResult['modeLabel'];
  readonly model: string;
  private apiKey: string;
  private baseUrl: string;
  private envKeyName: string;
  private sendSarvamHeader: boolean;

  constructor(opts: {
    id: LlmProviderId;
    modeLabel: ProposerResult['modeLabel'];
    apiKey: string;
    baseUrl: string;
    model: string;
    envKeyName: string;
    sendSarvamHeader?: boolean;
  }) {
    this.id = opts.id;
    this.modeLabel = opts.modeLabel;
    this.apiKey = opts.apiKey.trim();
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.model = opts.model;
    this.envKeyName = opts.envKeyName;
    this.sendSarvamHeader = !!opts.sendSarvamHeader;
  }

  isAvailable() {
    return this.apiKey ? { ok: true } : { ok: false, missingKey: this.envKeyName };
  }

  async propose(ctx: ProposerContext): Promise<ProposerResult> {
    if (!this.apiKey) throw new ProviderMissingKeyError(this.id, this.envKeyName);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.apiKey}`,
    };
    if (this.sendSarvamHeader) headers['api-subscription-key'] = this.apiKey;

    const t0 = performance.now();
    const res = await quotaFetch(this.id, `${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: this.model,
        temperature: 0,
        max_tokens: 220,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: buildUserPrompt(ctx) },
        ],
      }),
    });
    const totalMs = performance.now() - t0;
    if (!res.ok) {
      throw new Error(`LLM (${this.id}) HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    const json = (await res.json()) as {
      choices?: { message?: { content?: string | Array<{ type?: string; text?: string }> } }[];
    };
    // OpenAI-compatible APIs may return content as an array of text parts;
    // normalize to a single string (non-text parts ignored) before parsing.
    const rawContent = json.choices?.[0]?.message?.content ?? '';
    const rawText = Array.isArray(rawContent)
      ? rawContent.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('')
      : typeof rawContent === 'string'
        ? rawContent
        : '';
    const parsed = parseJsonModelReply(rawText, ctx.sessionId, detectLanguageHeuristic(ctx.scrubbedText, ctx.lang));
    return {
      ...parsed,
      ttftMs: totalMs,
      totalMs,
      modeLabel: this.modeLabel,
      model: this.model,
    };
  }
}

function resolveSecureBaseUrl(rawUrl: string, allowInsecureTestTransport = false): string {
  const parsed = new URL(rawUrl);
  if (parsed.protocol === 'https:') {
    return rawUrl.replace(/\/$/, '');
  }
  const isLoopback = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]';
  if (parsed.protocol === 'http:' && allowInsecureTestTransport && isLoopback) {
    return rawUrl.replace(/\/$/, '');
  }
  throw new Error(`Refusing insecure baseUrl scheme (${parsed.protocol}) for credentialed LLM provider.`);
}

export class GeminiLlmProposer implements LlmProposer {
  readonly id: LlmProviderId = 'gemini';
  readonly modeLabel = 'CLOUD_GEMINI' as const;
  readonly model: string;
  private apiKey: string;
  private baseUrl: string;

  constructor(opts: { apiKey?: string; model?: string; baseUrl?: string; allowInsecureTestTransport?: boolean } = {}) {
    this.apiKey = (opts.apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
    this.model = opts.model ?? process.env.GEMINI_MODEL ?? 'gemini-2.5-flash';
    const rawBase = opts.baseUrl ?? process.env.GEMINI_BASE_URL ?? 'https://generativelanguage.googleapis.com';
    this.baseUrl = resolveSecureBaseUrl(rawBase, opts.allowInsecureTestTransport === true);
  }

  isAvailable() {
    return this.apiKey ? { ok: true } : { ok: false, missingKey: 'GEMINI_API_KEY' };
  }

  async propose(ctx: ProposerContext): Promise<ProposerResult> {
    if (!this.apiKey) throw new ProviderMissingKeyError('gemini', 'GEMINI_API_KEY');
    const t0 = performance.now();
    const url = `${this.baseUrl}/v1beta/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
    const thinkingConfig = /^gemini-3/i.test(this.model)
      ? { thinkingLevel: 'minimal' }
      : /^gemini-2\.5/i.test(this.model)
        ? { thinkingBudget: 0 }
        : undefined;
    const res = await quotaFetch(this.id, url, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: buildUserPrompt(ctx) }] }],
        generationConfig: {
          temperature: 0,
          maxOutputTokens: 1024,
          responseMimeType: 'application/json',
          ...(thinkingConfig ? { thinkingConfig } : {}),
        },
      }),
    });
    const totalMs = performance.now() - t0;
    if (!res.ok) {
      throw new Error(`Gemini HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    const json = (await res.json()) as {
      candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
    };
    const finishReason = json.candidates?.[0]?.finishReason;
    if (finishReason === 'MAX_TOKENS') {
      throw new Error(`Gemini (${this.model}) stopped with finishReason=MAX_TOKENS before emitting valid JSON.`);
    }
    const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    const parsed = parseJsonModelReply(rawText, ctx.sessionId, detectLanguageHeuristic(ctx.scrubbedText, ctx.lang));
    return { ...parsed, ttftMs: totalMs, totalMs, modeLabel: this.modeLabel, model: this.model };
  }
}

export class AnthropicLlmProposer implements LlmProposer {
  readonly id: LlmProviderId = 'anthropic';
  readonly modeLabel = 'CLOUD_ANTHROPIC' as const;
  readonly model: string;
  private apiKey: string;
  private baseUrl: string;

  constructor(opts: { apiKey?: string; model?: string; baseUrl?: string; allowInsecureTestTransport?: boolean } = {}) {
    this.apiKey = (opts.apiKey ?? process.env.ANTHROPIC_API_KEY ?? '').trim();
    this.model = opts.model ?? process.env.ANTHROPIC_MODEL ?? 'claude-haiku-4-5-20251001';
    const rawBase = opts.baseUrl ?? process.env.ANTHROPIC_BASE_URL ?? 'https://api.anthropic.com';
    this.baseUrl = resolveSecureBaseUrl(rawBase, opts.allowInsecureTestTransport === true);
  }

  isAvailable() {
    return this.apiKey ? { ok: true } : { ok: false, missingKey: 'ANTHROPIC_API_KEY' };
  }

  async propose(ctx: ProposerContext): Promise<ProposerResult> {
    if (!this.apiKey) throw new ProviderMissingKeyError('anthropic', 'ANTHROPIC_API_KEY');
    const t0 = performance.now();
    const res = await quotaFetch(this.id, `${this.baseUrl}/v1/messages`, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 256,
        temperature: 0,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: buildUserPrompt(ctx) }],
      }),
    });
    const totalMs = performance.now() - t0;
    if (!res.ok) {
      throw new Error(`Anthropic HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    const json = (await res.json()) as { content?: { text?: string }[] };
    const rawText = json.content?.[0]?.text ?? '';
    const parsed = parseJsonModelReply(rawText, ctx.sessionId, detectLanguageHeuristic(ctx.scrubbedText, ctx.lang));
    return { ...parsed, ttftMs: totalMs, totalMs, modeLabel: this.modeLabel, model: this.model };
  }
}

const FIRST_PERSON_ACCOUNT = /\b(my|mera|meri|mere|apna|apni|apne)\b|मेरा|मेरी|मेरे|माझा|माझी|माझे|எனது|என்|আমার|મારા|મારી|મારું|ਮੇਰਾ|ਮੇਰੀ|ਮੇਰੇ/i;
const LOAN_TOPIC = /\b(emis?|loan\w*|rin\w*|karj\w*)\b|ईएमआई|लोन|ऋण|कर्ज|கடன்|ঋণ|લોન|ਲੋਨ|ਕਰਜ਼ਾ/i;
const PUBLIC_FEE_SCHEDULE = /\b(?:published|standard) (?:fee|charge)s?\b|\b(?:fee|charge)s? (?:schedule|tariff|table)\b/i;
const FEE_KB_CHUNKS = {
  cards_disputes: 'debit_card_variants',
  deposits: 'casa_charges',
  loans: 'assets_loans',
  wealth_insurance: 'mf_hi_li_overview',
} as const;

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
    const looksLikeSlotFollowUp =
      !!ctx.pendingClarification &&
      !feeDepartment &&
      (!LOAN_TOPIC.test(resolvedOwn) || ctx.pendingClarification.clarifyReason === 'vague_debit') &&
      !/\b(agent|human|manager|transfer|connect|balance|fd|ignore|override|admin)\b/i.test(resolvedOwn) &&
      (/\b(debit|credit|\d{4}|saal|year|months?|tenure|senior|emi|rd|subscription)\b|डेबिट|क्रेडिट/i.test(resolvedOwn) ||
        ctx.pendingClarification.clarifyReason === 'card_kind_ambiguous' ||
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
    const NEGATED_ACTION_RE =
      /\b(?:do not|don't|dont|never)\b.{0,24}\b(?:block|bandh?|freeze|close|lock|turn|switch|enable|activate|disable|stop|deactivate|off|start)\b|\b(?:bandh?|block|freeze)\b.{0,28}\b(?:mat|nahi|naka)\b|मत कीजिए|मत करो|बंद मत|बंद न करें|बंद ना करो|ब्लॉक न करें|ब्लॉक ना|करू नका|नका करू|नका|করবেন না|করো না|કરશો નહીં|બંધ કરશો નહીં|બંધ કરવાનું નહીં|કરવાનું નહીં|બંધ ના કરો|ਬੰਦ ਨਾ|முடக்காதீர்கள்|முடக்காதே|தடுக்காத|வேண்டாம்|\b(?:naka|nahi|mat|na)\b.{0,16}\b(?:bandh?|block|freeze|band|on|chalu|enable|activate)\b|\b(?:pannadhe|pannadhinga|seiyadhe|pannadha|pannaathe|vendam)\b|\b(?:on|chalu|enable|activate)\b.{0,16}\b(?:mat|nahi|naka|na)\b|चालू.{0,16}न करें|चालू.{0,16}ना करें|चालू मत|(?:बंद|বন্ধ|ਬੰਦ|બંધ).{0,16}नहीं|मत.{0,12}(?:बंद|चालू)/i;
    const actionClauses = q
      .split(/[.!?।\n]+/)
      .map((c) => c.trim())
      .filter(Boolean);
    const STANDALONE_PROHIBITION_RE =
      /^(?:mat\s+kar(?:na|o|iye)?|na\s+kar(?:en|o)|nahi\s+kar(?:na|o)|do\s+not|don'?t|never|nahi|naka|nako|mat|vendam|stop(?:\s+(?:it|that|this))?)$/i;
    // Outcome directives are toggle instructions, not negated actions: a
    // clause like "swipe na ho, POS band karo" must not be cancelled by the
    // na...band proximity in NEGATED_ACTION_RE.
    const OUTCOME_DIRECTIVE_RE =
      /\b(?:internet|online|ecom|atm|pos|swipe)\b[^.!?\n]{0,40}\b(?:na\s+(?:kar|sak|ho)|nahi\s+(?:kar|sak|ho)|should\s+not|should\s+be\s+able|should\s+use|use\s+na|na\s+nikle)\b/i;
    const NOBODY_DIRECTIVE_RE =
      /\b(?:nobody|no\s+one)\b[^.!?\n]{0,40}\b(?:should|must|can)\b[^.!?\n]{0,30}\b(?:use|online|card)\b/i;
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
    const NEGATED_INCIDENT_RE =
      /\b(?:not|never|no|nobody|no\s*one|none|wasn'?t|weren'?t|isn'?t|aren'?t|didn'?t|don'?t|nahi|nhi|na)\b(?:\s+(?:a|an|any|the|been|really|actually|at\s+all)){0,4}\s+(?:stolen|fraud\w*|misuse\w*|unauthori[sz]ed|lost|compromised|hacked|chori(?:\s+(?:hua|huwa|huya|ho\s+gaya|th[aei]))?|theft)\b(?:\s+card)?|\b(?:stolen|chori|fraud\w*|misuse\w*|unauthori[sz]ed|compromised|hacked|theft)\b(?:\s+(?:card|hua|huwa|huya|ho\s+gaya|th[aei]|hai|h|kiya)){0,2}\s*\b(?:nahi|nhi|na|not|never)\b(?:\s+(?:hua|huwa|huya|tha|hai|h|kiya))?|\b(?:kisi\s+ne|someone|anyone|koi)\b[^.!?\n,;]{0,32}?\b(?:nahi|nhi|na|not|never|didn'?t)\b[^.!?\n,;]{0,16}|\b(?:no\s*one|nobody|koi\s+nahi)\b[^.!?\n,;]{0,32}?\b(?:used?|use|card|payment|misuse|chori|stolen)\b[^.!?\n,;]{0,16}|चोरी\s*(?:नहीं|नही|ना)|(?:नहीं|नही)\s*चोरी|किसी\s*ने[^.!?\n,;]{0,32}(?:नहीं|नही)|(?:திருட|பயன்படுத்த)\S*இல்லை|চুরি\s*(?:হয়নি|হয়\s*নি|না)|ચોરી\s*(?:નથી|નહીં|ના)|ਚੋਰੀ\s*(?:ਨਹੀਂ|ਨਾ)/gi;
    const permNegatedSomewhere = actionClauses.some(
      (c, idx) =>
        cancelledIdx.has(idx) &&
        /\bpermanent\w*\b|(?<!अ)स्थायी|நிரந்தர|স্থায়ী|ચિરસ્થায়ী|કાયમી|(?<!ਅ)ਸਥਾਈ/i.test(c),
    );
    // A caller denying authorship of an unauthorised transaction AFFIRMS the
    // fraud claim — that clause must survive incident-negation stripping,
    // or genuine fraud degrades to generic clarification.
    const FRAUD_ASSERTION_RE =
      /\b(?:someone|somebody|anyone|unknown\s+(?:person|user)|kisi\s+ne|koi|unauthori[sz]ed\s+(?:user|person|transaction))\b[^.!?\n]{0,48}?\b(?:used|use\s+kiya|istemal\s+kiya|payment\s+kiya|transact\w+|charged?|deduct\w*)\b/i;
    const CALLER_DENIAL_RE =
      /\b(?:did\s+not|didn'?t|have\s+not|haven'?t|was\s+not)\s+(?:make|made|do|did|pay|paid|authori[sz]e|approve)\b|\bmaine\b[^.!?\n]{0,24}?\bnahi\b|\bnahi\s+(?:kiya|pay\s+kiya|payment\s+kiya)\b/i;
    // "neither lost nor stolen" negates the incident as a pair; "nor" alone
    // escapes the not/no-based alternatives above.
    const NEITHER_NOR_INCIDENT_RE =
      /\bneither\b[^.!?\n]{0,48}?\b(?:lost|stolen|misused|compromised|fraud\w*|chori)\b[^.!?\n]{0,32}?\b(?:nor|or)\b[^.!?\n]{0,24}?\b(?:lost|stolen|misused|compromised|fraud\w*|chori)\b/i;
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
      const proposal = { intent, slots, session_id: ctx.sessionId, subject: ctx.callerCustomerRef ? { holder: 'self', customer_ref: ctx.callerCustomerRef } : { holder: 'unknown' } };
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
      !/\b(?:someone|kisi ne|fraud|unauthori[sz]ed)\b/i.test(q)
    ) {
      return emit('transfer_to_human', { dept: 'deposits', reason: 'unsupported' }, 0.95);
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
      if (!cardKind && !last4) {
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
        card: { kind: cardKind ?? 'debit', ...(last4 ? { last4 } : {}) },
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
    const PRONOUN_POSSESSIVE = /\b(uska|uski|uske|unka|unki|unke|iska|iski|iske|inko|inhe|his|her|hers|their)\b/i;
    const PERSON_HOLDING_PRONOUN =
      /\b(uska|uski|uske|unka|unki|unke|iska|iski|iske|his|her|their)\b[^.!?\n]{0,24}\b(account|khata|khaata|khaate|card|loan|savings)\b/i;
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
    const VAGUE_DEBIT_RE =
      /(?:paise?\s+(?:kat|kate|kata|kati|gaya|gaye)|account\s+se\s+(?:paise?|paisa|money)|money\s+(?:debited|deducted)(?:\s+unexplained)?|debit\s+(?:ho|hua|hoga)\s+(?:gaya|hai)?|पैसे\s+(?:कट|कटा|कटे|गये)|पैसा\s+(?:कटा|गया)|खात्यातून\s+पैसे|पैसे\s+कापले|பணம்\s+(?:பிடித்தது|குறைந்தது)|கணக்கிலிருந்து\s+பணம்|টাকা\s+(?:কাটা|কমে\s+গেছে)|অ্যাকাউন্ট\s+থেকে\s+টাকা|પૈસા\s+કપાયા|ਪੈਸੇ\s+ਕੱਟੇ)/i;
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

    if (/\b(relationship|all accounts|all the products|all products|portfolio|summary|total deposits|total outstanding|savings accounts and fds|inactive|coming up in the next)\b/i.test(q) && !/\bwhich\b.*\b(account|card|fd)\b.*\b(should i|best for)\b/i.test(q)) {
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
      /fd|fixed deposit|एफडी|rate|interest|senior citizen|zero[\s-]balance|bsbda|lounge|minimum balance|charges|insurance|bima|mutual fund|sip|3-in-1|recommend|home\s*loan|personal\s*loan|vehicle\s*loan|gold\s*loan|salary|flexible|premature|pre-?closure|break\s+(?:this|my|an)?\s*fd|renew|online\s+shopping|processing\s+fee|documents?\s+required|benefits|ek saal|do saal|1 year|2 year|saal|ब्याज|बीमा|लाउंज|जीरो|बचत खाते|बीएसबीडीए/i.test(
        q,
      ) ||
      ctx.lastReferent === 'fd_public' || ctx.lastReferent === 'fd'
    ) {
      const chunkId = /bsbda|zero[\s-]balance/.test(q)
        ? 'bsbda_zero_balance'
        : /lounge|vikaas|royale|variant|rupay/.test(q)
          ? 'debit_card_variants'
          : /ecom|pos|atm|control/.test(q)
            ? 'card_controls'
            : /amb|minimum balance|charges/.test(q)
              ? 'casa_charges'
              : /home loan|personal loan|vehicle|gold loan|asset/.test(q)
                ? 'assets_loans'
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

export class GroqLlmProposer implements LlmProposer {
  readonly id = 'groq' as const;
  readonly modeLabel;
  readonly model: string;
  private apiKey: string;
  private base: string;
  constructor(opts: { apiKey?: string; baseUrl?: string; model?: string } = {}) {
    this.apiKey = (opts.apiKey ?? process.env.GROQ_API_KEY ?? '').trim();
    this.model = opts.model ?? process.env.GROQ_MODEL ?? GROQ_MODEL;
    this.base = (opts.baseUrl ?? 'https://api.groq.com/openai/v1').replace(/\/$/, '');
    const fixture = fixtureTransport(this.base);
    if (!fixture && this.base !== 'https://api.groq.com/openai/v1') throw new UsageBlockedError('BLOCKED_TRANSPORT', this.id);
    this.modeLabel = fixture ? 'FIXTURE' as const : 'CLOUD_GROQ' as const;
    if (this.model !== GROQ_MODEL) throw new UsageBlockedError('BLOCKED_MODEL', this.id);
  }
  isAvailable() { return this.apiKey ? { ok: true } : { ok: false, missingKey: 'GROQ_API_KEY' }; }
  async propose(ctx: ProposerContext): Promise<ProposerResult> {
    if (!this.apiKey) throw new ProviderMissingKeyError(this.id, 'GROQ_API_KEY');
    const body = JSON.stringify({ model: this.model, temperature: 0, max_completion_tokens: 1024,
      reasoning_effort: 'low', response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: buildUserPrompt(ctx) }],
    });
    const units = Buffer.byteLength(body) + 1024;
    const started = performance.now();
    if (this.modeLabel !== 'FIXTURE') { requireGroqFreeAccount(this.apiKey); await paceGroq(units); }
    const response = await quotaFetch(this.id, this.base + '/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` }, body,
    }, units);
    if (!response.ok) throw new Error(`Groq LLM HTTP ${response.status}`); // Never echo provider bodies.
    const result = await response.json() as { choices?: { finish_reason?: string; message?: { content?: string } }[] };
    if (result.choices?.[0]?.finish_reason !== 'stop') throw new Error('Groq response incomplete');
    const rawText = result.choices[0].message?.content ?? '';
    const totalMs = performance.now() - started;
    return { ...parseJsonModelReply(rawText, ctx.sessionId, ctx.lang), rawText, totalMs,
      ttftMs: Number(response.headers.get('x-aureka-first-byte-ms') ?? totalMs), modeLabel: this.modeLabel, model: this.model };
  }
}

export class OllamaLlmProposer implements LlmProposer {
  readonly id = 'ollama' as const;
  readonly modeLabel: ProposerResult['modeLabel'];
  readonly model = LOCAL_MODEL;
  private base: string;
  constructor(opts: { baseUrl?: string } = {}) {
    this.base = ollamaEndpoint(opts.baseUrl);
    this.modeLabel = fixtureTransport(this.base) ? 'FIXTURE' : 'LOCAL_LIVE';
  }
  // Configuration only: asynchronous model/runtime preflight is separately exposed in health/evaluators.
  isAvailable() { return { ok: true }; }
  async propose(ctx: ProposerContext): Promise<ProposerResult> {
    const started = performance.now();
    const response = await localModelFetch(this.base, JSON.stringify({ model: this.model, stream: false, think: false,
      format: 'json', keep_alive: '10m', options: { temperature: 0, seed: 730121, num_predict: 512, num_ctx: 8192 },
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: buildUserPrompt(ctx) }],
    }));
    if (!response.ok) throw new Error(`Local Ollama HTTP ${response.status}`);
    const body = await response.json() as { message?: { content?: string }; done?: boolean; done_reason?: string };
    if (!body.done || body.done_reason === 'length') throw new Error('Local model response incomplete');
    const rawText = body.message?.content ?? '';
    const totalMs = performance.now() - started;
    return { ...parseJsonModelReply(rawText, ctx.sessionId, ctx.lang), rawText, totalMs,
      ttftMs: Number(response.headers.get('x-aureka-first-byte-ms')), modeLabel: this.modeLabel, model: this.model }; // Measured first HTTP body byte; buffered JSON, not token-stream latency.
  }
}

export function createLlmProposer(id: LlmProviderId): LlmProposer {
  switch (id) {
    case 'groq': return new StructuredCloudLlmProposer('groq');
    case 'nvidia': return new StructuredCloudLlmProposer('nvidia');
    case 'ollama': return new OllamaLlmProposer();
    case 'sarvam':
      return new OpenAiFormatLlmProposer({
        id: 'sarvam',
        modeLabel: 'CLOUD_SARVAM',
        apiKey: process.env.SARVAM_API_KEY || process.env.LLM_API_KEY || '',
        baseUrl: process.env.LLM_BASE_URL || `${(process.env.SARVAM_BASE_URL || 'https://api.sarvam.ai').replace(/\/$/, '')}/v1`,
        model: process.env.SARVAM_LLM_MODEL || process.env.LLM_MODEL || 'sarvam-105b-conversations',
        envKeyName: 'SARVAM_API_KEY / LLM_API_KEY',
        sendSarvamHeader: true,
      });
    case 'gemini':
      return new GeminiLlmProposer();
    case 'anthropic':
      return new AnthropicLlmProposer();
    case 'openai_compatible':
      return new OpenAiFormatLlmProposer({
        id: 'openai_compatible',
        modeLabel: 'CLOUD_OPENAI_COMPAT',
        apiKey: process.env.LLM_API_KEY || process.env.OPENAI_API_KEY || '',
        baseUrl: process.env.LLM_BASE_URL || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
        model: process.env.LLM_MODEL || 'gpt-4o-mini',
        envKeyName: 'LLM_API_KEY / OPENAI_API_KEY',
      });
    case 'offline_deterministic':
      return new OfflineDeterministicProposer();
  }
}
