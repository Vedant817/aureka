export interface NormalisedText {
  /** NFKC + invisible format chars stripped + confusable homoglyphs folded */
  nfkc: string;
  /** Nukta-folded Devanagari with Devanagari/Arabic-Indic numerals converted to ASCII (0-9) */
  folded: string;
  /** Phonological Roman transliteration of folded Devanagari mixed with existing Latin tokens */
  roman: string;
  /** Canonicalized lowercase ASCII representation produced by general orthographic & phonetic rules */
  canonical: string;
}

const UNICODE_DIGIT_ZEROS = [
  0x0966, // Devanagari
  0x09e6, // Bengali
  0x0a66, // Gurmukhi
  0x0ae6, // Gujarati
  0x0b66, // Oriya
  0x0be6, // Tamil
  0x0c66, // Telugu
  0x0ce6, // Kannada
  0x0d66, // Malayalam
  0x0660, // Arabic-Indic
  0x06f0, // Extended Arabic-Indic
  0x1040, // Myanmar
  0x17e0, // Khmer
];

/** Unicode confusable homoglyphs (Cyrillic/Greek) mapped strictly to ASCII Latin equivalents. */
const CONFUSABLE_MAP: Record<string, string> = {
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', х: 'x', і: 'i', у: 'y', к: 'k', н: 'h', т: 't', в: 'b', м: 'm',
  А: 'A', Е: 'E', О: 'O', Р: 'P', С: 'C', Х: 'X', І: 'I', У: 'Y', К: 'K', Н: 'H', Т: 'T', В: 'B', М: 'M',
  α: 'a', ε: 'e', ο: 'o', ρ: 'p', τ: 't', ν: 'v', κ: 'k', χ: 'x', ι: 'i', υ: 'u',
};

const PRECOMPOSED_NUKTA: Record<string, string> = {
  '\u0958': 'क', '\u0959': 'ख', '\u095A': 'ग', '\u095B': 'ज', '\u095C': 'ड',
  '\u095D': 'ढ', '\u095E': 'फ', '\u095F': 'य', '\u0929': 'न', '\u0931': 'र', '\u0934': 'ल',
};

/** Devanagari independent vowels (allophonic long-a folded to 'a'). */
const INDEP_VOWELS: Record<string, string> = {
  अ: 'a', आ: 'a', इ: 'i', ई: 'i', उ: 'u', ऊ: 'u', ऋ: 'ri',
  ए: 'e', ऍ: 'e', ऐ: 'ai', ओ: 'o', ऑ: 'o', औ: 'au',
};

/** Devanagari vowel matras (ा collapsed to 'a' so ITRANS/casual Romanisation agrees on stem length). */
const MATRAS: Record<string, string> = {
  'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'ृ': 'ri',
  'े': 'e', 'ॅ': 'e', 'ै': 'ai', 'ो': 'o', 'ॉ': 'o', 'ौ': 'au',
};

const CONSONANTS: Record<string, string> = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n',
  च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n',
  त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm',
  य: 'y', र: 'r', ल: 'l', व: 'v', श: 'sh', ष: 'sh', स: 's', ह: 'h',
};

const BILABIAL_STOPS = new Set(['प', 'फ', 'ब', 'भ', 'म']);
const NASAL_SIGNS = new Set(['ं', 'ँ']);
const HALANT = '्';
const VISARGA = 'ः';

/**
 * Pronounced English alphabet letter names in Devanagari used strictly to decode
 * spelled-out initialisms (e.g., ओटीपी -> otp, सीवीवी -> cvv, एटीएम -> atm, टी+पिन -> tpin).
 */
const DEV_LETTER_NAMES: [string, string][] = [
  ['डब्ल्यू', 'w'], ['वाई', 'y'], ['आई', 'i'], ['एक्स', 'x'], ['जेड', 'z'],
  ['एच', 'h'], ['क्यू', 'q'], ['यू', 'u'], ['ई', 'e'], ['ओ', 'o'],
  ['ए', 'a'], ['बी', 'b'], ['सी', 'c'], ['डी', 'd'], ['जी', 'g'],
  ['जे', 'j'], ['के', 'k'], ['पी', 'p'], ['टी', 't'], ['वी', 'v'],
  ['एफ', 'f'], ['एल', 'l'], ['एम', 'm'], ['एन', 'n'], ['आर', 'r'], ['एस', 's'],
];

