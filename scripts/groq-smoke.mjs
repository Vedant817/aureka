import 'dotenv/config';
import fs from 'node:fs';
import { createLlmProposer } from '@aureka/voice';
const target = 'docs/evidence/groq-first-smoke.json';
const result = { classification: 'LIVE_PROVIDER_SMOKE_NOT_NLU_ACCURACY', startedAt: new Date().toISOString(), status: 'STARTED', results: [] };
fs.writeFileSync(target, JSON.stringify(result), { flag: 'wx' });
try {
  const proposer = createLlmProposer('groq');
  for (const [language, text] of [
    ['en', 'Where can a customer find an officer to discuss a general service issue?'],
    ['hi', 'मुझे सामान्य सेवा के बारे में किसी अधिकारी से बात करनी है।'],
    ['hi-en', 'Routine service help ke liye officer se conversation karni hai.'],
  ]) {
    const response = await proposer.propose({ sessionId: 'public-service-smoke', callerCustomerRef: 'C001', scrubbedText: text,
      lang: language === 'en' ? 'en' : 'hi', llmHistory: [], lastReferent: null, availableCardKinds: [], availableSavingsLast4s: [], hasPendingConfirmation: false, hasPendingOtp: false });
    result.results.push({ language, status: 'LIVE', provider: 'groq', model: response.model, mode: response.modeLabel,
      proposal: response.proposal, firstHttpBodyByteMs: response.ttftMs, totalMsIncludingPacing: response.totalMs });
    fs.writeFileSync(target, JSON.stringify(result, null, 2) + '\n');
    await new Promise((resolve) => setTimeout(resolve, 2200)); // Proactive RPM spacing; never a failure retry.
  }
  result.status = 'COMPLETED';
} catch (error) { result.status = error.code ?? 'FAILED'; result.httpStatus = String(error.message).match(/HTTP (\d{3})/)?.[1] ?? null; result.errorClass = error.name; process.exitCode = 1; }
finally { result.finishedAt = new Date().toISOString(); fs.writeFileSync(target, JSON.stringify(result, null, 2) + '\n'); console.log(JSON.stringify(result)); }
