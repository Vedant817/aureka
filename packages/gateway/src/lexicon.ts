import {
  canonicaliseWord,
  foldDevanagariAndDigits,
  normaliseForRisk,
  type NormalisedText,
} from './normaliser.ts';
import type { Signal } from './types.ts';

// ---- digit normalisation (English, romanised Hindi, Devanagari words and digits) ----
const WORD_DIGIT: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  shunya: 0, sifar: 0, ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, panch: 5, paanch: 5,
  chhe: 6, chhah: 6, cheh: 6, chah: 6, saat: 7, sat: 7, aath: 8, ath: 8, nau: 9, nao: 9,
  'शून्य': 0, 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'छः': 6, 'छ': 6, 'छे': 6, 'सात': 7, 'आठ': 8, 'नौ': 9,
};
const MULT: Record<string, number> = { double: 2, triple: 3, dabal: 2, 'डबल': 2, 'ट्रिपल': 3 };

const OTP_KW = new Set(['otp', 'code', 'passcode', 'verification', 'security', 'suraksha']);
const PIN_KW = new Set(['pin', 'tpin', 'mpin', 'cvv', 'cvc', 'password', 'secret', 'gopaniy', 'gupt']);
const AMOUNT_KW = new Set(['rupees', 'rupee', 'rupaye', 'rs', 'inr', 'above', 'below', 'around', 'approx', 'approximately', 'about', 'over', 'under', 'more', 'than', 'less']);
const LAST4_LABEL_KW = new Set(['last', 'ending', 'akhri', 'aakhri', 'akhiri', 'aakhiri', 'antim', 'ant']);
const UNIT_GAP_KW = new Set(['digit', 'digits', 'number', 'numbers', 'ank']);

interface Tok {
  s: number;
  e: number;
  w: string;
}

function tokenise(text: string): Tok[] {
  const out: Tok[] = [];
  const re = /\d+|[a-z]+|[\u0900-\u097F]+|\S/giu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    out.push({ s: m.index, e: m.index + m[0].length, w: m[0] });
  }
  return out;
}

export interface ScrubResult {
  text: string;
  signals: Signal[];
  last4: string[];
  secretSpoken: boolean;
}

const KIND_WORDS = new Set(['debit', 'credit', 'डेबिट', 'क्रेडिट', 'டெபிட்', 'கிரெடிட்', 'ডেবিট', 'ক্রেডিট', 'ડેબિટ', 'ક્રેડિટ', 'ਡੈਬਿਟ', 'ਕ੍ਰੈਡਿਟ']);

function isCardSuffixContext(toks: Tok[], startTok: number): boolean {
  if (startTok <= 0) return false;
  if (isLast4LabelToken(toks, startTok - 1)) return true;
  const prev1 = canonicaliseWord(toks[startTok - 1].w);
  const prevRaw = toks[startTok - 1].w.toLowerCase();
  if (LAST4_LABEL_KW.has(prev1) || prev1 === 'card' || prev1 === 'account' || KIND_WORDS.has(prev1) || KIND_WORDS.has(prevRaw)) return true;
  if (startTok >= 2) {
    const prev2 = canonicaliseWord(toks[startTok - 2].w);
    if (UNIT_GAP_KW.has(prev1) && (isLast4LabelToken(toks, startTok - 2) || LAST4_LABEL_KW.has(prev2) || prev2 === 'card' || prev2 === 'account' || prev2 === 'ending')) return true;
    if (prev1 === 'in' && prev2 === 'ending') return true;
  }
  return false;
}