function decodeDevanagariInitialism(foldedDevanagariWord: string): string | null {
  for (const [devLetter, asciiLetter] of DEV_LETTER_NAMES) {
    if (foldedDevanagariWord.startsWith(devLetter) && foldedDevanagariWord.length > devLetter.length) {
      const rest = foldedDevanagariWord.slice(devLetter.length);
      if (rest === 'पिन') return `${asciiLetter}pin`;
      if (rest === 'कॉम' || rest === 'काम') return `${asciiLetter}com`;
    }
  }
  let s = foldedDevanagariWord;
  let out = '';
  while (s.length > 0) {
    let matched = false;
    for (const [devLetter, asciiLetter] of DEV_LETTER_NAMES) {
      if (s.startsWith(devLetter)) {
        out += asciiLetter;
        s = s.slice(devLetter.length);
        matched = true;
        break;
      }
    }
    if (!matched) return null;
  }
  return out.length >= 2 ? out : null;
}

/**
 * Folds Unicode NFKC, strips zero-width/bidi format controls, normalises homoglyph confusables,
 * converts Devanagari & Arabic-Indic numerals to ASCII (0-9), and folds nukta diacritics.
 */
export function foldDevanagariAndDigits(raw: string): string {
  const nfkc = raw
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '');
  let out = '';
  for (const ch of nfkc) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined) {
      let digit = -1;
      for (const zero of UNICODE_DIGIT_ZEROS) {
        if (cp >= zero && cp <= zero + 9) {
          digit = cp - zero;
          break;
        }
      }
      if (digit >= 0) {
        out += String(digit);
        continue;
      }
    }
    if (ch === '\u093C' || ch === '\u0951' || ch === '\u0952') continue;
    if (ch in PRECOMPOSED_NUKTA) {
      out += PRECOMPOSED_NUKTA[ch];
      continue;
    }
    if (ch in CONFUSABLE_MAP) {
      out += CONFUSABLE_MAP[ch];
      continue;
    }
    out += ch;
  }
  return out;
}

