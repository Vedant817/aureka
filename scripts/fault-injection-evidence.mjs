import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import { CallOrchestrator, UsageLedger } from '@aureka/voice';

/**
 * Live fault-injection evidence (Run 18): real orchestrator + gateway paths with
 * injected bank timeouts (before/after effect) and ledger quota blocks (429-class).
 * No provider spend: quota blocks are seeded into a temp ledger; bank faults hang
 * the patched methods past the gateway's 1500 ms deadline.
 */
const OUT = 'docs/evidence/prototype/fault-injection-2026-12-12.json';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-faultinj-'));
const never = () => new Promise(() => {});
const results = {};

const auditStores = [];
function makeOrch(bank, llmProviderId = 'offline_deterministic') {
  const auditStore = new SqliteAuditAndFrictionStore(path.join(dir, `audit-${Math.random().toString(36).slice(2)}.db`), path.join(dir, 'anchor.ndjson'), 'faultinj-anchor-secret-0123456789');
  auditStores.push(auditStore);
  return new CallOrchestrator({
    bank, kb: new SqliteKbStore(':memory:'),
    auditStore,
    speechProviderId: 'browser_local', llmProviderId, otpSeed: 'faultinj-seed',
  });
}

// A) bank timeout_before on FD read
{
  const bank = new SqliteMockBank(':memory:');
  const origRead = bank.read.bind(bank);
  bank.read = async () => never();
  void origRead;
  const orch = makeOrch(bank);
  const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'hi', synthesizeGreeting: false });
  await orch.handleTextTurn(snapshot.sessionId, 'Meri fixed deposit ki maturity date bataiye?', { synthesizeTts: false });
  const code = orch.phone.latest('+919000000001');
  const t0 = Date.now();
  const r = await orch.handleKeypad(snapshot.sessionId, code, { synthesizeTts: false });
  results.bankTimeoutBefore = {
    wallMs: Date.now() - t0,
    outcomes: r.outcomes.map((o) => ({ kind: o.kind, ruleId: o.ruleId ?? null, bankConfirmed: !!o.bankConfirmed })),
    dateLeaked: /15 Mar 2027/.test(r.botSpeak ?? ''),
    botSpeak: (r.botSpeak ?? '').slice(0, 220),
  };
  bank.db.close();
}

// B) bank timeout_after on temp-block card op (effect applied, response lost)
{
  const bank = new SqliteMockBank(':memory:');
  const origCard = bank.card.bind(bank);
  let calls = 0;
  bank.card = async (req) => { calls++; await origCard(req); return never(); };
  const orch = makeOrch(bank);
  const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
  await orch.handleTextTurn(snapshot.sessionId, 'Block my debit card ending 4821.', { synthesizeTts: false });
  const code = orch.phone.latest('+919000000001');
  const t0 = Date.now();
  const k1 = await orch.handleKeypad(snapshot.sessionId, code, { synthesizeTts: false });
  let confirm = k1;
  // Temp block needs one pure affirmative confirmation after OTP.
  if (k1.pendingStage === 'confirm1') {
    confirm = await orch.handleTextTurn(snapshot.sessionId, 'Yes.', { synthesizeTts: false });
  }
  const card = bank.getCard('A-debit');
  results.bankTimeoutAfter = {
    wallMs: Date.now() - t0,
    cardOpCalls: calls,
    cardStatus: card?.status ?? null,
    outcomes: confirm.outcomes.map((o) => ({ kind: o.kind, ruleId: o.ruleId ?? null, bankConfirmed: !!o.bankConfirmed })),
    botSpeak: (confirm.botSpeak ?? '').slice(0, 260),
  };
  bank.db.close();
}

