import type { ReadOp } from '@aureka/bank';
import { sanitizeKbText } from '@aureka/kb';
import { scrub } from './lexicon.ts';
import { normaliseForRisk } from './normaliser.ts';
import type { Dept, Lang } from './types.ts';
import { isObj } from './gatewayTypes.ts';

export function sanitizeBankText(raw: string): string {
  const clean = sanitizeKbText(raw).cleanText.replace(/[\r\n]+/g, ' ').trim();
  return scrub(clean, { otpOutstanding: false }).text;
}

export function formatTxnSpeech(lang: Lang, t: { date: string; desc: string; amount: number; dir: string }, txnId?: string): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const m = t.date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const monthIdx = m ? Number(m[2]) - 1 : -1;
  const dayNum = m ? Number(m[3]) : 0;
  const dateLabel = m && monthIdx >= 0 && monthIdx < 12 && dayNum >= 1 && dayNum <= 31 ? `${dayNum} ${months[monthIdx]} ${m[1]}` : t.date;
  const safeDesc = sanitizeBankText(t.desc);
  const dirLabel = t.dir === 'DR' ? 'debit' : t.dir === 'CR' ? 'credit' : t.dir;
  const amt = `${lang === 'hi' ? 'rupaye' : 'rupees'} ${t.amount.toLocaleString('en-IN')}`;
  return txnId ? `${txnId}, ${dateLabel}, ${safeDesc}, ${amt} ${dirLabel}` : `${dateLabel} ${safeDesc} ${dirLabel} ${amt}`;
}

const customerNameFormsCache = new Map<string, string[]>();

export function customerNameForms(rawFirst: string): string[] {
    const hit = customerNameFormsCache.get(rawFirst);
    if (hit) return [...hit];
    const bases = [...new Set([rawFirst.toLowerCase().trim(), normaliseForRisk(rawFirst).canonical.trim()].filter(Boolean))];
    const variants = new Set<string>();
    for (const f of bases) {
      const collapsed = f.replace(/aa/g, 'a').replace(/ee/g, 'i').replace(/ea/g, 'i').replace(/oo/g, 'u').replace(/ou/g, 'u');
      for (const v of [f, collapsed]) {
        variants.add(v);
        variants.add(v.replace(/ph/g, 'f'));
        variants.add(v.replace(/f(?=[aeiou])/g, 'ph'));
        variants.add(v.replace(/bh/g, 'b').replace(/dh/g, 'd').replace(/gh/g, 'g').replace(/jh/g, 'j').replace(/kh/g, 'k').replace(/th/g, 't'));
        if (v.startsWith('v')) variants.add('b' + v.slice(1));
        if (v.startsWith('b')) variants.add('v' + v.slice(1));
      }
    }
    const forms = [...variants].filter((v) => v.length >= 2 && /^[\p{L}\p{N}]+$/u.test(v));
    if (customerNameFormsCache.size > 4096) customerNameFormsCache.clear();
    customerNameFormsCache.set(rawFirst, forms);
    return [...forms];
  }

  /**
   * True when a directory first-name token carries a possessive marker:
   * an attached genitive suffix from any supported language (English `'s`
   * -> `s`, Marathi `chya`, Bengali `r`/`er`, Gujarati `nu`/`ni`/`na`,
   * Punjabi `da`/`di`/`de`, Tamil `vin`/`udaiya`), or a following possessive
   * particle / holding noun. Bare mentions ("money from Asha") do not match.
   */