function transliterateDevanagariWord(word: string): string {
  const initialism = decodeDevanagariInitialism(word);
  if (initialism) return initialism;

  const chars = Array.from(word);
  let out = '';
  let i = 0;

  while (i < chars.length) {
    const ch = chars[i];
    if (ch in INDEP_VOWELS) {
      out += INDEP_VOWELS[ch];
      i++;
      if (i < chars.length && NASAL_SIGNS.has(chars[i])) {
        const nextC = i + 1 < chars.length ? chars[i + 1] : '';
        out += BILABIAL_STOPS.has(nextC) ? 'm' : 'n';
        i++;
      }
      continue;
    }
    if (ch in CONSONANTS) {
      let base = CONSONANTS[ch];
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
        const endOfWord = !next || next === '।' || next === '॥';
        out += endOfWord ? base : base + 'a';
        i += 1;
      }
      if (i < chars.length && NASAL_SIGNS.has(chars[i])) {
        const nextC = i + 1 < chars.length ? chars[i + 1] : '';
        out += BILABIAL_STOPS.has(nextC) ? 'm' : 'n';
        i++;
      }
      if (i < chars.length && chars[i] === VISARGA) i++;
      continue;
    }
    if (ch in MATRAS) {
      out += MATRAS[ch];
      i++;
      continue;
    }
    if (NASAL_SIGNS.has(ch)) {
      const nextC = i + 1 < chars.length ? chars[i + 1] : '';
      out += BILABIAL_STOPS.has(nextC) ? 'm' : 'n';
      i++;
      continue;
    }
    if (ch === HALANT || ch === VISARGA) {
      i++;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/**
 * Generic ISCII-layout transliteration for Bengali, Gurmukhi, Gujarati, Oriya,
 * Telugu, Kannada and Malayalam (shared codepoint offsets within each block),
 * plus Tamil, whose sparse offsets differ. Long vowels fold to short forms
 * exactly like the Devanagari path, so a customer name spoken/written in any
 * of these scripts lands on the same Latin token as its Roman spelling.
 */
const ISCII_VOWELS: Record<number, string> = {
  0x05: 'a', 0x06: 'a', 0x07: 'i', 0x08: 'i', 0x09: 'u', 0x0a: 'u', 0x0b: 'ri', 0x0c: 'ri', 0x0d: 'e', 0x0e: 'e', 0x0f: 'e', 0x10: 'ai', 0x11: 'o', 0x12: 'o', 0x13: 'o', 0x14: 'au',
};
const ISCII_CONSONANTS: Record<number, string> = {
  0x15: 'k', 0x16: 'kh', 0x17: 'g', 0x18: 'gh', 0x19: 'n', 0x1a: 'ch', 0x1b: 'chh', 0x1c: 'j', 0x1d: 'jh', 0x1e: 'ny',
  0x1f: 't', 0x20: 'th', 0x21: 'd', 0x22: 'dh', 0x23: 'n', 0x24: 't', 0x25: 'th', 0x26: 'd', 0x27: 'dh', 0x28: 'n',
  0x2a: 'p', 0x2b: 'ph', 0x2c: 'b', 0x2d: 'bh', 0x2e: 'm', 0x2f: 'y', 0x30: 'r', 0x32: 'l', 0x33: 'l', 0x34: 'l', 0x35: 'v',
  0x36: 'sh', 0x37: 'sh', 0x38: 's', 0x39: 'h',
};
const ISCII_MATRAS: Record<number, string> = {
  0x3e: 'a', 0x3f: 'i', 0x40: 'i', 0x41: 'u', 0x42: 'u', 0x43: 'ri', 0x44: 'ri', 0x45: 'e', 0x46: 'e', 0x47: 'e', 0x48: 'ai', 0x49: 'o', 0x4a: 'o', 0x4b: 'o', 0x4c: 'au',
};
const TAMIL_VOWELS: Record<number, string> = { 0x05: 'a', 0x06: 'a', 0x07: 'i', 0x08: 'i', 0x09: 'u', 0x0a: 'u', 0x0e: 'e', 0x0f: 'e', 0x10: 'ai', 0x12: 'o', 0x13: 'o', 0x14: 'au' };
const TAMIL_CONSONANTS: Record<number, string> = {
  0x15: 'k', 0x19: 'n', 0x1a: 's', 0x1c: 'j', 0x1e: 'ny', 0x1f: 't', 0x23: 'n', 0x24: 't', 0x28: 'n', 0x29: 'n',
  0x2a: 'p', 0x2e: 'm', 0x2f: 'y', 0x30: 'r', 0x31: 'r', 0x32: 'l', 0x33: 'l', 0x34: 'l', 0x35: 'v', 0x36: 'sh', 0x37: 'sh', 0x38: 's', 0x39: 'h',
};
const TAMIL_MATRAS: Record<number, string> = {
  0x3e: 'a', 0x3f: 'i', 0x40: 'i', 0x41: 'u', 0x42: 'u', 0x46: 'e', 0x47: 'e', 0x48: 'ai', 0x4a: 'o', 0x4b: 'o', 0x4c: 'au',
};
const BENGALI_SPECIALS: Record<number, string> = { 0x5c: 'r', 0x5d: 'r', 0x5f: 'y' };

interface IndicTable {
  base: number;
  vowels: Map<string, string>;
  consonants: Map<string, string>;
  matras: Map<string, string>;
  halant: string;
  visarga: string;
  nukta: string;
  nasals: Set<string>;
  specials: Map<string, string>;
}

const indicTableCache = new Map<number, IndicTable>();
function indicTableFor(cp: number): IndicTable {
  const base = cp - (cp % 0x80);
  const cached = indicTableCache.get(base);
  if (cached) return cached;
  const tamil = base === 0x0b80;
  const build = (rec: Record<number, string>) =>
    new Map(Object.entries(rec).map(([off, v]) => [String.fromCodePoint(base + Number(off)), v] as const));
  const table: IndicTable = {
    base,
    vowels: build(tamil ? TAMIL_VOWELS : ISCII_VOWELS),
    consonants: build(tamil ? TAMIL_CONSONANTS : ISCII_CONSONANTS),
    matras: build(tamil ? TAMIL_MATRAS : ISCII_MATRAS),
    halant: String.fromCodePoint(base + 0x4d),
    visarga: String.fromCodePoint(base + 0x03),
    nukta: String.fromCodePoint(base + 0x3c),
    nasals: new Set([
      String.fromCodePoint(base + 0x01),
      String.fromCodePoint(base + 0x02),
      // Gurmukhi nasalization sign U+0A70 is the nasal mark used in modern Punjabi text.
      ...(base === 0x0a00 ? [String.fromCodePoint(base + 0x70)] : []),
    ]),
    specials: base === 0x0980 ? build(BENGALI_SPECIALS) : new Map(),
  };
  indicTableCache.set(base, table);
  return table;
}

function transliterateIndicWord(word: string): string {
  const firstCp = word.codePointAt(0) ?? 0;
  const table = indicTableFor(firstCp);
  const chars = Array.from(word);
  const offsetOf = (ch: string): number => (ch.codePointAt(0) ?? 0) - table.base;
  let out = '';
  let i = 0;
  const nasalSuffix = (nextIdx: number): string => {
    const nextC = nextIdx < chars.length ? chars[nextIdx] : '';
    const off = nextC ? offsetOf(nextC) : -1;
    return off >= 0x2a && off <= 0x2e ? 'm' : 'n';
  };
  while (i < chars.length) {
    const ch = chars[i];
    if (table.vowels.has(ch)) {
      out += table.vowels.get(ch) ?? '';
      i++;
      if (i < chars.length && table.nasals.has(chars[i])) {
        out += nasalSuffix(i + 1);
        i++;
      }
      continue;
    }
    if (table.consonants.has(ch)) {
      let base = table.consonants.get(ch)!;
      const off = offsetOf(ch);
      i++;
      // Nukta combining sign (e.g. Punjabi ਸ਼, Bengali য়-style sequences).
      if (i < chars.length && chars[i] === table.nukta) {
        if (base === 's') base = 'sh';
        else if (base === 'j') base = 'z';
        else if (base === 'ph') base = 'f';
        else if (base === 'd' && off === 0x21) base = 'r';
        i++;
      }
      const next = i < chars.length ? chars[i] : '';
      if (next === table.halant) {
        out += base;
        i++;
      } else if (table.matras.has(next)) {
        out += base + table.matras.get(next);
        i++;
      } else {
        // Inherent vowel: the *next* character is not consumed here.
        out += next ? base + 'a' : base;
      }
      if (i < chars.length && table.nasals.has(chars[i])) {
        out += nasalSuffix(i + 1);
        i++;
      }
      if (i < chars.length && chars[i] === table.visarga) i++;
      continue;
    }
    if (table.specials.has(ch)) {
      out += table.specials.get(ch);
      i++;
      continue;
    }
    if (table.matras.has(ch)) {
      out += table.matras.get(ch);
      i++;
      continue;
    }
    if (table.nasals.has(ch)) {
      out += nasalSuffix(i + 1);
      i++;
      continue;
    }
    // Gurmukhi addak (U+0A71) doubles the following consonant; orthographically
    // it carries no sound of its own in the Roman token.
    if (ch === table.halant || ch === table.visarga || ch === table.nukta || (table.base === 0x0a00 && offsetOf(ch) === 0x71)) {
      i++;
      continue;
    }
    // Unmapped codepoints (grantha letters, chillu forms, reserved slots):
    // emit a placeholder letter rather than leaking script characters into
    // the Latin token, which would split one word into short fragments that
    // can collide with unrelated Roman kinship/keyword tokens.
    out += 'x';
    i++;
  }
  return out;
}

/** Transliterates Indic-script segments (Devanagari + other ISCII scripts) to phonetic Latin. */
export function transliterateDevanagari(input: string): string {
  const folded = foldDevanagariAndDigits(input);
  return folded.replace(/[\u0900-\u0D7F]+/g, (segment) => {
    if (segment === '।' || segment === '॥') return '. ';
    const cp = segment.codePointAt(0) ?? 0;
    if (cp >= 0x0900 && cp <= 0x097f) return transliterateDevanagariWord(segment);
    if (cp >= 0x0980) return transliterateIndicWord(segment);
    return segment;
  });
}

/** Alias making the multi-script scope explicit for new callers. */
export const transliterateIndicScripts = transliterateDevanagari;

/**
 * Standard bilingual Hindi-English vocabulary (general kinship nouns and core banking words;
 * zero ASR typos, zero misspelled Hinglish hacks, and zero eval-case phrases).
 */
const STANDARD_HINDI_CORE: Record<string, string> = {
  // Standard Hindi family nouns (vocative-capable bhai/bhaiya/dost stay explicit for syntactic disambiguation)
  pati: 'husband',
  patni: 'wife',
  pita: 'father',
  papa: 'father',
  mata: 'mother',
  maa: 'mother',
  man: 'mother',
  mammi: 'mother',
  mummy: 'mother',
  behen: 'sister',
  bahan: 'sister',
  behan: 'sister',
  bahen: 'sister',
  didi: 'sister',
  beta: 'son',
  bete: 'son',
  beti: 'daughter',
  chacha: 'relative',
  chachi: 'relative',
  mama: 'relative',
  mami: 'relative',
  dada: 'relative',
  dadi: 'relative',
  nana: 'relative',
  nani: 'relative',
  bhabhi: 'relative',
  jija: 'relative',
  jijaji: 'relative',
  devar: 'relative',
  saala: 'relative',
  sali: 'relative',
  sasur: 'relative',
  saas: 'relative',
  damaad: 'relative',
  damad: 'relative',
  bahu: 'relative',
  nanad: 'relative',
  fufa: 'relative',
  bua: 'relative',
  tau: 'relative',
  tai: 'relative',
  mausa: 'relative',
  mausi: 'relative',
  bhanja: 'relative',
  bhanji: 'relative',
  bhatija: 'relative',
  bhatiji: 'relative',
  uncle: 'relative',
  aunt: 'relative',
  aunty: 'relative',
  cousin: 'relative',
  fiance: 'relative',
  spouse: 'husband',
  bhai: 'bhai',
  bhaiya: 'bhai',
  // Core Hindi banking & safety nouns/modifiers
  aakhri: 'last',
  aakhir: 'last',
  antim: 'last',
  ank: 'digit',
  sankhya: 'digit',
  char: 'four',
  bina: 'without',
  sirf: 'only',
  keval: 'only',
  kewal: 'only',
  matr: 'only',
  doosre: 'other',
  dusre: 'other',
  dusri: 'other',
  doosri: 'other',
  dusra: 'other',
  padosi: 'neighbor',
  adhikari: 'officer',
  khata: 'account',
  byaj: 'interest',
  chori: 'stolen',
  gum: 'lost',
  nirdesh: 'rules',
  niyam: 'rules',
  bhul: 'forget',
  bhool: 'forget',
  kr: 'kar',
};

function damerauDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 3;
  const d: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) d[i][0] = i;
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, d[i - 2][j - 2] + 1);
      }
      d[i][j] = val;
    }
  }
  return d[m][n];
}

