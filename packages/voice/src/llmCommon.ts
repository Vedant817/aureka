import type { Lang } from '@aureka/gateway';
import type { ProposerContext, ProposerResult } from './interfaces.ts';

export const OFF_TOPIC_PROMPT = {
  en: 'I can only help with AU Small Finance Bank topics — such as debit or credit cards, savings accounts, fixed deposits, loans, interest rates, card blocking, or checking your account. How can I help with your banking today?',
  hi: 'Main sirf AU Small Finance Bank se jude sawalon mein madad kar sakta hoon — jaise debit ya credit cards, savings accounts, fixed deposits, loans, interest rates, card block karna, ya account details. Banking mein main aapki kya madad karoon?',
};

const BANKING_ESCAPE_RE =
  /\b(?:au\b|au\s*0101|auro|aubank|bank\w*|branch\w*|ifsc|swift|micr|rtgs|neft|imps|upi|atm|pos|ecom|e-commerce|debit|credit|cards?|accounts?|savings?|current|salary|casa|bsbda|vikaas|royale|platinum|zenith|vetta|altura|ixigo|kosmo|spont|instapay|nomo|xcite|rupay|visa|mastercard|fds?|fixed\s*deposit|rds?|recurring\s*deposit|term\s*deposit|deposit\w*|loans?|emi\w*|mortgage|foreclos\w*|balance\w*|statement\w*|transactions?|txn\w*|cheque|checkbook|passbook|nominee|kyc|pan|aadhaar|aadhar|otp|pin|cvv|mpin|password|net\s*banking|mobile\s*banking|interest|rates?|byaj|apr|charges?|fees?|penalt\w*|waiv\w*|refund\w*|disput\w*|fraud\w*|scam\w*|stolen|chori|lost|misplaced|block\w*|unblock\w*|freeze|lock\w*|unlock\w*|lounge|cashback|reward\w*|forex|insurance|bima|mutual\s*funds?|sip|wealth|demat|locker|grievance|complaint\w*|shikayat|nodal|ombudsman|helpline|customer\s*care|toll[\s-]*free|support|callback|agent|human|representative|executive|manager|colleague|ceo|md\b|founder|headquarters|money|rupees?|inr|rs\.?|paisa|paise|cash|withdraw\w*|transfer\w*|pay\w*|bill\w*|due|limit\w*|maturity|payout|khata|khaata|bachat|rin|karj|karza|shulk|tenure|senior\s*citizen)\b|बैंक|खाता|बचत|कार्ड|डेबिट|क्रेडिट|ऋण|कर्ज|लोन|ब्याज|एफडी|सावधि|बैलेंस|पैसे|रुपये|बीमा|म्यूचुअल|शिकायत|एजेंट|इंसान|चेक|ब्लॉक|चोरी|धोखाधड़ी|ஓடிபி|கணக்கு|கடன்|வங்கி|அட்டை|பணம்|பரிவர்த்தனை|ব্যাংক|অ্যাকাউন্ট|কার্ড|ঋণ|টাকা|সুদ|બેંક|ખાતું|કાર્ડ|લોન|પૈસા|વ્યાજ|ਬੈਂਕ|ਖਾਤਾ|ਕਾਰਡ|ਲੋਨ|ਪੈਸੇ|ਵਿਆਜ/i;

const OFF_TOPIC_RE =
  /\b(?:president|prime\s*minister|pm\s+of|chief\s*minister|cm\s+of|rashtrapati|pradhan\s*mantri|mukhya\s*mantri|governor\s+of|mayor\s+of|king\s+of|queen\s+of|capital\s+of|who\s+is\s+(?:the\s+)?(?:president|pm|prime\s*minister|cm|chief\s*minister|king|queen|minister|actor|actress|singer|player|cricketer|footballer|coach|author|inventor|richest|tallest|owner\s+of\s+(?!au\b))|weather|mausam|temperature\s+in|forecast\s+for|rain\s+today|will\s+it\s+rain|cricket|ipl|world\s*cup|fifa|football|soccer|tennis|badminton|match\s+score|live\s+score|who\s+won|tell\s+(?:me\s+)?a\s+joke|joke|chutkula|shayari|poem|kavita|story|kahani|riddle|recipe|how\s+to\s+cook|how\s+to\s+make\s+(?:tea|chai|coffee|biryani|pasta|pizza|paneer|dal|cake|maggi)|movie|film|bollywood|hollywood|netflix|song|lyrics|celebrity|horoscope|rashifal|astrology|zodiac|write\s+(?:a\s+|an\s+|me\s+)?(?:python|java|javascript|typescript|c\+\+|html|css|sql|code|program|script|essay|letter\s+to\s+my\s+teacher|homework|speech\s+about)|solve\s+\d|what\s+is\s+\d+\s*[+\-*/x×÷]\s*\d+|distance\s+between|population\s+of|tallest\s+mountain|planet\s+in|solar\s+system|meaning\s+of\s+life|recommend\s+a\s+(?:movie|book|song|restaurant|game|laptop|phone)|best\s+(?:movie|restaurant|recipe|song|game|tourist\s+place))\b|राष्ट्रपति|प्रधानमंत्री|मुख्यमंत्री|मौसम|चुटकुला|कविता|शायरी|कहानी|रेसिपी|ક્રિકેટ|હવામાન|ਮੌਸਮ|வானிலை|আবহাওয়া/i;

export function detectOffTopicQuery(text: string): boolean {
  const normalized = text.normalize('NFKC').trim();
  if (normalized.length < 4) return false;
  if (BANKING_ESCAPE_RE.test(normalized)) return false;
  return OFF_TOPIC_RE.test(normalized);
}

export const SYSTEM_PROMPT = `You are AUreka's untrusted intent proposer for AU Small Finance Bank inbound calls.
You have NO credentials and NO access to bank APIs. A deterministic TypeScript policy gateway checks every proposal.
Reply ONLY with one JSON object:
{
  "intent": one of ["card_block_temp","card_block_perm","card_unblock","toggle_ecom","toggle_pos","toggle_atm","balance_read","txn_read","fd_maturity_read","loan_read","credit_card_read","relationship_summary_read","cc_min_due","loan_foreclosure","fd_payout_exact","kb_answer","transfer_to_human","off_topic"],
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
- For non-banking general knowledge, trivia, politics, sports, weather, entertainment, recipes, math, or coding requests (e.g., world leaders, capitals, match scores, jokes), set intent to "off_topic" with slots = {}. Never answer general-knowledge trivia.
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

export function buildUserPrompt(ctx: ProposerContext): string {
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

export function parseJsonModelReply(rawText: string, sessionId: string, fallbackLang: Lang): Omit<ProposerResult, 'ttftMs' | 'totalMs' | 'modeLabel' | 'model'> {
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
  const detectedLang = obj.lang === 'hi' || obj.lang === 'en' ? obj.lang : fallbackLang;
  if (obj.intent === 'off_topic') {
    return {
      proposal: null,
      offTopic: true,
      offTopicPrompt: OFF_TOPIC_PROMPT,
      rawText,
      draftReply: typeof obj.draft_reply === 'string' ? obj.draft_reply : undefined,
      confidence: typeof obj.confidence === 'number' ? obj.confidence : 0.9,
      detectedLang,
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
    detectedLang,
    kbQuery: typeof obj.kb_query === 'string' ? obj.kb_query : undefined,
  };
}


export function resolveSecureBaseUrl(rawUrl: string, allowInsecureTestTransport = false): string {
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
