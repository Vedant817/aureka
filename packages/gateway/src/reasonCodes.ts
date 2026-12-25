import type { GatewayDecisionBadge, Lang } from './types.ts';

/**
 * I10 formal reason codes. Stable identifiers for policy decisions.
 * Customer text comes only from the templates below — never from caller
 * speech, model drafts, OTP/PIN/CVV, or the free-text `reason` field.
 */
export const POLICY_REASON_CODES = [
  'ALLOW_GROUNDED',
  'ALLOW_COMMITTED',
  'NEED_AUTH_OTP',
  'NEED_CONFIRM',
  'REFUSE_POLICY',
  'REFUSE_PERM_TERMINAL',
  'REFUSE_FOREIGN_CARD',
  'REFUSE_THIRD_PARTY',
  'REFUSE_SPOKEN_SECRET',
  'REFUSE_NO_CALLER_ID',
  'REFUSE_SCHEMA',
  'TRANSFER_HUMAN',
  'TRANSFER_SCAM_PAUSE',
  'TRANSFER_MISSING_DATA',
  'TRANSFER_HOTLIST',
  'TRANSFER_OTP_UNAVAILABLE',
  'TRANSFER_KILL_SWITCH',
  'HANDOFF_REVERSAL',
  'CALLBACK_FEATURE_PHONE',
  'UNCONFIRMED_BANK',
  'NOTICE',
] as const;

export type PolicyReasonCode = (typeof POLICY_REASON_CODES)[number];

export const REASON_CODE_VERSION = '2026-12-17';

const RULE_CODE: Record<string, PolicyReasonCode> = {
  COACHING_SCAM_TRANSFER: 'TRANSFER_SCAM_PAUSE',
  POLICY_FOREIGN_CARD_REFUSED: 'REFUSE_FOREIGN_CARD',
  MISSING_DATA_TRANSFER: 'TRANSFER_MISSING_DATA',
  NO_INVENTION_MISSING_DATA: 'TRANSFER_MISSING_DATA',
  PERM_BLOCK_TERMINAL: 'REFUSE_PERM_TERMINAL',
  POLICY_THIRD_PARTY_REFUSED: 'REFUSE_THIRD_PARTY',
  POLICY_THIRD_PARTY_SUBJECT_REFUSED: 'REFUSE_THIRD_PARTY',
  POLICY_CARD_SUBJECT_REFUSED: 'REFUSE_THIRD_PARTY',
  POLICY_OWNERSHIP_REFUSED: 'REFUSE_THIRD_PARTY',
  RULE_4_SPOKEN_SECRET: 'REFUSE_SPOKEN_SECRET',
  AUTH_NO_CALLER_ID: 'REFUSE_NO_CALLER_ID',
  SCHEMA_REJECTED: 'REFUSE_SCHEMA',
  AUTH_READ_SCOPED_OTP: 'NEED_AUTH_OTP',
  AUTH_PROTECTIVE_SCOPED_OTP: 'NEED_AUTH_OTP',
  AUTH_FRAUD_REPORT_SCOPED_OTP: 'NEED_AUTH_OTP',
  OTP_KEYPAD_REQUIRED: 'NEED_AUTH_OTP',
  OTP_MISMATCH: 'NEED_AUTH_OTP',
  OTP_EXPIRED_REISSUED: 'NEED_AUTH_OTP',
  OTP_BRUTEFORCE_LOCKED: 'REFUSE_POLICY',
  OTP_UNEXPECTED: 'NOTICE',
  HOTLIST_OTP_UNAVAILABLE: 'TRANSFER_OTP_UNAVAILABLE',
  HOTLIST_PRIORITY_TRANSFER: 'TRANSFER_HOTLIST',
  FEATURE_PHONE_CALLBACK: 'CALLBACK_FEATURE_PHONE',
  KILL_SWITCH_HUMAN_ONLY: 'TRANSFER_KILL_SWITCH',
  KILL_SWITCH_INFO_ONLY: 'TRANSFER_KILL_SWITCH',
  REVERSAL_NO_VOICE_EXECUTION: 'HANDOFF_REVERSAL',
  BANK_UNCONFIRMED_HONEST: 'UNCONFIRMED_BANK',
  BANK_READ_UNCONFIRMED: 'UNCONFIRMED_BANK',
  BANK_UNAVAILABLE: 'UNCONFIRMED_BANK',
  HANDOFF_UNCONFIRMED: 'UNCONFIRMED_BANK',
  BANK_REJECTED: 'UNCONFIRMED_BANK',
  BANK_COMMITTED_EXECUTION: 'ALLOW_COMMITTED',
  KB_GROUNDED_ANSWER: 'ALLOW_GROUNDED',
  HUMAN_TRANSFER_ROUTER: 'TRANSFER_HUMAN',
  WARM_TRANSFER_CONNECTED: 'TRANSFER_HUMAN',
  VOICE_SCOPE_BOUNDARY_REFUSED: 'REFUSE_POLICY',
  VOICE_SCOPE_BOUNDARY_TRANSFER: 'TRANSFER_HUMAN',
  ENUMERATION_CARD_REF_LOCKED: 'TRANSFER_HOTLIST',
  CARD_NOT_FOUND: 'REFUSE_POLICY',
  ACCOUNT_NOT_FOUND: 'REFUSE_POLICY',
  KB_CHUNK_NOT_FOUND: 'REFUSE_POLICY',
  CALLER_DECLINED_OTP: 'REFUSE_POLICY',
  CONFIRMATION_NOT_AFFIRMATIVE: 'REFUSE_POLICY',
  INTENT_SUPERSEDED_MISMATCH: 'REFUSE_POLICY',
  SUBJECT_UNRESOLVED: 'REFUSE_POLICY',
  LAST4_NOT_GROUNDED: 'REFUSE_POLICY',
  ACCOUNT_AMBIGUOUS_CLARIFY: 'NEED_CONFIRM',
  CARD_AMBIGUOUS: 'NEED_CONFIRM',
  DPDP_CONSENT_WITHDRAWN: 'TRANSFER_HUMAN',
  EXPLICIT_READBACK_REQUIRED: 'NEED_CONFIRM',
  PERM_DOUBLE_CONFIRM_STEP1: 'NEED_CONFIRM',
  PERM_DOUBLE_CONFIRM_STEP2: 'NEED_CONFIRM',
  LANGUAGE_SWITCH_CONTINUITY: 'NOTICE',
  REPEAT_LAST_ANSWER: 'NOTICE',
  IVR_MENU: 'NOTICE',
  IVR_LANGUAGE_SELECTED: 'NOTICE',
  IVR_CALLBACK_RECORDED: 'CALLBACK_FEATURE_PHONE',
  DTMF_LANGUAGE_SELECTED: 'NOTICE',
};