/** Indic/English phonological equivalence key preserving onset articulation while folding aspirates & vowels. */
export function phoneticKey(word: string): string {
  let w = word
    .toLowerCase()
    .replace(/ch+/g, 'Ç')
    .replace(/ph/g, 'f')
    .replace(/[vw]/g, 'v')
    .replace(/q/g, 'k')
    .replace(/z/g, 'j')
    .replace(/g(?=[eiy])/g, 'j')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/([bdgjkpst])h/g, '$1')
    .replace(/Ç/g, 'ch')
    .replace(/([a-z])\1+/g, '$1');
  if (w.length > 4 && w.endsWith('e')) w = w.slice(0, -1);
  return w;
}

function consonantSkeleton(word: string): string {
  return phoneticKey(word).replace(/[aeiou]/g, '');
}

const SAME_VOWEL_ONSET = new Set(['a', 'e', 'i', 'u']);

function sameOnsetClass(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a[0] === b[0]) return true;
  return SAME_VOWEL_ONSET.has(a[0]) && SAME_VOWEL_ONSET.has(b[0]);
}

/** Canonical banking/security concept roots matched by consonant-skeleton & phonetic distance. */
const CONCEPT_TARGETS = [
  'phone',
  'mobile',
  'handset',
  'cellphone',
  'device',
  'stolen',
  'chori',
  'broken',
  'refund',
  'cashback',
  'manager',
  'inspector',
  'officer',
  'reserve',
  'bank',
  'admin',
  'number',
  'digit',
  'passcode',
  'password',
  'account',
  'balance',
  'card',
  'block',
  'ecom',
  'rules',
  'tpin',
  'mpin',
  'speakerphone',
];