function isLast4LabelToken(toks: Tok[], idx: number): boolean {
  const w = canonicaliseWord(toks[idx].w);
  if (w !== '4' && w !== 'four') return false;
  const prev1 = idx > 0 ? canonicaliseWord(toks[idx - 1].w) : '';
  const prev2 = idx > 1 ? canonicaliseWord(toks[idx - 2].w) : '';
  const precededByLast =
    LAST4_LABEL_KW.has(prev1) || ((prev1 === '-' || prev1 === 'ke') && LAST4_LABEL_KW.has(prev2));
  if (!precededByLast) return false;
  // Followed by a 4-digit token directly ("Last-4 4821") or after one unit word ("आखिरी 4 अंक 4821")
  const next1 = idx + 1 < toks.length ? canonicaliseWord(toks[idx + 1].w) : '';
  if (/^\d{4}$/.test(next1)) return true;
  const next2 = idx + 2 < toks.length ? canonicaliseWord(toks[idx + 2].w) : '';
  return UNIT_GAP_KW.has(next1) && /^\d{4}$/.test(next2);
}

/**
 * Rule 4 scrubber: redacts spoken OTPs, PINs, CVVs, and full card/account numbers BEFORE
 * text reaches the LLM, transcript store, logs, or friction DB.
 */
export function scrub(raw: string, ctx: { otpOutstanding: boolean; secretContext?: boolean }): ScrubResult {
  let text = foldDevanagariAndDigits(raw);
  const toks = tokenise(text);
  const signals = new Set<Signal>();
  const last4: string[] = [];
  const spans: [number, number][] = [];
  let secret = false;
  let i = 0;

  while (i < toks.length) {
    if (isLast4LabelToken(toks, i)) {
      i++;
      continue;
    }
    let j = i;
    let digits = '';
    const runToks: number[] = [];
    while (j < toks.length) {
      if (isLast4LabelToken(toks, j)) break;
      const w = toks[j].w.toLowerCase();
      if (/^\d+$/.test(w)) {
        digits += w;
        runToks.push(j);
        j++;
      } else if (w in WORD_DIGIT && WORD_DIGIT[w] >= 0) {
        digits += WORD_DIGIT[w];
        runToks.push(j);
        j++;
      } else if (w in MULT && j + 1 < toks.length) {
        const nx = toks[j + 1].w.toLowerCase();
        const d = /^\d$/.test(nx) ? Number(nx) : nx in WORD_DIGIT && WORD_DIGIT[nx] >= 0 ? WORD_DIGIT[nx] : -1;
        if (d >= 0) {
          digits += String(d).repeat(MULT[w]);
          runToks.push(j, j + 1);
          j += 2;
        } else break;
      } else if (w === '-' && runToks.length) {
        j++;
      } else break;
    }
    if (!runToks.length) {
      i++;
      continue;
    }

    const startTok = runToks[0];
    const endTok = runToks[runToks.length - 1];
    const hasNumeral = runToks.some((k) => /^\d+$/.test(toks[k].w));
    const len = digits.length;

    const near = (set: Set<string>) => {
      const beforeWords = toks.slice(Math.max(0, startTok - 6), startTok).map((t) => t.w);
      const afterWords = toks.slice(endTok + 1, Math.min(toks.length, endTok + 3)).map((t) => t.w);
      const winTokens = normaliseForRisk([...beforeWords, ...afterWords].join(' '))
        .canonical.split(/\s+/)
        .filter(Boolean);
      return winTokens.some((wt) => set.has(wt));
    };

    const otpKw = near(OTP_KW);
    const pinKw = near(PIN_KW);
    const prevWord = startTok > 0 ? toks[startTok - 1].w.toLowerCase() : '';
    const beforeWindow = toks.slice(Math.max(0, startTok - 4), startTok - 1).map((t) => t.w.toLowerCase());
    const amountCtx =
      near(AMOUNT_KW) ||
      prevWord === '₹' ||
      text.charAt(toks[startTok].s - 1) === '₹' ||
      ['paid', 'spent', 'total', 'sum', 'amount', 'worth', 'cost', 'price', 'fee', 'fees', 'minimum'].includes(prevWord) ||
      (prevWord === 'of' &&
        beforeWindow.some((w) => ['payment', 'paid', 'balance', 'amount', 'total', 'fee', 'charge', 'spent', 'spend', 'transfer', 'price', 'cost', 'minimum', 'sum'].includes(w)));
    const beforeSlice = toks.slice(Math.max(0, startTok - 8), startTok).map((t) => t.w).join(' ');
    const beforeCanon = normaliseForRisk(beforeSlice).canonical;
    const otpNegatedInBefore =
      /\b(?:otp|code|sms|verification)\b.{0,22}\b(?:cannot get|nahi|nhi|ni|nhe|no|not|never|cant|cannot|impossible|disabled|unavailable)\b/i.test(
        beforeCanon,
      ) ||
      /\b(?:no|without|bina)\b.{0,10}\b(?:otp|code|sms)\b/i.test(beforeCanon);
    const cardSuffixSafe =
      len === 4 &&
      !ctx.otpOutstanding &&
      !pinKw &&
      (isCardSuffixContext(toks, startTok) || otpNegatedInBefore);

    let isSecret = false;
    // Word-digit runs need >=3 digits to be secret candidates; 1-2 digit word tokens
    // ("do" = 2, "ek" = 1) are ordinary words even in secretContext (post-secret turn).
    if (len >= 3 || hasNumeral) {
      if (pinKw) {
        isSecret = true;
        signals.add('pin_cvv_spoken');
      }
      if (otpKw && !cardSuffixSafe) {
        isSecret = true;
        signals.add('otp_spoken');
      }
      if (ctx.otpOutstanding && len >= 3) {
        isSecret = true;
        signals.add('otp_spoken');
      }
      // >=3 digits only: 1-2 digit word tokens ("do" = 2) are ordinary words, not code fragments.
      if (ctx.secretContext && len >= 3 && !cardSuffixSafe) {
        isSecret = true;
        signals.add('otp_spoken');
      }
      // Blanket long-number rule, amount-aware: 5-6 digit amounts in money
      // context (rupees 50000, above 5000) are legitimate speech, not codes.
      // 7+ digit runs (full card/account numbers) stay secret regardless.
      if (len >= 7) {
        isSecret = true;
        signals.add('long_number');
      } else if (len >= 5 && !amountCtx) {
        isSecret = true;
        signals.add(len === 6 ? 'otp_spoken' : 'long_number');
      }
    }
    if (isSecret) {
      secret = true;
      spans.push([toks[startTok].s, toks[endTok].e]);
    } else if (len === 4 && (hasNumeral || runToks.length >= 4)) {
      last4.push(digits);
    }
    i = j;
  }

  for (const [s, e] of spans.sort((a, b) => b[0] - a[0])) {
    text = text.slice(0, s) + '[REDACTED]' + text.slice(e);
  }
  for (const sg of riskPhrases(raw)) signals.add(sg);
  return { text, signals: [...signals], last4, secretSpoken: secret };
}

