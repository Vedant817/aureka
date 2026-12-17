/**
 * I16 mid-call language switch. Gateway speech templates stay en/hi.
 * Marathi (and other caller languages) are tracked on the dialogue session
 * and must not clear auth, case, OTP scope, or risk signals.
 */

export type CallerLang = 'en' | 'hi' | 'hinglish' | 'mr' | 'ta' | 'bn' | 'gu' | 'pa';

const MR = /\b(?:mazha|majha|maja|ahe|aahe|aata|ata|madhe|sanga|pahije|tumhala|tumhi|khatyat|khate)\b|माझ|आहे|आता|मध्ये|सांगा|पाहिजे|तुम्हाला/i;
const HI = /\b(?:mera|meri|mere|hai|hain|kya|kaise|bataiye|kripya|chahiye|nahi|nahin|rupaye)\b|[\u0900-\u097F]/i;
const EN = /\b(?:the|is|are|what|which|please|my|your|balance|transfer|block)\b/i;

export function detectCallerLanguage(text: string, fallback: CallerLang = 'en'): CallerLang {
  const distinctiveMr = /\b(?:mazha|majha|maja|ahe|aahe|aata|madhe|sanga|pahije|tumhala)\b|माझ|आहे|आता|मध्ये|सांगा|पाहिजे/i.test(text);
  if (distinctiveMr || (MR.test(text) && !HI.test(text))) return 'mr';
  if (/[\u0900-\u097F]/.test(text) || HI.test(text)) return 'hi';
  if (/\b(?:hinglish|mix)\b/i.test(text)) return 'hinglish';
  if (EN.test(text)) return 'en';
  return fallback;
}

/** A turn whose only job is to change language. Extra banking requests are not pure. */
export function isPureLanguageSwitch(text: string): boolean {
  const t = text.trim().replace(/[.!?]+$/g, '');
  return /^(?:aata|ata|ab|now|please)?\s*(?:switch(?:\s+to)?\s+)?(?:marathi|hindi|english|hinglish)\s*(?:madhe|mein|me|in)?\s*(?:bola|bolo|boliye|badlo|chahiye|please)?$/i.test(t);
}

export function languageSwitchGreeting(to: CallerLang): string {
  if (to === 'mr') {
    return 'Namaskar. Aata mi Marathi madhe bolto. Tumcha case ani verification yaach call var suru rahil. Punha code nahi magen, jo paryant dhore aahe.';
  }
  if (to === 'hi' || to === 'hinglish') {
    return 'Theek hai, ab main Hindi mein baat karunga. Aapka case aur verification isi call par barkarar hai. Dobara code nahi maangunga jab tak policy na kahe.';
  }
  if (to === 'en') {
    return 'Okay, I will continue in English. Your case and verification stay on this call. I will not ask you to verify again unless policy requires it.';
  }
  return 'Okay, I will continue in your language. Your case and verification stay on this call. I will not ask you to verify again unless policy requires it.';
}
