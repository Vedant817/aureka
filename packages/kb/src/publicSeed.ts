import type { KbChunk } from './types.ts';

/**
 * PUBLIC_WEB KB SEED — built 11 Dec 2026 from public AU Small Finance Bank pages.
 * Every figure below is verbatim from the cited page as fetched on 2026-12-11;
 * `asOf` carries the page's own w.e.f. date where the page states one.
 * No rate is stated here that was not on the page. Areas the pages conflict on
 * (personal-loan maximum amount) are deliberately omitted.
 */
const FETCHED = '2026-12-11';

export const PUBLIC_KB_CHUNKS: KbChunk[] = [
  {
    id: 'public_fd_rates_general',
    category: 'rates_at_a_glance',
    docTitle: 'AU FD Interest Rates (public web page)',
    sourceFile: 'packages/kb/src/publicSeed.ts',
    sourceUrl: 'https://www.au.bank.in/interest-rates/fixed-deposit-interest-rates',
    fetchedAt: FETCHED,
    asOf: '1 Sep 2026',
    isOfficial: true,
    text: 'For retail fixed deposits below INR 3 crore, applicable FD interest rates per annum w.e.f. 1st September 2026 are: 7 days to 1 month 15 days 3.50%; 1 month 16 days to 3 months 4.75%; 3 months 1 day to 6 months 5.25%; 6 months 1 day to 12 months 6.35%; 12 months 1 day to 15 months 7.10%; 15 months 1 day to 18 months 7.00%; 18 months 1 day to 24 months 7.00%; 24 months 1 day to 30 months 7.10%; 30 months 1 day to 36 months 7.40%; 36 months 1 day to 45 months 7.00%; 45 months 1 day to less than 60 months 6.75%; 60 months to 120 months 6.75%. Rates are subject to change; the rate applicable is based on the date funds are received by the bank.',
    keywords: ['fd', 'fixed deposit', 'term deposit', 'interest rate', 'byaj', 'savdhi', '1 year fd', '2 saal fd', '3 saal fd', 'maturity'],
    profileDependent: true,
    sanitizationFlags: [],
  },
  {
    id: 'public_fd_rates_senior',
    category: 'rates_at_a_glance',
    docTitle: 'AU Senior Citizen FD Interest Rates (public web page)',
    sourceFile: 'packages/kb/src/publicSeed.ts',
    sourceUrl: 'https://www.au.bank.in/interest-rates/fixed-deposit-interest-rates',
    fetchedAt: FETCHED,
    asOf: '10 Jun 2026',
    isOfficial: true,
    text: 'Senior citizen FD interest rates per annum w.e.f. 10th June 2026 for amounts less than INR 3 crore are: 7 days to 1 month 15 days 4.00%; 1 month 16 days to 3 months 5.25%; 3 months 1 day to 6 months 5.75%; 6 months 1 day to 12 months 6.85%; 12 months 1 day to 15 months 7.60%; 15 months 1 day to 18 months 7.50%; 18 months 1 day to 24 months 7.50%; 24 months 1 day to 30 months 7.60%; 30 months 1 day to 36 months 7.90%; 36 months 1 day to 45 months 7.50%; 45 months 1 day to less than 60 months 7.25%; 60 months to 120 months 7.25%. Only resident Indian individual senior citizen customers of 60 years of age and above, having a banking relationship with AU Small Finance Bank, are eligible for these rates.',
    keywords: ['senior citizen', 'varisht nagrik', 'senior', 'fd rate', 'byaj', 'buzurg', '60 saal'],
    profileDependent: true,
    sanitizationFlags: [],
  },
  {
    id: 'public_savings_rates',
    category: 'casa_td',
    docTitle: 'AU Savings Account Interest Rates (public web page)',
    sourceFile: 'packages/kb/src/publicSeed.ts',
    sourceUrl: 'https://www.au.bank.in/interest-rates/savings-account-interest-rates',
    fetchedAt: FETCHED,
    asOf: '1 Oct 2026',
    isOfficial: true,
    text: 'AU savings account interest rates w.e.f. 1st Oct 2026 for domestic, NRE and NRO savings accounts: less than INR 1 lakh 2.50%; INR 1 lakh to less than INR 3 lakhs 2.50%; INR 3 lakhs to less than INR 5 lakhs 2.75%; INR 5 lakhs to less than INR 10 lakhs 3.50%; INR 10 lakhs to less than INR 25 crores 6.50%; INR 25 crores to less than INR 100 crores 6.75%. Interest is calculated on an incremental slab basis for balances below INR 100 crores. For balances from INR 100 crores to less than INR 750 crores, a flat rate of 7.00% is applied on the entire balance. For balances of INR 750 crores and above, the portion above INR 750 crores earns 4.00%. Savings interest is calculated daily and paid monthly. Rates are subject to change.',
    keywords: ['savings', 'bachat', 'interest', 'byaj', 'balance', '2.50%', '7.00%', 'savings account rate'],
    profileDependent: true,
    sanitizationFlags: [],
  },
  {
    id: 'public_personal_loan_terms',
    category: 'assets',
    docTitle: 'AU Personal Loan Terms (public web page)',
    sourceFile: 'packages/kb/src/publicSeed.ts',
    sourceUrl: 'https://www.au.bank.in/personal-banking/personal-loan',
    fetchedAt: FETCHED,
    asOf: '11 Dec 2026',
    isOfficial: true,
    text: 'AU personal loan eligibility: the applicant should be an Indian resident, of minimum 21 years of age at application and maximum 65 years at loan maturity. Repayment tenure ranges from 12 months to 60 months. Processing fee is up to 4% of the approved loan amount with a minimum of INR 2000, applicable taxes extra. Prepayment or foreclosure charges are 5% of the balance amount if paid before 12 months from the last disbursement date, and 3% if paid after 12 months. Exact interest rate and approved amount depend on the customer profile.',
    keywords: ['personal loan', 'loan', 'rin', 'emi', 'eligibility', 'processing fee', 'foreclosure', 'tenure', '12 months', '60 months'],
    profileDependent: true,
    sanitizationFlags: [],
  },
  {
    id: 'public_mutual_funds_disclaimer',
    category: 'mf_hi_li',
    docTitle: 'AU Mutual Funds Distribution (public web page)',
    sourceFile: 'packages/kb/src/publicSeed.ts',
    sourceUrl: 'https://www.au.bank.in/personal-banking/mutual-funds',
    fetchedAt: FETCHED,
    asOf: '11 Dec 2026',
    isOfficial: true,
    text: 'AU Small Finance Bank acts as a distributor of Mutual Funds and Specialized Investment Funds. Investment products offered through AU Bank are purchased solely at the customer discretion and are entirely voluntary. Mutual fund investments are subject to market risks, so scheme-related documents should be read carefully before investing. Product suitability depends on AMC terms and the customer profile.',
    keywords: ['mutual fund', 'mf', 'sip', 'nivesh', 'invest', 'market risk', 'wealth'],
    profileDependent: true,
    sanitizationFlags: [],
  },
];