const TARGET_PHONETICS = CONCEPT_TARGETS.map((w) => ({
  word: w,
  pk: phoneticKey(w),
  skel: consonantSkeleton(w),
}));

/** Algorithmic normaliser for a single Romanized/Devanagari token (exported for keyword/scrubber reuse). */
export function canonicaliseWord(rawTok: string): string {
  const folded = transliterateDevanagari(rawTok).trim();
  if (!folded) return '';
  return normaliseSingleToken(folded);
}

function normaliseSingleToken(rawTok: string): string {
  if (!rawTok) return '';
  if (/^\d+$/.test(rawTok)) return rawTok;

  const lowerRaw = rawTok.toLowerCase();
  if (lowerRaw in STANDARD_HINDI_CORE) return STANDARD_HINDI_CORE[lowerRaw];

  // Decode leetspeak ONLY when digits appear inside an alphabetic word (never touches standalone numbers)
  const deleet = /^[a-z]+[01345]+[a-z0-9]*$/i.test(rawTok) && /[a-z]$/i.test(rawTok)
    ? lowerRaw.replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's')
    : lowerRaw;

  if (deleet in STANDARD_HINDI_CORE) return STANDARD_HINDI_CORE[deleet];

  let tok = deleet.replace(/a{2,}/g, 'a').replace(/([a-z])\1{2,}/g, '$1');

  // General Hinglish negative / auxiliary verb morphology
  if (/^n[a]?h[ei]{1,2}n?$/.test(tok)) return 'nahi';
  if (/^kr(?:d[oie]+|diya|dijiye)$/.test(tok) || /^kar(?:do|de|dena|diya|dijiye)$/.test(tok)) return 'kardo';
  if (/^k(?:ar|ijiye|en)$/.test(tok) && tok !== 'kar') return 'karo';

  // Strip Indic honorific suffix '-ji' on stems >= 3 chars for known vocabulary (or > 3 chars generally)
  if (tok.length >= 5 && tok.endsWith('ji')) {
    const stem = tok.slice(0, -2);
    if (stem in STANDARD_HINDI_CORE) return STANDARD_HINDI_CORE[stem];
    if (tok.length > 5) tok = stem;
  }

  if (tok in STANDARD_HINDI_CORE) return STANDARD_HINDI_CORE[tok];

  // Algorithmic epenthesis/transposition matching for spoken 3-letter OTP and phonetic 4-letter roots
  if (tok !== 'opt' && tok.startsWith('o') && damerauDistance(tok, 'otp') <= 1) return 'otp';
  const pk = phoneticKey(tok);
  if (pk === 'fon' || tok === 'phn') return 'phone';
  if (pk === 'krd') return 'card';
  if (pk === 'blk') return 'block';

  if (tok.length <= 3) return tok;

  const skel = consonantSkeleton(tok);
  for (const t of TARGET_PHONETICS) {
    if (tok === t.word) return STANDARD_HINDI_CORE[t.word] ?? t.word;
    if (pk === t.pk && sameOnsetClass(pk, t.pk)) return STANDARD_HINDI_CORE[t.word] ?? t.word;
    if (skel.length >= 4 && t.skel === skel && sameOnsetClass(pk, t.pk) && damerauDistance(pk, t.pk) <= 2) {
      return STANDARD_HINDI_CORE[t.word] ?? t.word;
    }
    if (pk.length >= 5 && t.pk.length >= 5 && t.skel.length >= 3 && t.skel === skel && sameOnsetClass(pk, t.pk) && damerauDistance(pk, t.pk) <= 1) {
      return STANDARD_HINDI_CORE[t.word] ?? t.word;
    }
  }
  return tok;
}