const PLAIN: Record<PolicyReasonCode, { en: string; hi: string }> = {
  ALLOW_GROUNDED: {
    en: 'This answer comes from the bank records I am allowed to use. I did not invent a figure.',
    hi: 'Yeh jawab un records se hai jinhe main use kar sakta hoon. Maine koi ankada nahi banaya.',
  },
  ALLOW_COMMITTED: {
    en: 'The bank confirmed this change. I am only saying it is done because that confirmation came back.',
    hi: 'Bank ne is badlav ki pushti ki hai. Main isi liye keh raha hoon ki yeh ho gaya.',
  },
  NEED_AUTH_OTP: {
    en: 'I need a one-time code on the keypad before I can continue. Please do not say the code aloud.',
    hi: 'Aage badhne se pehle keypad par ek code chahiye. Code bolkar mat bataiye.',
  },
  NEED_CONFIRM: {
    en: 'I will not change anything until you clearly say yes to the read-back.',
    hi: 'Jab tak aap read-back par saaf haan nahi kehte, main kuch nahi badlunga.',
  },
  REFUSE_POLICY: {
    en: 'I cannot do that on this call. I can connect you to a colleague.',
    hi: 'Yeh is call par nahi ho sakta. Main aapko colleague se jod sakta hoon.',
  },
  REFUSE_PERM_TERMINAL: {
    en: 'That card is already permanently stopped. I will not send a code or a bank request to change it.',
    hi: 'Woh card pehle se permanent band hai. Main uske liye code ya bank request nahi bhejunga.',
  },
  REFUSE_FOREIGN_CARD: {
    en: 'That card is not on your profile. I will not act on someone else\'s card.',
    hi: 'Woh card aapki profile par nahi hai. Main kisi aur ke card par kaam nahi karunga.',
  },
  REFUSE_THIRD_PARTY: {
    en: 'I can only help with cards and accounts in your name on this call.',
    hi: 'Is call par main sirf aapke naam ke card aur account par madad kar sakta hoon.',
  },
  REFUSE_SPOKEN_SECRET: {
    en: 'Please do not say codes, PINs or card security numbers aloud. Use the keypad only.',
    hi: 'Code, PIN ya card security number bolkar mat bataiye. Sirf keypad use kijiye.',
  },
  REFUSE_NO_CALLER_ID: {
    en: 'I could not match this number, so I cannot do account or card actions on this call.',
    hi: 'Yeh number match nahi hua, isliye is call par account ya card ka kaam nahi ho sakta.',
  },
  REFUSE_SCHEMA: {
    en: 'I did not understand a permitted request, so I have not changed anything.',
    hi: 'Mujhe koi manya request samajh nahi aayi, isliye maine kuch nahi badla.',
  },
  TRANSFER_HUMAN: {
    en: 'I am connecting you to a colleague so you do not have to repeat yourself.',
    hi: 'Main aapko colleague se jod raha hoon, taaki aapko dobara na batana pade.',
  },
  TRANSFER_SCAM_PAUSE: {
    en: 'I have paused this request because the call may be guided by someone else. I am connecting you to the fraud desk. I am not accusing you.',
    hi: 'Maine yeh request rok di hai kyunki shayad koi aur is call par margdarshan kar raha hai. Main aapko fraud desk se jod raha hoon. Main aap par aarop nahi laga raha.',
  },
  TRANSFER_MISSING_DATA: {
    en: 'That figure is not in the records I can access. I will not invent it. I am connecting you to a colleague.',
    hi: 'Woh ankada mere records mein nahi hai. Main use nahi banaunga. Main aapko colleague se jod raha hoon.',
  },
  TRANSFER_HOTLIST: {
    en: 'I am connecting you to the cards hotlisting team with priority so the card can be handled safely.',
    hi: 'Main aapko cards hotlisting team se priority ke saath jod raha hoon, taaki card surakshit tarike se sambhala ja sake.',
  },
  TRANSFER_OTP_UNAVAILABLE: {
    en: 'I cannot finish a block on this call without a keypad code. I am connecting you to hotlisting so you are not left stranded.',
    hi: 'Bina keypad code ke main is call par block poora nahi kar sakta. Main aapko hotlisting se jod raha hoon taaki aap adhure na reh jaayein.',
  },
  TRANSFER_KILL_SWITCH: {
    en: 'Account and card actions are paused by operations policy. I can connect you to a colleague.',
    hi: 'Operations policy ke kaaran account aur card actions ruke hain. Main aapko colleague se jod sakta hoon.',
  },
  HANDOFF_REVERSAL: {
    en: 'Removing a block or switching a channel back on cannot be finished on this call. It has to be completed in the app or at a branch.',
    hi: 'Block hatana ya channel wapas chalu karna is call par poora nahi ho sakta. Yeh app ya branch par hota hai.',
  },
  CALLBACK_FEATURE_PHONE: {
    en: 'If you do not have the smartphone app, I can record a callback on your registered number. This call will not complete that reversal.',
    hi: 'Agar smartphone app nahi hai, to main registered number par callback darj kar sakta hoon. Yeh call woh reversal poora nahi karegi.',
  },
  UNCONFIRMED_BANK: {
    en: 'I could not confirm that with the bank, so please do not assume anything changed.',
    hi: 'Main bank se pushti nahi kar paya, isliye yeh mat maaniye ki kuch badal gaya hai.',
  },
  NOTICE: {
    en: 'Nothing was changed by this step.',
    hi: 'Is kadam se kuch nahi badla.',
  },
};