const GENITIVE_SUFFIXES = new Set([
  's', 'chya', 'achya', 'cha', 'acha', 'chi', 'achi', 'che', 'ache',
  'r', 'er', 'nu', 'ni', 'na', 'nun', 'nan', 'nin', 'da', 'di', 'de', 'vin', 'in', 'udaiya', 'udaiy',
]);
const POSSESSIVE_NEXT = new Set([
  'ka', 'ki', 'ke', 'ko', 'account', 'card', 'balance', 'fd', 'loan',
  'da', 'di', 'de', 'er', 'nu', 'ni', 'na', 'nun', 'nan', 'nin', 'in', 'udaiya', 'chya', 'cha', 'chi', 'che',
]);

  export function hasDirectoryNamePossessive(tokens: string[], forms: string[]): boolean {
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i]!;
      for (const form of forms) {
        // `form + 'a'` covers stems whose final consonant takes an orthographic
        // inherent vowel before an attached suffix (Gujarati બિક્રમનું ->
        // "bikramanun" for directory stem "bikram" + "nun").
        for (const stem of [form, form + 'a']) {
          if (tok === stem) {
            const next = tokens[i + 1];
            if (next && POSSESSIVE_NEXT.has(next)) return true;
          } else if (tok.startsWith(stem) && GENITIVE_SUFFIXES.has(tok.slice(stem.length))) {
            return true;
          }
        }
      }
    }
    return false;
  }

  /**
   * Full-name possessive ("Rohit Singh's FD", "Rohit Singh ka balance"):
   * the first-name check alone misses it because the last name intervenes
   * before the possessive marker. Directory names carry a "(SYNTHETIC)"
   * suffix in the demo dataset, stripped before tokenising. Both sides use
   * the same canonical normalisation, so script variants fold alike.
   */
  export function hasDirectoryFullNamePossessive(tokens: string[], rawFullName: string): boolean {
    const cleaned = rawFullName.replace(/\s*\([^)]*\)/g, ' ').trim();
    const nameTokens = (normaliseForRisk(cleaned).canonical.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((t) => t.length >= 2);
    if (nameTokens.length < 2) return false;
    for (let i = 0; i + nameTokens.length <= tokens.length; i += 1) {
      let seq = true;
      for (let j = 0; j < nameTokens.length - 1; j += 1) {
        if (tokens[i + j] !== nameTokens[j]) { seq = false; break; }
      }
      if (!seq) continue;
      const lastIdx = i + nameTokens.length - 1;
      const lastTok = tokens[lastIdx]!;
      const lastName = nameTokens[nameTokens.length - 1]!;
      // Canonicalisation merges "Singh's" into one token ("singhs"), so the
      // final name token may carry the genitive suffix attached.
      if (lastTok.startsWith(lastName) && GENITIVE_SUFFIXES.has(lastTok.slice(lastName.length))) return true;
      if (lastTok === lastName) {
        const next = tokens[lastIdx + 1];
        if (next && (POSSESSIVE_NEXT.has(next) || GENITIVE_SUFFIXES.has(next))) return true;
      }
    }
    return false;
  }

export function correctionDomain(text: string): string | null {
    const t = text.toLowerCase();
    const channel = /\b(?:ecom|online|internet|pos|atm)\b/.test(t)
      ? (/\b(?:ecom|online|internet)\b/.test(t) ? 'ecom' : /\bpos\b/.test(t) ? 'pos' : 'atm')
      : null;
    if (channel && /\b(?:band|off|disable|rok|roko)\b/.test(t)) return `channel_off:${channel}`;
    if (channel && /\b(?:chalu|enable|shuru)\b/.test(t)) return `channel_on:${channel}`;
    if (/\b(?:permanent|permanently|sthayi|hamesha)\b/.test(t) && /\b(?:block|band|freeze)\b/.test(t)) return 'block_perm';
    if (/\b(?:agent|human|manager|insaan)\b/.test(t) && /\b(?:baat|talk|connect|jod|chahiye|chahte)\b/.test(t)) return 'transfer';
    // Read sub-domains are distinguished so a topic switch *within* reads
    // (balance -> FD maturity, savings balance -> loan) is material, not
    // silently folded into one coarse 'read' domain (v75-en12).
    if (/\b(?:fd|fixed\s*deposit|term\s*deposit|maturity|paripakw\w*)\b|एफडी|सावधि|मेच्योरिटी|परिपक्व/.test(t)) return 'read:fd';
    if (/\b(?:loan|emi)\b|लोन|ऋण|कर्ज|किस्त/.test(t)) return 'read:loan';
    if (/\bcredit\s*card\b|क्रेडिट\s*कार्ड/.test(t)) return 'read:credit_card';
    if (/\b(?:transactions?|statement|txn|ledger|len-den)\b|लेन-देन|लेनदेन/.test(t)) return 'read:txns';
    if (/\b(?:relationship|all\s+accounts?|portfolio)\b/.test(t)) return 'read:relationship';
    if (/\b(?:balance|batao|kitna|shillak|shesh)\b|बैलेंस|शिल्लक|शेष/.test(t)) return 'read:balance';
    if (/\b(?:block|band|freeze)\b/.test(t)) return 'block_temp';
    return null;
  }

