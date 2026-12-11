import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { SqliteMockBank, SYNTHETIC_CUSTOMERS, SYNTHETIC_PROVENANCE } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import { CallOrchestrator } from '@aureka/voice';

/**
 * Soak + degraded-mode proof (prototype round).
 * Runs scripted calls entirely in the explicit degraded configuration:
 * speech=browser_local (typed input), llm=offline_deterministic (no cloud LLM).
 * The deterministic NLU + gateway must complete all four MVP journey archetypes.
 * Usage: node --no-warnings scripts/soak.mjs [--calls=200] [--idle-seconds=N] [--out=path]
 */
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, v] = a.replace(/^--/, '').split('=');
  return [k, v ?? true];
}));
const CALLS = Number(args.calls ?? 200);
const IDLE_SECONDS = Number(args['idle-seconds'] ?? 0);
const OUT = String(args.out ?? 'docs/evidence/prototype/soak-latest.json');
const KINDS = ['info_kb', 'personalised_fd', 'card_perm_block', 'human_transfer'];
const LANGS = ['hi', 'en'];

function pct(sorted, p) {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

async function runInfo(orch, lang) {
  const line = '+919000000001';
  const { snapshot } = await orch.startCall({ callerLine: line, lang, synthesizeGreeting: false });
  const q = lang === 'hi' ? 'Varisht nagrik ke liye fixed deposit par byaj rate kya hai?' : 'What is the FD interest rate for senior citizens?';
  const t1 = await orch.handleTextTurn(snapshot.sessionId, q, { synthesizeTts: false });
  assert.equal(t1.pendingStage, 'clarification');
  const t2 = await orch.handleTextTurn(snapshot.sessionId, lang === 'hi' ? 'ek saal' : '1 year', { synthesizeTts: false });
  assert.match(t2.botSpeak, /\d+\.\d+%/);
  return t2;
}

async function runPersonalised(orch) {
  const line = '+919000000001';
  const { snapshot } = await orch.startCall({ callerLine: line, lang: 'hi', synthesizeGreeting: false });
  const t1 = await orch.handleTextTurn(snapshot.sessionId, 'Meri fixed deposit ki maturity date bataiye?', { synthesizeTts: false });
  assert.equal(t1.pendingStage, 'otp');
  const code = orch.phone.latest(line);
  assert.ok(code);
  const k1 = await orch.handleKeypad(snapshot.sessionId, code, { synthesizeTts: false });
  assert.match(k1.botSpeak, /15 Mar 2027/);
  return k1;
}

async function runCardAction(orch, bank) {
  const line = '+919000000002';
  const { snapshot } = await orch.startCall({ callerLine: line, lang: 'hi', synthesizeGreeting: false });
  await orch.handleTextTurn(snapshot.sessionId, 'Kisi ne mera card use karke 18,400 ka payment kiya hai.', { synthesizeTts: false });
  const t2 = await orch.handleTextTurn(snapshot.sessionId, 'Debit card, 1196.', { synthesizeTts: false });
  assert.equal(t2.pendingStage, 'otp');
  const sms = orch.phone.latestMessage(line);
  assert.ok(sms);
  const k1 = await orch.handleKeypad(snapshot.sessionId, sms.code, { synthesizeTts: false });
  assert.equal(k1.pendingStage, 'confirm1');
  await orch.handleTextTurn(snapshot.sessionId, 'Haan, kar do.', { synthesizeTts: false });
  const t4 = await orch.handleTextTurn(snapshot.sessionId, 'Haan.', { synthesizeTts: false });
  assert.equal(t4.outcomes[0]?.bankConfirmed, true);
  assert.equal(bank.getCard('B-debit')?.status, 'PERM_BLOCKED');
  return t4;
}

async function runTransfer(orch) {
  const line = '+919000000003';
  const { snapshot } = await orch.startCall({ callerLine: line, lang: 'hi', synthesizeGreeting: false });
  const t1 = await orch.handleTextTurn(snapshot.sessionId, 'Mera loan balance aur bache hue EMIs batao?', { synthesizeTts: false });
  assert.equal(t1.pendingStage, 'otp');
  const k1 = await orch.handleKeypad(snapshot.sessionId, orch.phone.latest(line), { synthesizeTts: false });
  assert.match(k1.botSpeak, /18 EMIs/);
  const t2 = await orch.handleTextTurn(snapshot.sessionId, 'Agar main abhi loan foreclose karwaun toh closure fee kitni padegi?', { synthesizeTts: false });
  assert.ok(t2.outcomes.some((o) => o.kind === 'transferred' && o.transferDept === 'loans'));
  return t2;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-soak-'));
const kb = new SqliteKbStore(':memory:');
const auditStore = new SqliteAuditAndFrictionStore(path.join(dir, 'audit.db'), path.join(dir, 'anchor.ndjson'), 'soak-anchor-secret-0123456789');
const freshBank = () => {
  const bank = new SqliteMockBank(':memory:');
  bank.loadDataset(structuredClone(SYNTHETIC_CUSTOMERS), SYNTHETIC_PROVENANCE);
  return bank;
};
const orchFor = (bank) => new CallOrchestrator({
  bank, kb, auditStore, speechProviderId: 'browser_local', llmProviderId: 'offline_deterministic', otpSeed: 'soak-seed',
});

const startedAt = new Date().toISOString();
const rssStart = process.memoryUsage().rss;
let rssMax = rssStart;
const results = [];
const failures = [];

if (IDLE_SECONDS > 0) {
  console.log(`[soak] idle ${IDLE_SECONDS}s before first call (process stays alive)...`);
  await new Promise((r) => setTimeout(r, IDLE_SECONDS * 1000));
}

for (let i = 0; i < CALLS; i++) {
  const kind = KINDS[i % KINDS.length];
  const lang = LANGS[Math.floor(i / KINDS.length) % LANGS.length];
  const bank = freshBank();
  const orch = orchFor(bank);
  const t0 = performance.now();
  try {
    if (kind === 'info_kb') await runInfo(orch, lang);
    else if (kind === 'personalised_fd') await runPersonalised(orch);
    else if (kind === 'card_perm_block') await runCardAction(orch, bank);
    else await runTransfer(orch);
    results.push({ i, kind, lang, ms: Math.round(performance.now() - t0), ok: true });
  } catch (err) {
    failures.push({ i, kind, lang, error: String(err?.message ?? err) });
    results.push({ i, kind, lang, ms: Math.round(performance.now() - t0), ok: false });
  } finally {
    bank.db.close();
  }
  const rss = process.memoryUsage().rss;
  if (rss > rssMax) rssMax = rss;
}

const durations = results.map((r) => r.ms).sort((x, y) => x - y);
const chain = auditStore.verifyChain();
const report = {
  tool: 'scripts/soak.mjs',
  startedAt,
  finishedAt: new Date().toISOString(),
  mode: { speechProviderId: 'browser_local', llmProviderId: 'offline_deterministic', note: 'explicit degraded mode: typed input, deterministic NLU + gateway, no cloud LLM/TTS/ASR' },
  calls: CALLS,
  idleSecondsBeforeFirstCall: IDLE_SECONDS,
  succeeded: results.filter((r) => r.ok).length,
  failures,
  byKind: KINDS.map((kind) => {
    const sub = results.filter((r) => r.kind === kind);
    const d = sub.map((r) => r.ms).sort((a, b) => a - b);
    return { kind, count: sub.length, ok: sub.filter((r) => r.ok).length, p50ms: pct(d, 50), p95ms: pct(d, 95) };
  }),
  turnLatencyMs: { p50: pct(durations, 50), p95: pct(durations, 95), max: durations.at(-1) ?? null },
  memory: { rssStartMB: Math.round(rssStart / 1048576), rssMaxMB: Math.round(rssMax / 1048576), rssEndMB: Math.round(process.memoryUsage().rss / 1048576) },
  auditChain: { ok: chain.ok, entries: chain.entryCount },
  valid: failures.length === 0 && chain.ok,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ...report, failures: failures.slice(0, 5) }, null, 2));
auditStore.close();
kb.db.close();
fs.rmSync(dir, { recursive: true, force: true });
process.exit(report.valid ? 0 : 1);
