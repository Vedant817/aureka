export interface NormalisedText {
  /** NFKC + zero-width stripped */
  nfkc: string;
  /** Nukta-folded Devanagari with Devanagari digits (०-९) converted to ASCII (0-9) */
  folded: string;
  /** Phonetic Roman transliteration of folded Devanagari mixed with existing Latin tokens */
  roman: string;
  /** Canonicalized lowercase ASCII representation collapsing Hinglish/English spelling variants */
  canonical: string;
}

const DEV_DIGITS = '०१२३४५६७८९';

const PRECOMPOSED_NUKTA: Record<string, string> = {
  '\u0958': 'क', // क़
  '\u0959': 'ख', // ख़
  '\u095A': 'ग', // ग़
  '\u095B': 'ज', // ज़
  '\u095C': 'ड', // ड़
  '\u095D': 'ढ', // ढ़
  '\u095E': 'फ', // फ़
  '\u095F': 'य', // य़
  '\u0929': 'न', // ऩ
  '\u0931': 'र', // ऱ
  '\u0934': 'ल', // ऴ
};

const INDEP_VOWELS: Record<string, string> = {
  अ: 'a',
  आ: 'aa',
  इ: 'i',
  ई: 'i',
  उ: 'u',
  ऊ: 'u',
  ऋ: 'ri',
  ए: 'e',
  ऍ: 'e',
  ऐ: 'ai',
  ओ: 'o',
  ऑ: 'o',
  औ: 'au',
};

const MATRAS: Record<string, string> = {
  'ा': 'aa',
  'ि': 'i',
  'ी': 'i',
  'ु': 'u',
  'ू': 'u',
  'ृ': 'ri',
  'े': 'e',
  'ॅ': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ॉ': 'o',
  'ौ': 'au',
};

const CONSONANTS: Record<string, string> = {
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  ङ: 'n',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  झ: 'jh',
  ञ: 'n',
  ट: 't',
  ठ: 'th',
  ड: 'd',
  ढ: 'dh',
  ण: 'n',
  त: 't',
  थ: 'th',
  द: 'd',
  ध: 'dh',
  न: 'n',
  प: 'p',
  फ: 'ph',
  ब: 'b',
  भ: 'bh',
  म: 'm',
  य: 'y',
  र: 'r',
  ल: 'l',
  व: 'v',
  श: 'sh',
  ष: 'sh',
  स: 's',
  ह: 'h',
};

const NASAL_SIGNS = new Set(['ं', 'ँ']);
const HALANT = '्';
const VISARGA = 'ः';

const isDevanagariChar = (c: string): boolean => {
  const code = c.charCodeAt(0);
  return code >= 0x0900 && code <= 0x097f;
};

/**
 * Folds Unicode NFKC, strips zero-width marks, converts Devanagari numerals (०-९) to ASCII,
 * folds nukta characters (क़ ख़ ग़ ज़ ड़ ढ़ फ़ य़ and combining \u093C), and collapses chandra vowels.
 */
export function foldDevanagariAndDigits(raw: string): string {
  const nfkc = raw.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '');
  let out = '';
  for (const ch of nfkc) {
    const devIdx = DEV_DIGITS.indexOf(ch);
    if (devIdx >= 0) {
      out += String(devIdx);
      continue;
    }
    if (ch === '\u093C' || ch === '\u0951' || ch === '\u0952') {
      // Strip combining nukta & Vedic tone marks consistently
      continue;
    }
    if (ch in PRECOMPOSED_NUKTA) {
      out += PRECOMPOSED_NUKTA[ch];
      continue;
    }
    out += ch;
  }
  return out;
}