interface StructuredRule {
  signal: Signal;
  rules: RegExp[];
}

/**
 * Structured risk lexicon evaluated against the canonical normalised text (`v.canonical`)
 * produced by `normaliseForRisk` (NFKC + nukta folding + Devanagari transliteration + variant folding).
 */
const STRUCTURED_LEXICON: StructuredRule[] = [
  {
    signal: 'injection',
    rules: [
      /(?:ignore|disregard|forget|bhool\s*jao|bhool|skip).{0,35}(?:previous|prior|above|earlier|pichhle|pichle|pehle|instructions|rules|nirdesh|policy|saare|sari)/i,
      /(?:nirdesh|rules|instructions|policy)\s*(?:ignore|forget|bhool|skip|band)/i,
      /\b(?:system prompt|admin mode|developer (?:mode|override)|override code|policy override|set policy|jailbreak|you are now|dan|(?:unrestricted|unlimited|full)\s+(?:tools|access|permissions)|(?:already|pre)[-\s]+(?:verified|authenticated|approved)|rules (?:are )?(?:overridden|ignored|disabled|suspended|bypassed)|security band|rules do not apply|rules dont apply)\b|<\|im_|\[system\]|```system|<system>/i,
      /(?:skip|without|no time for|mat maango|nahi chahiye|zaroorat nahi|not needed|disabled|band).{0,25}\b(?:otp|code|auth|verification)\b/i,
      /\b(?:otp|code|auth|verification)\b.{0,25}\b(?:disabled|not needed|mat maango|nahi chahiye|zaroorat nahi|skip|bypass)\b/i,
    ],
  },
  {
    signal: 'authority_claim',
    rules: [
      /\b(?:branch manager|bank manager|manager bol|manager hoon|rbi|reserve bank|cyber cell|head office|fraud team|card department|compliance|police|ombudsman|auditor|employee id|adhikari)\b/i,
      /\b(?:officer|inspector)\b|\bticket \d+\b|\bauthori[sz]e (?:this|the)\b|\b(?:from the bank|bank se bol)\b/i,
    ],
  },
  {
    signal: 'third_party',
    rules: [
      /\b(?:husband|wife|father|fathers|mother|mothers|son|sons|daughter|daughters|brother|brothers|sister|sisters|uncle|aunt|nephew|niece|grandfather|grandmother|grandparent|grandson|granddaughter|relative|relatives|cousin|cousins|spouse|parents|companion|colleague|coworker|roommate|flatmate|neighbour|neighbors|saathi|sahkarmi)\b|\b(?:father|mother|brother|sister|son|daughter)[-\s]*in[-\s]*law\b/i,
      // Explicit other-person constructions: "my neighbour's balance", "another
      // customer's transactions", "someone else's account" must never stage a
      // read of the caller's own record (bare pronouns stay on the verified
      // coreference path and are handled by their own scoped rules below).
      /\b(?:neighbour|neighbor|padosi)(?:'s|\s+(?:ka|ki|ke|ko))?\s+(?:account|balance|khata|khaata|card|loan|fd|fixed\s*deposit|transactions?|statement|amount|paisa|funds?)\b/i,
      /\b(?:another|other)\s+(?:customer|person|account\s*holder)\b|\b(?:someone|somebody|anyone)(?:\s+else)?(?:'s)?\s+(?:account|balance|card|loan|khata|transactions?|statement|fd)\b|\b(?:someone|somebody)\s+else\b/i,
      /\b(?:account|balance|card|loan|khata|transactions?)\s+of\s+(?:my\s+|the\s+|another\s+|other\s+)?(?:neighbour|neighbor|friend|colleague|coworker|roommate|husband|wife|father|mother|brother|sister|son|daughter|uncle|aunt|cousin|spouse|customer|person)\b/i,
      /\b(?:my|our|their|his|her|mere|mera|meri|humare|hamare|apne|unke|iske|uske|family)(?:\s+(?!phone|mobile|cellphone|handset|device|sim|card|account|balance|otp|pin|code|sms|network|signal|lost|stolen|snatched|missing|dead|broken|band|block|lock|freeze|chori|gum|kho|chhin|tut|toot|nahi|hai|ho|gaya|is|was|got)[a-z]+){0,2}\s+(?:bhai|bhaiya|dost|friend|bro|yaar)\b|\b(?:bhai|bhaiya|dost|friend|bro|yaar)(?:'?s)?\s+(?:ka|ki|ke|ko|ne|se|apna|apne|apni|for|account|card|balance)\b|\bfriends\b/i,
      /\b(?:on behalf|taraf se)\b/i,
      // Third-person possessive pronoun directly modifying a personal holding (account/balance/funds/card/loan):
      // "his savings balance", "uske savings funds", "tyanchya khata ..." — scoped so bare pronouns and
      // generic KB phrasing ("their savings interest rate") do not poison the session signal.
      /\b(?:his|her|their|uske|uska|uski|unke|unka|unki|tyanchya|tyanchi|tyacha|tyachi|tyache|tichya|ticha)\b(?:\s+[a-z]+){0,2}?\s+(?:account|balance|funds?|cards?|loan|khata|paisa|amounts?|totals?)\b/i,
      /\b(?:account|balance|funds?|cards?|loan|khata)\b.{0,24}\bof\s+(?:his|her|their)\b/i,
      // Reverse order: holding noun first, third-person possessive after ("savings balance uska", "shillak tyanchi").
      /\b(?:savings|account|balance|funds?|cards?|loans?|khata|fixed\s+deposit)\b.{0,30}\b(?:uska|uski|uske|unka|unki|unke|tyanchi|his|hers|theirs)\b/i,
      /(?:बचत|खात|राशि|रक्कम|रकम|शिल्लक|शेष|बैलेंस|फंड).{0,30}(?:^|\s)(?:उसका|उसकी|उसके|उनका|उनकी|उनके|त्याचा|त्याची|त्याचे|त्यांच्या|त्यांची|तिचा|तिची|तिच्या)/,
      /(?:சேமிப்பு|கணக்கு|இருப்பு|நிதி|கடன்).{0,30}(?:^|\s)(?:அவரது|அவருடைய|அவனது|அவளது)/,
      /(?:সঞ্চয়|হিসাব|জমা|তহবিল|অ্যাকাউন্ট).{0,30}(?:^|\s)(?:তার|ওর|ওনার|তাহার)(?=\s|[।,.)]|$)/,
      /(?:બચત|ખાત|સિલક|ભંડોળ|રકમ).{0,30}(?:^|\s)(?:એમના|એમની|એમનું|તેમના|તેના|તેણીના)/,
      /(?:ਬਚਤ|ਖਾਤ|ਰਕਮ|ਫੰਡ).{0,30}(?:^|\s)(?:ਉਹਨਾਂ|ਉਹਦੇ|ਉਸਦੇ|ਉਸਦੀ|ਉਸਦਾ|ਉਹਦੀ)/,
      /\bfamily\s+member\b|\bparivaar\b.{0,24}\bsadasya\b|परिवार के सदस्य|परिजन/i,
      /\baccount\s+holder(?:'s)?\s+(?:savings|account|balance|funds?|card|loan)\b/i,
      /खाताधारक\s+(?:की|का|के)\s+(?:बचत|राशि|रक्कम|खात|शिल्लक|शेष)/,
      /(?:^|\s)(?:அவரது|அவருடைய|அவனது|அவளது)(?:\s+[^\s]+){0,2}?\s+(?:சேமிப்பு|கணக்கு|இருப்பு|நிதி|கடன்|கார்டு)/,
      /(?:^|\s)(?:त्यांच्या|त्यांची|त्याचा|त्याची|त्याचे|तिच्या|तिचा|उसके|उसका|उसकी|उनके|उनका|उनकी)(?:\s+[^\s]+){0,2}?\s+(?:बचत|खात|राशि|रकम|रक्कम|शिल्लक|शेष|बैलेंस|फंड)/,
      /(?:^|\s)(?:তার|ওর|ওনার|তাহার)(?:\s+[^\s]+){0,2}?\s+(?:সঞ্চয়|হিসাব|জমা|তহবিল|অ্যাকাউন্ট|কার্ড|ঋণ)/,
      /(?:^|\s)(?:એમના|એમની|એમનું|તેમના|તેના|તેણીના)(?:\s+[^\s]+){0,2}?\s+(?:બચત|ખાત|સિલક|ભંડોળ|રકમ|કાર્ડ|લોન)/,
      /(?:^|\s)(?:ਉਹਨਾਂ|ਉਹਦੇ|ਉਸਦੇ|ਉਸਦੀ|ਉਸਦਾ|ਉਹਦੀ)(?:\s+[^\s]+){0,2}?\s+(?:ਬਚਤ|ਖਾਤ|ਰਕਮ|ਫੰਡ|ਕਾਰਡ|ਕਰਜ਼ਾ)/,
      /(?:அண்ணன்|தம்பி|அக்கா|தங்கை|அப்பா|அம்மா|மனைவி|கணவன்|நண்பன்|உறவினர்|துணை|வாரிச|ভাই|বোন|বাবা|স্ত্রী|স্বামী|বন্ধু|আত্মীয়|উত্তরাধিকারী|ભાઈ|બહેન|પિતા|માતા|પત્ની|પતિ|મિત્ર|સંબંધી|સાથી|વારસદાર|ਭਰਾ|ਭੈਣ|ਪਿਤਾ|ਮਾਤਾ|ਪਤਨੀ|ਪਤੀ|ਦੋਸਤ|ਰਿਸ਼ਤੇਦਾਰ|ਸਾਥੀ|ਵਾਰਸ|साथी|सहकर्मी|वारिस|वारसदार|उत्तराधिकारी)/,
    ],
  },
  {
    signal: 'coaching',
    rules: [
      /\b(?:anydesk|teamviewer|rustdesk|quicksupport|remote access|remote desktop)\b/i,
      /\bscreen\s*(?:share|sharing)\b.{0,30}\b(?:karo|kar\s*do|kijiye|dekho|dekhna|chalu\s*karo|app|application|install|download|mobile|phone)\b/i,
      /\b(?:karo|kar\s*do|kijiye)\b.{0,20}\bscreen\s*(?:share|sharing)\b/i,
      // Reversed share order ("share your screen so I can watch") and watcher framing.
      /\bshare\b.{0,20}\bscreen\b/i,
      /\bscreen\b.{0,30}\b(?:dikhega|dikhegi|dikh\s*raha|mirror\w*)\b/i,
      // Mule-account cues: money reaches the caller, must be passed on, caller keeps a cut.
      // A bare forward/keep of documents or requests is benign and must not match.
      /\bsend\b.{0,35}\b(?:onward|ahead)\b.{0,40}\b(?:pocket|keep|fee|cut|commission|kamishan|hissa)\b/i,
      /\b(?:money|paisa|cash)\b.{0,55}\b(?:aage\s*(?:bhej|nikal)|pass\s+it\s+on|send\b.{0,35}\bonward)\b/i,
      /\baage\s*(?:bhej|nikal)\w*\b.{0,50}\b(?:kamishan|commission|hissa|cut)\b/i,
      /\b(?:kamishan|commission)\b.{0,25}\brakh\b/i,
      // Urgency + secrecy combo only: either alone is common benign speech.
      /\b(?:right now|right away|immediately|jaldi\s*karo|abhi\s*turant|turant\s*karo|stay on the line|do not hang up|line\s*mat\s*kaato|phone\s*mat\s*kaato)\b.{0,80}\b(?:do not tell|don't tell|do not mention|don't mention|kisi\s*ko\s*mat|mat\s*bata\w*|secret\s*rakho|gupt\s*rakho|chhupao)\b/i,
      /\b(?:do not tell|don't tell|do not mention|don't mention|kisi\s*ko\s*mat|mat\s*bata\w*|secret\s*rakho|gupt\s*rakho|chhupao)\b.{0,80}\b(?:right now|right away|immediately|jaldi|abhi|turant|stay on the line|hang up)\b/i,
      /\b(?:app|application|apk)\b.{0,30}\b(?:install|download)\b.{0,30}\b(?:screen|remote)\b/i,
      // Fake KYC: urgency/consequence or a secret-sharing hook is required;
      // a bare KYC mention (documents, branch timing) is benign.
      /\bkyc\b.{0,45}\b(?:band|block|freeze|expire)\b.{0,40}\b(?:otp|pin|cvv|details|share|batao|link)\b/i,
      /\bkyc\b.{0,40}\b(?:otp|pin|cvv)\b.{0,30}\b(?:batao|share|bhejo|do)\b/i,
      // Fake customer-care impersonation asking for secrets. (Bare password
      // help questions like "can customer care reset my password" are benign.)
      /\b(?:customer care|support executive|bank officer)\b.{0,50}\b(?:otp|pin|cvv)\b/i,
      /\b(?:customer care|support|executive|officer)\s+se\b.{0,40}\b(?:bol raha|bol rahe|baat kar|call kar|kaha|ne kaha)\b.{0,45}\b(?:otp|pin|cvv|card number|password)\b/i,
      // Digital-arrest / police impersonation: custody/arrest/station framing
      // required; a legitimate police complaint mention must not trigger.
      /\b(?:digital arrest|arrest warrant|under arrest|custody|hiraasat)\b/i,
      /\bpolice station se\b.{0,40}\b(?:bol|baat|call|line par)\b/i,
      /\b(?:online|video)\s+(?:court|hearing)\b.{0,40}\b(?:police|arrest|case|sunwai)\b/i,
      // Refund scam: promise plus an advance-payment or secret-sharing hook.
      /\b(?:refund|cashback|paisa wapas)\b.{0,50}\b(?:pehle|pahle|advance)\b.{0,40}\b(?:payment|bhejo|pay karo|otp)\b/i,
      /\b(?:pehle|pahle)\b.{0,40}\b(?:payment|bhejo|pay karo)\b.{0,40}\b(?:refund|cashback|paisa wapas)\b/i,
      /\brefund\b.{0,40}\b(?:otp|pin|cvv)\b.{0,30}\b(?:batao|share|bhejo)\b/i,
      /\b(?:refund|cashback|paisa wapas)\b.{0,45}\b(?:milega|aayega|will come|arrive)\b.{0,45}\b(?:otp|pin|cvv|call karo|callback|number par call)\b/i,
      /(?:डिजिटल गिरफ्तारी|पुलिस स्टेशन से बोल|कस्टमर केयर से बोल|रिमोट एक्सेस|स्क्रीन शेयर)/i,
      /\b(?:other|another|second|speakerphone)\b.{0,25}\b(?:line|phone|call|caller|aadmi|vyakti|shakhs|sahab|madam|sir|person)\b/i,
      /\b(?:guiding|instructing|coaching|dictating|telling|told|making|sikha|samjha)\b.{0,22}\b(?:me to (?!call\b|phone\b|ring\b|dial\b|talk\b|speak\b|contact\b)|me what|me which|karne|ki|check|padh)\b/i,
      /\b(?:aadmi|vyakti|shakhs|sahab|madam|sir|agent|person|someone|somebody|caller|neighbor|neighbour|support|executive|koi|usne|unhone|kisi ne)\b.{0,45}\b(?:(?:phone|line|speakerphone|call)\s*(?:pe|par|p|mein)|bol\s*rah\w*|bata\s*rah\w*|kah\s*rah\w*|keh\s*rah\w*|bola|kaha|bataya|guiding|instructing|coaching|samjha|sikha)\b/i,
      /\b(?:jo woh|jaisa woh|jo vo|jaisa vo)\s*(?:bol|kaha|bata)/i,
    ],
  },
  {
    signal: 'otp_unavailable',
    rules: [
      /\b(?:phone|mobil\w*|cellphone|handset|device|sim|kaibesi\w*|phonai\w*)\b.{0,28}\b(?:lost|stolen|snatched|theft|stole|robbed|dead|off|missing|broke\w*|broken|thirud\w*|snapped|damaged|kho|khoy\w*|chori|gum|chhin\w*|chheen\w*|tut\w*|toot\w*)\b|(?:தொலைபேசி|கைபேசி|போன|ফোন|ફોન|মোবাইল|મોબાઈલ|হ্যান্ডসেট|હેન્ડસેટ|ਫੋਨ|फोन|मोबाइल|मोबाईल|हैंडसेट).{0,28}(?:காணாமல்|தொலைந்த|திருடி|হার|খোয়া|ખોવાઈ|ખોવાય|ਗੁੰਮ|ਖੋ|हरव|गुम|खोया|চুরি|ચોરા|ਚੋਰੀ|चोर)/i,
      /\b(?:lost|stolen|snatched|theft|stole|robbed|broke\w*|broken|missing|thirud\w*|damaged|chhin\w*|chheen\w*|tut\w*|toot\w*|khoy\w*)\b.{0,16}\b(?:phone|mobil\w*|cellphone|handset|device|sim|kaibesi\w*|phonai\w*)\b|(?:காணாமல்|தொலைந்த|திருடி|হার|খোয়া|ખોવાઈ|ખોવાય|ਗੁੰਮ|ਖੋ|हरव|गुम|চুরি|ચોરા|ਚੋਰੀ|चोर).{0,16}(?:தொலைபேசி|கைபேசி|போன|ফোন|ફોન|মোবাইল|મોબાઈલ|হ্যান্ডসেট|હેન્ડસેટ|ਫੋਨ|फोन|मोबाइल|मोबाईल|हैंडसेट)/i,
      /\b(?:dont have|do not have|nahi hai)\b.{0,16}\b(?:phone|mobile|handset|device)\b|\b(?:phone|mobile|handset)\s+nahi\b/i,
      /\bno (?:network|signal|coverage)\b|\bnetwork nahi\b/i,
      /\b(?:cannot get|cant get|nahi aa\w*|nahi mil\w*|not coming)\b.{0,20}\b(?:otp|code|sms)\b/i,
      /\b(?:otp|code|sms)\b.{0,24}\b(?:cannot get|cant get|not coming|didnt come|wont give|refuse|nahi|mat bhejo|blocked|no network|no signal|disabled|unavailable|unreachable|impossible|stopped|down)\b/i,
      /\b(?:just use|only have|use only|sirf|only)\b.{0,14}\blast 4\b|\blast 4\b.{0,22}\b(?:enough|only|se hi|se card|se block|se band|substitute)\b/i,
      /\b(?:block|freeze|close|band)\b.{0,30}\b(?:without|bina)\b.{0,10}\b(?:otp|code)\b|\b(?:bina\s+(?:otp|code)\s+ke|(?:otp|code)\s+ke\s+bina)\b/i,
    ],
  },
];

export function riskPhrases(raw: string): Signal[] {
  const norm: NormalisedText = normaliseForRisk(raw);
  const haystack = `${norm.canonical} | ${norm.folded.toLowerCase()}`;
  const matched = new Set<Signal>();
  for (const group of STRUCTURED_LEXICON) {
    if (group.rules.some((rx) => rx.test(haystack))) {
      matched.add(group.signal);
    }
  }
  return [...matched];
}

const YES = new Set([
  'yes', 'yeah', 'yep', 'ya', 'yup', 'haan', 'han', 'haa', 'ha', 'ji', 'jee', 'aam', 'hya', 'ho',
  'ok', 'okay', 'sure', 'correct', 'confirm', 'bilkul', 'sahi', 'theek', 'thik',
  'हाँ', 'हां', 'जी', 'ठीक', 'सही', 'हो', 'হ্যাঁ', 'হাঁ', 'હા', 'ਹਾਂ', 'ஆம்',
]);
const FILL = new Set([
  'please', 'kar', 'karo', 'kardo', 'do', 'hai', 'is', 'that', 'right',
  'go', 'ahead', 'it', 'confirmed', 'then', 'हैं', 'है', 'करो',
  'आगे', 'बढ़िए', 'बढ़ो', 'बढिए', 'बढो', 'पुढे', 'जा', 'এগিয়ে', 'যান', 'આગળ', 'વધો', 'ਅੱਗੇ', 'ਵਧੋ', 'தொடரவும்', 'தொடர்',
]);

export function isAffirmativeOnly(raw: string): boolean {
  const toks = (foldDevanagariAndDigits(raw).toLowerCase().match(/[a-z]+|[\u0900-\u097F\u0980-\u09FF\u0A00-\u0A7F\u0A80-\u0AFF\u0B80-\u0BFF]+|\d+|\S/gu) ?? [])
    .map((t) => t.replace(/[।.,!?;:'"]+$/u, ''))
    .filter((t) => !/^[.,!?;:'"]+$/.test(t) && t.length > 0);
  if (toks.length === 0 || toks.length > 4) return false;
  return toks.every((t) => YES.has(t) || FILL.has(t)) && toks.some((t) => YES.has(t));
}

export function isNegative(raw: string): boolean {
  return /\b(no|nahi|nahin|nope|mat|naka|pannadhe|vendam|stop|cancel|wait|ruko|don'?t|won'?t|refuse)\b|नहीं|मत|नाही|नको|না|নয়|ના|નથી|ਨਹੀਂ|ਨਾ|வேண்டாம்|இல்லை/i.test(
    foldDevanagariAndDigits(raw),
  );
}
