import { paceProvider, verifyUserConfirmedFreeProof } from './freeProofGuard.ts';

export const GROQ_MODEL = 'openai/gpt-oss-120b';

/** Proof is credential-bound and expires after 24h; it never enables billing. */
export function requireGroqFreeAccount(apiKey: string): void {
  verifyUserConfirmedFreeProof(apiKey, {
    service: 'groq',
    filename: 'groq-free-account.json',
    expectedStatus: 'VERIFIED_FREE',
  });
}

export async function paceGroq(reservation: number): Promise<void> {
  await paceProvider('groq', reservation, 8000);
}