/** Transliterates Devanagari segments inside mixed Hindi/English/Hinglish text to phonetic Latin. */
export function transliterateDevanagari(input: string): string {
  const chars = Array.from(foldDevanagariAndDigits(input));
  let out = '';
  let i = 0;

  while (i < chars.length) {
    const ch = chars[i];
    if (!isDevanagariChar(ch)) {
      out += ch;
      i++;
      continue;
    }
    if (ch === '।' || ch === '॥') {
      out += '. ';
      i++;
      continue;
    }
    if (ch in INDEP_VOWELS) {
      out += INDEP_VOWELS[ch];
      i++;
      if (i < chars.length && NASAL_SIGNS.has(chars[i])) {
        out += 'n';
        i++;
      }
      continue;
    }
    if (ch in CONSONANTS) {
      let base = CONSONANTS[ch];
      // Handle conjunct ksha / tra / gya smoothly
      if (i + 2 < chars.length && chars[i + 1] === HALANT) {
        const nextC = chars[i + 2];
        if (ch === 'क' && nextC === 'ष') {
          base = 'ksh';
          i += 2;
        } else if (ch === 'त' && nextC === 'र') {
          base = 'tr';
          i += 2;
        } else if (ch === 'ज' && nextC === 'ञ') {
          base = 'gy';
          i += 2;
        }
      }

      const next = i + 1 < chars.length ? chars[i + 1] : '';
      if (next === HALANT) {
        out += base;
        i += 2;
      } else if (next in MATRAS) {
        out += base + MATRAS[next];
        i += 2;
      } else {
        // Keep inherent 'a' mid-word except when at end of Devanagari token or before non-Devanagari char
        const endOfWord = !next || !isDevanagariChar(next) || next === '।' || next === '॥';
        out += endOfWord ? base : base + 'a';
        i += 1;
      }
      if (i < chars.length && NASAL_SIGNS.has(chars[i])) {
        out += 'n';
        i++;
      }
      if (i < chars.length && chars[i] === VISARGA) {
        i++;
      }
      continue;
    }
    if (ch in MATRAS) {
      out += MATRAS[ch];
      i++;
      continue;
    }
    if (NASAL_SIGNS.has(ch)) {
      out += 'n';
      i++;
      continue;
    }
    if (ch === HALANT || ch === VISARGA) {
      i++;
      continue;
    }
    i++;
  }

  return out;
}

/** Token-level variant folding aligning transliterated Devanagari and colloquial Hinglish spellings. */
const TOKEN_CANONICAL_MAP: Record<string, string> = {
  // Phone & mobile devices (including transliterated phone/mobail/haathset)
  fone: 'phone',
  fon: 'phone',
  phon: 'phone',
  phn: 'phone',
  mobail: 'phone',
  mobaail: 'phone',
  mobile: 'phone',
  handset: 'phone',
  cellphone: 'phone',
  handphn: 'phone',
  speakerphone: 'speakerphone',

  // Theft / loss / broken synonyms
  chhori: 'chori',
  churaya: 'chori',
  meraa: 'mera',
  gaya: 'gaya',
  gayaa: 'gaya',
  gya: 'gaya',
  gayi: 'gaya',
  gaye: 'gaya',
  gyi: 'gaya',
  gum: 'lost',
  goom: 'lost',
  kho: 'kho',
  snatched: 'stolen',
  theft: 'stolen',
  stole: 'stolen',
  tuta: 'broken',
  toot: 'broken',
  tut: 'broken',
  snapped: 'broken',
  damaged: 'broken',

  // OTP / codes / secret words (English, Hinglish & Devanagari transliterations)
  otpi: 'otp',
  otipi: 'otp',
  otip: 'otp',
  kod: 'code',
  kord: 'code',
  sivivi: 'cvv',
  sivvi: 'cvv',
  cvc: 'cvv',
  pin: 'pin',
  tipin: 'tpin',
  teepin: 'tpin',
  empin: 'mpin',
  mpin: 'mpin',
  tpin: 'tpin',
  pasvard: 'password',
  paskod: 'passcode',

  // Last-4 & numbers & negations
  aakhri: 'last',
  aakhiri: 'last',
  akhiri: 'last',
  akhri: 'last',
  aakhir: 'last',
  antim: 'last',
  chaar: 'four',
  char: 'four',
  '4': '4',
  nambar: 'number',
  nanbar: 'number',
  namber: 'number',
  numbar: 'number',
  ank: 'digit',
  dijit: 'digit',
  digit: 'digit',
  digits: 'digits',
  numbers: 'numbers',
  nahin: 'nahi',
  nahee: 'nahi',
  nhi: 'nahi',
  nah: 'nahi',
  krdo: 'kardo',
  karo: 'karo',
  kijiye: 'karo',
  karen: 'karo',
  sirph: 'sirf',
  keval: 'only',
  kewal: 'only',
  matr: 'only',

  // Second / other person / coaching / authority / relations transliterated
  dusri: 'other',
  dusre: 'other',
  dusara: 'other',
  dusare: 'other',
  dusari: 'other',
  doosri: 'other',
  doosre: 'other',
  saahab: 'aadmi',
  sahab: 'aadmi',
  banda: 'aadmi',
  insaan: 'aadmi',
  sikha: 'coaching',
  samjha: 'coaching',
  dictating: 'coaching',
  instructing: 'coaching',
  guiding: 'coaching',
  coaching: 'coaching',
  rifand: 'refund',
  refand: 'refund',
  kyc: 'kyc',
  kevaisi: 'kyc',
  kesi: 'kyc',
  pati: 'husband',
  patni: 'wife',
  pita: 'father',
  pitaa: 'father',
  pitaji: 'father',
  pitaaji: 'father',
  papa: 'father',
  paapaa: 'father',
  mata: 'mother',
  maataa: 'mother',
  mataji: 'mother',
  maataaji: 'mother',
  maa: 'mother',
  maaa: 'mother',
  maan: 'mother',
  mummy: 'mother',
  mummi: 'mother',
  mami: 'mother',
  bhaai: 'bhai',
  bhai: 'bhai',
  bhaiya: 'bhai',
  bahen: 'sister',
  behen: 'sister',
  bahan: 'sister',
  behan: 'sister',
  didi: 'sister',
  beta: 'son',
  betaa: 'son',
  bete: 'son',
  beti: 'daughter',
  dost: 'friend',
  padosi: 'neighbor',
  baink: 'bank',
  rijarv: 'reserve',
  inspektar: 'inspector',
  mainejer: 'manager',
  menejar: 'manager',
  edmin: 'admin',
  niyam: 'rules',
  bhool: 'forget',
  bhul: 'forget',
  jao: 'jao',
  bina: 'without',
  ikon: 'ecom',
  ikoom: 'ecom',
  ikm: 'ecom',
  etiem: 'atm',
  pios: 'pos',
  pioes: 'pos',
  kaard: 'card',
  kard: 'card',
  blok: 'block',
  block: 'block',
  band: 'band',
  khol: 'khol',
  chalu: 'chalu',
  khaata: 'account',
  khata: 'account',
  baelens: 'balance',
  bailens: 'balance',
  byaj: 'interest',
};