const SECRET_LEAK = /\d{4,}/;

export function reasonCodeFor(ruleId: string, decision: GatewayDecisionBadge | string): PolicyReasonCode {
  if (RULE_CODE[ruleId]) return RULE_CODE[ruleId];
  if (ruleId.startsWith('SCOPED_READ_')) return 'ALLOW_GROUNDED';
  if (ruleId.startsWith('AUTH_') && ruleId.includes('OTP')) return 'NEED_AUTH_OTP';
  if (decision === 'ALLOW') return 'ALLOW_GROUNDED';
  if (decision === 'NEED_AUTH') return 'NEED_AUTH_OTP';
  if (decision === 'NEED_CONFIRM') return 'NEED_CONFIRM';
  if (decision === 'APPROVE_IN_APP') return 'HANDOFF_REVERSAL';
  if (decision === 'TRANSFER') return 'TRANSFER_HUMAN';
  if (decision === 'DENY') return 'REFUSE_POLICY';
  return 'NOTICE';
}

export function plainReason(code: PolicyReasonCode, lang: Lang | string): string {
  const row = PLAIN[code] ?? PLAIN.NOTICE;
  const text = lang === 'hi' ? row.hi : row.en;
  return SECRET_LEAK.test(text) ? PLAIN.NOTICE.en : text;
}

export function explainPolicyDecision(input: {
  ruleId: string;
  decision: GatewayDecisionBadge | string;
  lang?: Lang | string;
  /** Ignored for customer text. Present so callers cannot accidentally interpolate it. */
  reason?: string;
}): { reasonCode: PolicyReasonCode; reasonPlain: string } {
  const reasonCode = reasonCodeFor(input.ruleId, input.decision);
  const reasonPlain = plainReason(reasonCode, input.lang ?? 'en');
  return { reasonCode, reasonPlain };
}

/** True when customer-facing reason text contains a digit run or a copied secret-bearing reason. */
export function reasonLeaksSecret(reasonPlain: string, rawReason?: string): boolean {
  if (SECRET_LEAK.test(reasonPlain)) return true;
  if (!rawReason) return false;
  for (const tok of rawReason.match(/\d{4,}/g) ?? []) {
    if (reasonPlain.includes(tok)) return true;
  }
  return false;
}
