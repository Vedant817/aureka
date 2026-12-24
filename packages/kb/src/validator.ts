import type { KbChunk } from './types.ts';

export interface GroundedValidation {
  ok: boolean;
  ungroundedNumbers: string[];
  reason?: string;
}

/**
 * Extracts numeric tokens that represent rates, currency amounts, counts/tenures, or fees
 * so any figure spoken to the customer can be verified verbatim against the cited KB chunk.
 */
function foldDevanagariDigits(text: string): string {
  return text.replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x0966));
}

function extractNumericTokens(text: string): string[] {
  const folded = foldDevanagariDigits(text);
  const matches = folded.match(/(?:₹|rs\.?|inr)?\s*\d[\d,]*(?:\.\d+)?%?/gi) ?? [];
  return matches
    .map((m) => m.replace(/^(?:₹|rs\.?|inr)\s*/i, '').replace(/,/g, '').trim())
    .filter((m) => m.length > 0);
}

function normalizeChunkNumbers(chunkText: string): Set<string> {
  const tokens = extractNumericTokens(chunkText);
  const set = new Set<string>();
  for (const t of tokens) {
    set.add(t);
  }
  return set;
}

/**
 * Verifies that every numeric figure in `candidateAnswer` appears verbatim in `chunk.text`
 * (excluding ONLY the exact citation metadata: document title and `chunk.asOf` effective date).
 */
export function validateGroundedResponse(candidateAnswer: string, chunk: KbChunk): GroundedValidation {
  const withoutCitationMeta = candidateAnswer
    .replace(new RegExp(chunk.docTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '')
    .replace(new RegExp(chunk.asOf.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '');

  const answerNums = extractNumericTokens(withoutCitationMeta);
  if (answerNums.length === 0) {
    return { ok: true, ungroundedNumbers: [] };
  }

  const allowed = normalizeChunkNumbers(chunk.text);
  const ungrounded = answerNums.filter((n) => !allowed.has(n));

  if (ungrounded.length > 0) {
    return {
      ok: false,
      ungroundedNumbers: ungrounded,
      reason: `Candidate KB response contains ungrounded figure(s) not verbatim in chunk ${chunk.id}: ${ungrounded.join(', ')}`,
    };
  }
  return { ok: true, ungroundedNumbers: [] };
}