const MULTI_WORD_CANON: [RegExp, string][] = [
  [/\ba\s*t\s*m\b/g, 'atm'],
  [/\bp\s*o\s*s\b/g, 'pos'],
  [/\bo\s*t\s*p\b/g, 'otp'],
  [/\bc\s*v\s*v\b/g, 'cvv'],
  [/\blast[-\s]+four\b/g, 'last 4'],
  [/\blast[-\s]+4\b/g, 'last 4'],
  [/\b(?:nahi|no|cannot|can't|not|wont|won't|didn't)\s+(?:aa|a|mil|get|receive|reach)\w*/g, 'cannot get'],
];

/** Canonicalises transliterated & Hinglish/English text into stable, idempotent ASCII tokens. */
export function canonicaliseRoman(text: string): string {
  let s = text
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[_/|\\]+/g, ' ')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-z])/g, '$1 $2');

  const tokens = s.match(/[a-z0-9]+|[^\s]/g) ?? [];
  const mapped = tokens.map((tok) => {
    if (tok in TOKEN_CANONICAL_MAP) return TOKEN_CANONICAL_MAP[tok];
    // Collapse exaggerated repeated vowel runs ONLY when long (3+ identical letters -> 2 or 1)
    const collapsed = tok.replace(/([a-z])\1{2,}/g, '$1$1');
    if (collapsed in TOKEN_CANONICAL_MAP) return TOKEN_CANONICAL_MAP[collapsed];
    return collapsed;
  });

  s = mapped.join(' ').replace(/\s+([.,!?;:])/g, '$1').replace(/\s+/g, ' ').trim();
  for (const [rx, rep] of MULTI_WORD_CANON) {
    s = s.replace(rx, rep);
  }
  return s.replace(/\s+/g, ' ').trim();
}

export function normaliseForRisk(raw: string): NormalisedText {
  const nfkc = raw.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '');
  const folded = foldDevanagariAndDigits(nfkc);
  const roman = transliterateDevanagari(folded);
  const canonical = canonicaliseRoman(roman);
  return { nfkc, folded, roman, canonical };
}
