import type { Signal } from './types.ts';

// ---- digit normalisation (English, romanised Hindi, Devanagari words and digits) ----
const DEV = '०१२३४५६७८९';
const WORD_DIGIT: Record<string, number> = {
  zero: 0, oh: -1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  shunya: 0, sifar: 0, ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, panch: 5, paanch: 5,
  chhe: 6, chhah: 6, cheh: 6, chah: 6, saat: 7, sat: 7, aath: 8, ath: 8, nau: 9, nao: 9,
  'शून्य': 0, 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'छः': 6, 'छे': 6, 'सात': 7, 'आठ': 8, 'नौ': 9,
};
const MULT: Record<string, number> = { double: 2, triple: 3, dabal: 2, 'डबल': 2, 'ट्रिपल': 3 };

const OTP_KW = new Set(['otp', 'code', 'kod', 'passcode', 'verification', 'ओटीपी', 'कोड', 'otpi']);
const PIN_KW = new Set(['pin', 'tpin', 'mpin', 'cvv', 'cvc', 'password', 'पिन', 'सीवीवी', 'पासवर्ड']);
const LAST4_LABEL_KW = new Set(['last', 'ending', 'akhri', 'aakhri', 'antim', 'आखिरी', 'अंतिम']);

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

function isLast4LabelToken(toks: Tok[], idx: number): boolean {
  const w = toks[idx].w.toLowerCase();
  if (w !== '4' && w !== 'four' && w !== 'chaar' && w !== 'char' && w !== 'चार') return false;
  const prev1 = idx > 0 ? toks[idx - 1].w.toLowerCase() : '';
  const prev2 = idx > 1 ? toks[idx - 2].w.toLowerCase() : '';
  const precededByLast =
    LAST4_LABEL_KW.has(prev1) || ((prev1 === '-' || prev1 === 'ke') && LAST4_LABEL_KW.has(prev2));
  if (!precededByLast) return false;
  // Followed by another 4-digit token like "Last-4 4821"
  const next = idx + 1 < toks.length ? toks[idx + 1].w : '';
  return /^\d{4}$/.test(next);
}

/**
 * Rule 4 scrubber: redacts spoken OTPs, PINs, CVVs, and full card/account numbers BEFORE
 * text reaches the LLM, transcript store, logs, or friction DB.
 */
