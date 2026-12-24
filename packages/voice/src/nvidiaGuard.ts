import { paceProvider, verifyUserConfirmedFreeProof } from './freeProofGuard.ts';

export const NVIDIA_MODEL = 'mistralai/mistral-large-4-1t-a52b';

/** Proof is credential-bound and expires after 24h; it never enables billing. */
export function requireNvidiaFreeAccount(key: string): void {
  verifyUserConfirmedFreeProof(key, {
    service: 'nvidia',
    filename: 'nvidia-free-account.json',
    expectedStatus: 'VERIFIED_FREE_PROTOTYPE',
    requireOverageFalse: true,
  });
}

export async function paceNvidia(reservation: number): Promise<void> {
  await paceProvider('nvidia', reservation, 8000);
}
