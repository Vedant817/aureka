/** Prefix of approved bot speech the caller had reached. Ratio is caller-reported; this does not invent audio. */
export function heardPrefix(full: string, ratio: number): string {
  if (!full || !Number.isFinite(ratio) || ratio <= 0) return '';
  if (ratio >= 1) return full;
  const cut = Math.max(0, Math.min(full.length, Math.floor(full.length * ratio)));
  const slice = full.slice(0, cut);
  const word = slice.lastIndexOf(' ');
  return (word > 12 ? slice.slice(0, word) : slice).trim();
}

export type ListenGateDecision = 'allow' | 'otp_pending' | 'not_armed';

export function listenGateDecision(input: { otpPending: boolean; listenArmed: boolean }): ListenGateDecision {
  if (input.otpPending) return 'otp_pending';
  if (!input.listenArmed) return 'not_armed';
  return 'allow';
}


export function isFreshVerificationOutcome(o: { kind: string; ruleId?: string }): boolean {
  return o.kind === 'executed' || (o.kind === 'answered' && typeof o.ruleId === 'string' && o.ruleId.startsWith('SCOPED_READ'));
}

/** Cycle 23: a clarification outcome means the task is still waiting for the
 * caller's answer — it must never be settled as cancelled/done. */
export function isClarificationOutcome(o: { ruleId?: string }): boolean {
  return o.ruleId === 'CLARIFICATION_TURN' || o.ruleId === 'KB_CLARIFY_TENURE';
}

/**
 * B5 simple-language mode: verbalise Indian-grouped amounts as
 * lakh/hazaar words ("48,250" -> "48 hazaar 250", "1,80,000" ->
 * "1 lakh 80 hazaar"). Years (1900-2099) and spaced card endings are left
 * untouched so dates and last-4s stay intelligible.
 */
export function indianiseAmounts(text: string): string {
  return text.replace(/\b(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d{4,}(?:\.\d+)?)\b/g, (m, num: string) => {
    const n = Number(num.replace(/,/g, ''));
    // Cycle 23: never change the value presented. Decimals stay verbatim
    // (no rounding), and plain 4-digit runs are far more often card/account
    // endings or years than amounts — only comma-grouped or 5+ digit plain
    // amounts are verbalised.
    if (!Number.isFinite(n) || String(num).includes('.')) return m;
    if (!String(num).includes(',') && n < 10_000) return m;
    if ((n >= 1900 && n <= 2099 && !String(num).includes(','))) return m;
    const parts: string[] = [];
    let rem = Math.trunc(n);
    for (const [mult, label] of [[10_000_000, 'crore'], [100_000, 'lakh'], [1_000, 'hazaar']] as const) {
      if (rem >= mult) {
        const q = Math.floor(rem / mult);
        parts.push(`${q} ${label}`);
        rem -= q * mult;
      }
    }
    if (rem > 0) parts.push(String(rem));
    return parts.join(' ');
  });
}

/** Spaces out 4-digit card/account/loan endings and cleans URLs/symbols/phone numbers for warm, clear TTS while preserving amounts and redactions. */
export function formatTextForTts(text: string): string {
  return text
    // Strip raw URLs and source-fetch parentheticals from spoken audio (UI receipt keeps full citation)
    .replace(/\s*\(https?:\/\/[^)]*\)/gi, '')
    .replace(/https?:\/\/\S+/gi, '')
    // Gentle phrasing for abbreviations and arrows
    .replace(/\s*->\s*/g, ', then ')
    .replace(/\bw\.e\.f\.\s*/gi, 'effective ')
    .replace(/\bp\.a\./gi, 'per year')
    .replace(/\bINR\s+(?=\d)/g, 'rupees ')
    .replace(/₹\s*(?=\d)/g, 'rupees ')
    // Group Indian toll-free numbers cleanly so TTS never reads them as billions
    .replace(/\b(1800)\s+(\d{4})\s+(\d{4,5})\b/g, '$1, $2, $3')
    .replace(/(\b(?:helpline|ombudsman)\s+)(\d{5})\b/gi, (_, prefix: string, digits: string) => `${prefix}${digits.split('').join(' ')}`)
    // Space out 4-digit card/account/loan endings
    .replace(
      /(\b(?:ending|last[-\s]?4|last\s+(?:four|chaar)\s+digits?|card|account|loan|khata|ank)\b(?:\s+(?:number|no\.?|ending|ki|ka|ke|hai))*\s+)(\d{4})\b/gi,
      (_, prefix: string, digits: string) => `${prefix}${digits.split('').join(' ')}`,
    )
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function boundLlmHistory(lines: string[], opts: { maxLines?: number; maxChars?: number } = {}): string[] {
  const maxLines = opts.maxLines ?? Math.max(4, Number(process.env.AUREKA_LLM_HISTORY_MAX_LINES ?? 12));
  const maxChars = opts.maxChars ?? Math.max(400, Number(process.env.AUREKA_LLM_HISTORY_MAX_CHARS ?? 4000));
  const totalChars = lines.reduce((n, l) => n + l.length, 0);
  if (lines.length <= maxLines && totalChars <= maxChars) return [...lines];
  const headCount = Math.min(2, lines.length);
  const head = lines.slice(0, headCount);
  const tailIdx: number[] = [];
  let chars = head.reduce((n, l) => n + l.length, 0);
  for (let i = lines.length - 1; i >= headCount; i--) {
    const line = lines[i];
    if (head.length + tailIdx.length + 1 > maxLines) break;
    if (chars + line.length > maxChars && tailIdx.length > 0) break;
    tailIdx.unshift(i);
    chars += line.length;
  }
  const rawLines = [...head];
  for (const i of tailIdx) {
    if (i >= headCount) rawLines.push(lines[i]);
  }
  // Final char-cap enforcement: truncate (never drop the most recent line
  // silently) any line that would blow the payload budget.
  const out: string[] = [];
  let used = 0;
  for (const line of rawLines) {
    const remaining = maxChars - used;
    if (line.length <= remaining) {
      out.push(line);
      used += line.length;
    } else if (remaining >= 100) {
      out.push(line.slice(0, remaining - 3) + '...');
      used = maxChars;
      break;
    } else {
      break;
    }
  }
  return out;
}
