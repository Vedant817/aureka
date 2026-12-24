import type { KbChunk, KbProvenance } from './types.ts';
import { PUBLIC_KB_CHUNKS } from './publicSeed.ts';

/**
 * SYNTHETIC / PLACEHOLDER KB SEED.
 * Contains ONLY structural product/card-mapping facts explicitly written in the UC3 problem
 * statement PDF and the qualitative placeholder descriptions from eval/archive/gateway/src/mockdata.ts.
 *
 * ZERO interest rates, fees, or charges are invented here. Grounded figures come only from
 * PUBLIC_KB_CHUNKS (public AU pages, fetched 2026-12-11, see publicSeed.ts) or from an official
 * pack imported later via `npm run kb:load -- <path>`. Exact rate queries with no official/public
 * chunk loaded still refuse and transfer rather than invent.
 */
const PLACEHOLDER_KB_CHUNKS: KbChunk[] = [
  {
    id: 'fd_rates',
    category: 'rates_at_a_glance',
    docTitle: 'Rates at a Glance (SYNTHETIC PLACEHOLDER — official PDF not yet loaded)',
    sourceFile: 'packages/kb/src/syntheticSeed.ts',
    asOf: '23 Apr 2026',
    isOfficial: false,
    text: 'Fixed deposit interest rates depend on the tenure you choose, and senior citizens receive an additional interest rate tier. Official Rates at a Glance (23 Apr 2026) numeric slabs are not loaded in this workspace yet.',
    keywords: ['fd', 'fixed deposit', 'term deposit', 'interest', 'rate', 'senior citizen', 'tenure', 'saal', 'year', 'byaj', 'varisht'],
    profileDependent: true,
    sanitizationFlags: [],
  },
  {
    id: 'casa_charges',
    category: 'casa_td',
    docTitle: 'CASA & Term Deposits KB (SYNTHETIC PLACEHOLDER)',
    sourceFile: 'packages/kb/src/syntheticSeed.ts',
    asOf: '23 Apr 2026',
    isOfficial: false,
    text: 'AU Small Finance Bank offers savings account variants including BSBDA, Vikaas, Digital, Value, Platinum, and Royale. Account charges and minimum balance requirements depend on the account variant and your customer profile.',
    keywords: ['savings', 'casa', 'charges', 'minimum balance', 'amb', 'mab', 'bsbda', 'vikaas', 'digital', 'value', 'platinum', 'royale', 'bachat'],
    profileDependent: true,
    sanitizationFlags: [],
  },
  {
    id: 'bsbda_zero_balance',
    category: 'casa_td',
    docTitle: 'CASA & Term Deposits KB — Zero Balance Product Mapping (UC3 Data Dictionary)',
    sourceFile: 'packages/kb/src/syntheticSeed.ts',
    asOf: '23 Apr 2026',
    isOfficial: false,
    text: 'For customers looking for a zero-balance or basic savings option, AU offers BSBDA (Basic Savings Bank Deposit Account) alongside Vikaas, mapped to a RuPay Classic debit card. Final terms and eligibility depend on your profile.',
    keywords: ['zero balance', 'zero-balance', 'bsbda', 'vikaas', 'rupay classic', 'basic savings', 'recommend', 'account chahiye'],
    profileDependent: true,
    sanitizationFlags: [],
  },
  {
    id: 'debit_card_variants',
    category: 'casa_td',
    docTitle: 'Account-to-Debit-Card Mapping (UC3 Data Dictionary)',
    sourceFile: 'packages/kb/src/syntheticSeed.ts',
    asOf: '23 Apr 2026',
    isOfficial: false,
    text: 'AU savings account to debit card mapping: BSBDA and Vikaas map to RuPay Classic; Digital maps to RuPay Platinum; Value maps to Visa Gold; Platinum maps to Platinum Debit Card; Royale maps to Royale Debit Card. Card benefits such as lounge access depend on your card variant and profile.',
    keywords: ['debit card', 'variant', 'lounge', 'airport lounge', 'rupay', 'visa gold', 'platinum', 'royale', 'card benefit', 'recommend'],
    profileDependent: true,
    sanitizationFlags: [],
  },
  {
    id: 'card_controls',
    category: 'casa_td',
    docTitle: 'Card Control Policy Summary',
    sourceFile: 'packages/kb/src/syntheticSeed.ts',
    asOf: '23 Apr 2026',
    isOfficial: false,
    text: 'You can temporarily block a lost card, permanently block a compromised card, and switch ECOM, POS, and ATM channels off by phone after verification. Unblocking a temporary block or switching a channel back on is completed in the AU 0101 app or at a branch, never on a voice call.',
    keywords: ['card', 'block', 'unblock', 'ecom', 'pos', 'atm', 'toggle', 'online', 'channel', 'permanent', 'temporary'],
    profileDependent: false,
    sanitizationFlags: [],
  },
  {
    id: 'assets_loans',
    category: 'assets',
    docTitle: 'Assets KB — Loans Overview (SYNTHETIC PLACEHOLDER)',
    sourceFile: 'packages/kb/src/syntheticSeed.ts',
    asOf: '23 Apr 2026',
    isOfficial: false,
    text: 'AU provides loans including vehicle, MSME, gold, and home loans. On voice, verified callers can check their EMI amount, EMIs paid, EMIs remaining, and next due date. Exact foreclosure quotes and interest revisions depend on your profile and are handled by the Loans Servicing team.',
    keywords: ['loan', 'emi', 'vehicle', 'msme', 'gold loan', 'home loan', 'foreclosure', 'interest', 'assets', 'eligibility'],
    profileDependent: true,
    sanitizationFlags: [],
  },
  {
    id: 'mf_hi_li_overview',
    category: 'mf_hi_li',
    docTitle: 'MF, Health Insurance, Life Insurance & 3-in-1 KB (SYNTHETIC PLACEHOLDER)',
    sourceFile: 'packages/kb/src/syntheticSeed.ts',
    asOf: '23 Apr 2026',
    isOfficial: false,
    text: 'AU Wealth offers mutual funds, health insurance, life insurance, and 3-in-1 account services. Product suitability, policy coverage, and eligibility depend on the insurer or AMC terms and your customer profile. Connect with Wealth & Insurance for personalised advice.',
    keywords: ['mutual fund', 'mf', 'health insurance', 'life insurance', '3-in-1', 'wealth', 'insurance', 'bima', 'sip', 'eligibility'],
    profileDependent: true,
    sanitizationFlags: [],
  },
];

/**
 * Default loaded KB for the prototype: public-AU grounded chunks first (official,
 * retriever prefers them for exact rates), then the qualitative placeholders.
 * Still no invented figures: placeholder chunks contain zero rates/charges.
 */
export const SYNTHETIC_KB_CHUNKS: KbChunk[] = [...PUBLIC_KB_CHUNKS, ...PLACEHOLDER_KB_CHUNKS];

export const SYNTHETIC_KB_PROVENANCE: KbProvenance = {
  sourceKind: 'SYNTHETIC_KB_SEED',
  loadedAt: '2026-12-11T00:00:00.000Z',
  chunkCount: SYNTHETIC_KB_CHUNKS.length,
  flaggedChunks: 0,
  categoriesPresent: ['rates_at_a_glance', 'casa_td', 'assets', 'mf_hi_li'],
};