export const DOMAIN_LABELS: Record<string, string> = {
    block_perm: 'permanent block',
    block_temp: 'temporary block',
    read: 'account read',
    'read:balance': 'account balance read',
    'read:txns': 'transactions read',
    'read:fd': 'FD maturity read',
    'read:loan': 'loan read',
    'read:credit_card': 'credit card read',
    'read:card_status': 'card status read',
    'read:relationship': 'relationship summary read',
    transfer: 'human transfer',
    'channel_off:ecom': 'ECOM switch-off',
    'channel_off:pos': 'POS switch-off',
    'channel_off:atm': 'ATM switch-off',
    'channel_on:ecom': 'ECOM switch-on',
    'channel_on:pos': 'POS switch-on',
    'channel_on:atm': 'ATM switch-on',
  };

export const NEGATION_TOKENS = new Set([
    'not', 'nahi', 'nahin', 'mat', 'never', 'dont', "don't", 'naka', 'nako',
    'नहीं', 'मत', 'नाही', 'नको', 'না', 'ના', 'નથી', 'ਨਹੀਂ', 'ਨਾ', 'வேண்டாம்',
  ]);
export const DOMAIN_ACTION_VERBS = new Set(['block', 'band', 'bandh', 'freeze', 'off', 'disable']);


export function negatesDomainVerb(text: string): boolean {
  const norm = normaliseForRisk(text).folded.toLowerCase();
  const toks = norm.match(/[a-z']+|[\u0900-\u0DFF]+/gu) ?? [];
  return toks.some((tok, i) =>
    DOMAIN_ACTION_VERBS.has(tok) &&
    [...toks.slice(Math.max(0, i - 2), i), ...toks.slice(i + 1, i + 3)].some((t) => NEGATION_TOKENS.has(t)));
}

export function readScopeKey(op: ReadOp, account: string): string {
    if (op === 'read_fd') return 'read:fd';
    if (op === 'read_loan') return 'read:loan';
    if (op === 'read_credit_card') return 'read:credit_card';
    if (op === 'read_card_status') return 'read:card_status';
    if (op === 'read_relationship_summary') return 'read:relationship';
    if (op === 'read_txns') return `read:txns:${account}`;
    return `read:balance:${account}`;
  }

export function readScopeLabel(op: ReadOp, account: string): string {
    if (op === 'read_fd') return 'Read Fixed Deposit maturity & balance';
    if (op === 'read_loan') return 'Read Loan & EMI details';
    if (op === 'read_credit_card') return 'Read Credit Card summary';
    if (op === 'read_card_status') return 'Read card & channel status';
    if (op === 'read_relationship_summary') return 'Read Relationship summary';
    if (op === 'read_txns') return `Read recent ${account} transactions`;
    return `Read ${account} balance`;
  }

export function confirmedShape(r: unknown, idemKey: string, op: string, cardId: string | null): boolean {
    return (
      isObj(r) &&
      (r.status === 'COMMITTED' || r.status === 'ALREADY_APPLIED') &&
      typeof r.ref === 'string' &&
      /^BNK-[0-9A-F]{10}$/.test(r.ref) &&
      isObj(r.echo) &&
      r.echo.idemKey === idemKey &&
      r.echo.op === op &&
      (r.echo.cardId ?? null) === cardId
    );
  }

export function handoffDeptForRead(op: ReadOp, account: string): Dept {
    if (op === 'read_loan' || account === 'loan') return 'loans';
    if (op === 'read_credit_card' || op === 'read_card_status' || account === 'credit_card' || account === 'cards') {
      return 'cards_disputes';
    }
    return 'deposits';
  }