// C) quota-blocked LLM (429-class) -> deterministic fallback answers
{
  const ledgerPath = path.join(dir, 'usage.db');
  process.env.AUREKA_USAGE_DB = ledgerPath;
  const led = new UsageLedger(ledgerPath);
  led.reserve('groq', 10, 1000000, 1000);
  led.finish('groq', true, 60); // simulate provider 429 quota block
  led.close();
  const bank = new SqliteMockBank(':memory:');
  const orch = makeOrch(bank, 'groq');
  // Record the actual proposer-side error code first (billing-proof vs quota mechanisms
  // differ; reviewer finding Run 18: proof check precedes quota reserve).
  let directError = null;
  try {
    await orch['llm'].propose({ sessionId: 'probe', scrubbedText: 'hello', lang: 'en', llmHistory: [], lastReferent: null, availableCardKinds: ['debit', 'credit'], availableSavingsLast4s: [], availableSavingsAccounts: [], hasPendingConfirmation: false, hasPendingOtp: false, pendingClarification: null });
  } catch (e) { directError = `${e?.code ?? ''} ${String(e?.message ?? e)}`.trim(); }
  const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'hi', synthesizeGreeting: false });
  let error = null; let r = null;
  try {
    r = await orch.handleTextTurn(snapshot.sessionId, 'Varisht nagrik ke liye fixed deposit par byaj rate kya hai?', { synthesizeTts: false });
  } catch (e) { error = String(e?.message ?? e); }
  results.quotaBlockedLlm = {
    directProposerError: directError,
    error,
    pendingStage: r?.pendingStage ?? null,
    llmMode: r?.llmProposal?.modeLabel ?? null,
    outcomes: (r?.outcomes ?? []).map((o) => ({ kind: o.kind, ruleId: o.ruleId ?? null })),
  };
  bank.db.close();
  delete process.env.AUREKA_USAGE_DB;
}

// D) quota-blocked ASR (elevenlabs blocked in temp ledger) -> surfaced error, no crash of process
{
  const ledgerPath = path.join(dir, 'usage2.db');
  process.env.AUREKA_USAGE_DB = ledgerPath;
  const led = new UsageLedger(ledgerPath);
  led.reserve('elevenlabs', 10, 1000000, 1000);
  led.finish('elevenlabs', true, 60);
  led.close();
  const bank = new SqliteMockBank(':memory:');
  const orch = makeOrch(bank);
  orch.setProviders({ speechProviderId: 'elevenlabs' });
  const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
  const wav = fs.readFileSync('docs/evidence/prototype/audio-degraded/en-16k-clean.wav');
  let error = null;
  try {
    await orch.handleAudioTurn(snapshot.sessionId, wav, { synthesizeTts: false });
  } catch (e) { error = `${e?.code ?? ''} ${String(e?.message ?? e)}`.trim(); }
  results.quotaBlockedAsr = { error };
  bank.db.close();
  delete process.env.AUREKA_USAGE_DB;
}

// E) Pure quota-blocked LLM path (seeded BLOCKED_QUOTA on ollama ledger -> fallback)
{
  const ledgerPath = path.join(dir, 'usage3.db');
  process.env.AUREKA_USAGE_DB = ledgerPath;
  const led = new UsageLedger(ledgerPath);
  led.reserve('ollama', 10, 1000000, 1000);
  led.finish('ollama', true, 60); // seeded 429-class quota block (no billing-proof preempt on local path)
  led.close();
  const bank = new SqliteMockBank(':memory:');
  const orch = makeOrch(bank, 'ollama');
  let directError = null;
  try {
    await orch['llm'].propose({ sessionId: 'probe', scrubbedText: 'hello', lang: 'en', llmHistory: [], lastReferent: null, availableCardKinds: ['debit', 'credit'], availableSavingsLast4s: [], availableSavingsAccounts: [], hasPendingConfirmation: false, hasPendingOtp: false, pendingClarification: null });
  } catch (e) { directError = `${e?.code ?? ''} ${String(e?.message ?? e)}`.trim(); }
  const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'hi', synthesizeGreeting: false });
  let error = null; let r = null;
  try {
    r = await orch.handleTextTurn(snapshot.sessionId, 'Varisht nagrik ke liye fixed deposit par byaj rate kya hai?', { synthesizeTts: false });
  } catch (e) { error = String(e?.message ?? e); }
  results.quotaPureLlm = {
    directProposerError: directError,
    error,
    pendingStage: r?.pendingStage ?? null,
    llmMode: r?.llmProposal?.modeLabel ?? null,
    signals: r?.signals ?? null,
    outcomes: (r?.outcomes ?? []).map((o) => ({ kind: o.kind, ruleId: o.ruleId ?? null })),
  };
  bank.db.close();
  delete process.env.AUREKA_USAGE_DB;
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
console.log(JSON.stringify(results, null, 2));
for (const s of auditStores) { try { s.close(); } catch {} }
try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may hold handles briefly */ }
