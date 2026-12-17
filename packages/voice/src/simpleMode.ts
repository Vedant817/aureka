/** I06 simple-language expansion. Amount verbalisation stays in dialogueManager. */

/** Slower than 1.0. ElevenLabs speed accepts about 0.7–1.2; this stays inside that range. */
export const SIMPLE_TTS_RATE = 0.85;

export function isRepeatLastRequest(text: string): boolean {
  const t = text.trim().replace(/[.!?]+$/g, '');
  return /^(?:please\s+)?(?:repeat|say that again|repeat that|repeat the last answer)$/i.test(t)
    || /^(?:dobara|phir se|punha)\s+(?:bolo|boliye|sanga|sunao)$/i.test(t);
}

/**
 * Shorter sentences for simple mode. Does not rewrite numbers, so Indian
 * amount verbalisation and card endings stay intact. Sentences already
 * under 140 characters are returned unchanged.
 */
export function shortenForSimpleMode(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?।])\s+/)
    .map((sentence) => {
      if (sentence.length <= 140) return sentence;
      const cut = sentence.split(/;\s+|,\s+(?:and|aur)\s+/i)[0] ?? sentence;
      return /[.!?।]$/.test(cut) ? cut : `${cut}.`;
    })
    .join(' ')
    .trim();
}