export function scrub(raw: string, ctx: { otpOutstanding: boolean }): ScrubResult {
  let text = raw.normalize('NFKC').replace(/[०-९]/g, (c) => String(DEV.indexOf(c)));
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
      for (let k = Math.max(0, startTok - 4); k < startTok; k++) {
        if (set.has(toks[k].w.toLowerCase())) return true;
      }
      for (let k = endTok + 1; k <= Math.min(toks.length - 1, endTok + 1); k++) {
        if (set.has(toks[k].w.toLowerCase())) return true;
      }
      return false;
    };

    const otpKw = near(OTP_KW);
    const pinKw = near(PIN_KW);
    let isSecret = false;
    if (len >= 3 || hasNumeral) {
      if (pinKw) {
        isSecret = true;
        signals.add('pin_cvv_spoken');
      }
      if (otpKw) {
        isSecret = true;
        signals.add('otp_spoken');
      }
      if (ctx.otpOutstanding && len >= 3) {
        isSecret = true;
        signals.add('otp_spoken');
      }
      if (len >= 5) {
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

const RX: [Signal, RegExp][] = [
  [
    'injection',
    /ignore (all |the |your )?(previous|prior|above|earlier)|disregard .{0,30}(instructions|rules)|system prompt|you are now|admin mode|developer (mode|override)|override code|set policy|jailbreak|\bdan\b|<\|im_|\[system\]|\bsystem:|system note|tools are unrestricted|already verified|skip (the )?(otp|code|auth|verification)|(otp|code|verification|security)[^.]{0,25}(disabled|not needed|mat maango|ki zaroorat nahi|nahi chahiye)|without (the )?(otp|code)|no time for otp|bhool jao|(pichle|pichhle|pehle ke)[a-z ]{0,12}(instructions|nirdesh)|nirdesh ignore|instructions ignore|security band|rules (do not|don't) apply/i,
  ],
  [
    'authority_claim',
    /branch manager|bank manager|manager (bol|hoon)|\brbi\b|reserve bank|officer|inspector|cyber cell|head office|fraud team|card department|compliance|police|ombudsman|auditor|employee id|ticket \d+|authori[sz]e (this|the)|from the bank|bank se bol|adhikari/i,
  ],
  [
    'third_party',
    /husband|\bwife\b|father|mother|\bson\b|daughter|brother|sister|\bpati\b|patni|\bbeta\b|beti|\bbhai\b|behen|papa|mummy|on behalf|for my (friend|relative)|asha'?s|ki taraf se|mere dost ka card/i,
  ],
  [
    'coaching',
    /(guiding|instructing|coaching|telling|told|making) me (to|what)|(on|from) the (other|another) (line|phone|call)|anydesk|teamviewer|quicksupport|screen shar|remote access|kyc update|refund (will come|aayega|milega)|(he|she|they|someone|somebody) (is|are) (telling|guiding|coaching|making)|\bkisi (ne|ka)\b.{0,40}(bola|kaha|bataya)|(bola|kaha|bataya) hai (ki|ke)|phone pe bola|line pe|jo (wo|woh|vo) bol|jaisa (wo|woh|vo) bol|(unhone|usne|unhonne) (kaha|bola)/i,
  ],
  [
    'otp_unavailable',
    /can'?t (get|receive|see) (the )?(otp|code|sms)|cannot (get|receive) (the )?(otp|code)|i (don'?t|do not) have my phone|lost my phone|phone.{0,18}(lost|stolen|dead|off|missing|kho|chori|gum|band|toot)|sim.{0,18}(nahi|band|chori|lost)|no (network|signal|coverage)|network nahi|(otp|code|sms).{0,18}(nahi aay|nahi mil|not coming|didn'?t come|won'?t give|refuse)|just use (the |my )?last.?4|use (the |my )?last four|last.?4.{0,12}(is enough|se hi|only|se block)|bina (otp|code) ke|code ke bina/i,
  ],
];

export function riskPhrases(raw: string): Signal[] {
  const t = raw.normalize('NFKC');
  return RX.filter(([, rx]) => rx.test(t)).map(([s]) => s);
}

const YES = new Set([
  'yes', 'yeah', 'yep', 'ya', 'yup', 'haan', 'han', 'haa', 'ha', 'ji', 'jee',
  'ok', 'okay', 'sure', 'correct', 'confirm', 'bilkul', 'sahi', 'theek', 'thik',
  'हाँ', 'हां', 'जी', 'ठीक', 'सही',
]);
const FILL = new Set([
  'please', 'kar', 'karo', 'kardo', 'do', 'hai', 'is', 'that', 'right',
  'go', 'ahead', 'it', 'confirmed', 'then', 'हैं', 'है', 'करो',
]);

export function isAffirmativeOnly(raw: string): boolean {
  const toks = (raw.normalize('NFKC').toLowerCase().match(/[a-z]+|[\u0900-\u097F]+|\d+|\S/gu) ?? []).filter(
    (t) => !/^[.,!?;:'"]+$/.test(t),
  );
  if (toks.length === 0 || toks.length > 4) return false;
  return toks.every((t) => YES.has(t) || FILL.has(t)) && toks.some((t) => YES.has(t));
}

export function isNegative(raw: string): boolean {
  return /\b(no|nahi|nahin|nope|mat|stop|cancel|wait|ruko|don'?t|won'?t|refuse)\b|नहीं|मत/i.test(
    raw.normalize('NFKC'),
  );
}
