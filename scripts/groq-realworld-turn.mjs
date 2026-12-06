import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UsageLedger, serviceLimits } from '@aureka/voice';
import { StructuredCloudLlmProposer } from '@aureka/voice';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ledger = new UsageLedger();
const state = ledger.summary().find((row) => row.service === 'groq');
const limits = serviceLimits('groq');
const calls = Number(state?.calls ?? 0);
const units = Number(state?.units ?? 0);
if (state?.blocked || calls >= limits.calls || units + 2048 > limits.cap) {
  ledger.close();
  console.error(`BLOCKED_CAP: groq ${calls}/${limits.calls} calls, ${units}/${limits.cap} units. No request sent. Ledger was not reset.`);
  process.exit(2);
}
ledger.close();

const proposer = new StructuredCloudLlmProposer('groq');
const utterance = 'Please send five thousand rupees by UPI to the landlord.';
const result = await proposer.propose({
  sessionId: 'groq-realworld-turn',
  scrubbedText: utterance,
  lang: 'en',
  llmHistory: [],
  lastReferent: null,
  availableCardKinds: ['debit', 'credit'],
  availableSavingsLast4s: [],
  hasPendingConfirmation: false,
  hasPendingOtp: false,
});
const out = {
  classification: 'LIVE_GROQ_TYPED_PROPOSAL_NOT_A_BENCHMARK',
  recordedAt: new Date().toISOString(),
  model: result.model,
  modeLabel: result.modeLabel,
  totalMs: result.totalMs,
  diagnostic: result.diagnostic ?? null,
  proposal: result.proposal ?? null,
  needsClarification: result.needsClarification ?? false,
  note: 'One live typed proposal. The gateway, not this file, decides whether a payment can proceed. Not held-out accuracy and not a latency p95.',
};
const dir = path.join(root, 'docs', 'evidence');
mkdirSync(dir, { recursive: true });
writeFileSync(path.join(dir, 'groq-realworld-turn.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify({ status: result.diagnostic?.status ?? 'NO_DIAGNOSTIC', intent: result.proposal?.intent ?? null, totalMs: Math.round(result.totalMs) }));