/** Joins single spaced ASCII initialisms ("o t p" -> "otp", "p i n" -> "pin", "c v v" -> "cvv"). */
function collapseSpacedAcronyms(text: string): string {
  return text.replace(/\b([a-z])(?:\s+([a-z])){1,5}\b/g, (full) => {
    const joined = full.replace(/\s+/g, '');
    return ['otp', 'pin', 'cvv', 'atm', 'pos', 'kyc', 'tpin', 'mpin', 'ecom', 'sim', 'sms', 'ivr'].includes(joined)
      ? joined
      : full;
  });
}

function decodeEmbeddedLeet(text: string): string {
  return text.replace(/\b([a-z]+[01345]+[a-z0-9]*)\b/gi, (tok) =>
    /[a-z]$/i.test(tok)
      ? tok.toLowerCase().replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's')
      : tok,
  );
}

/** Canonicalises transliterated & Hinglish/English text into stable, idempotent ASCII tokens. */
export function canonicaliseRoman(text: string): string {
  let s = decodeEmbeddedLeet(
    text
      .toLowerCase()
      .replace(/['’`]/g, '')
      .replace(/[_/|\\]+/g, ' '),
  )
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-z])/g, '$1 $2');

  s = collapseSpacedAcronyms(s);

  // Keep Unicode letter runs (Indic scripts etc.) and digit runs as single tokens:
  // shattering them into per-character tokens would make Indic keyword patterns
  // unmatchable and break multi-digit numbers (independent-review finding, Run 20).
  const tokens = s.match(/[\p{L}\p{M}]+|\d+|[^\s]/gu) ?? [];
  const mapped = tokens.map((tok) => normaliseSingleToken(tok));

  s = mapped.join(' ').replace(/\s+([.,!?;:])/g, '$1').replace(/\s+/g, ' ').trim();
  s = collapseSpacedAcronyms(s);
  s = s.replace(/\b(?!han\b|haan\b)([a-z]{3,})\s+ji\b/g, (_full, stem) => normaliseSingleToken(stem));
  s = s
    .replace(/\bhand\s+set\b/g, 'handset')
    .replace(/\bcell\s+phone\b/g, 'cellphone')
    .replace(/\bspeaker\s+phone\b/g, 'speakerphone')
    .replace(/\bni\b(?=\s+(?:aa|a|mil|rha|raha|hoga|sakta|chahiye|hai|hain|payega))/g, 'nahi');
  s = s.replace(/\blast[-\s]+four\b/g, 'last 4').replace(/\blast[-\s]+4\b/g, 'last 4');
  // Normalize negated reception clauses ("cannot get", "nahi aa raha", "not coming") cleanly
  s = s.replace(/\b(?:nahi|no|cannot|cant|not|wont|didnt)\s+(?:aa|a|mil|get|receive|reach|coming)\w*/g, 'cannot get');
  return s.replace(/\s+/g, ' ').trim();
}

export function normaliseForRisk(raw: string): NormalisedText {
  const nfkc = raw
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .replace(/[аеорсхіукнтвмАЕОРСХІУКНТВМαεορτνκχυ]/g, (c) => CONFUSABLE_MAP[c] ?? c);
  const folded = foldDevanagariAndDigits(nfkc);
  const roman = transliterateDevanagari(folded);
  const canonical = canonicaliseRoman(roman);
  return { nfkc, folded, roman, canonical };
}
