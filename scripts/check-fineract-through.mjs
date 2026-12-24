/**
 * Through-check: run the real AUreka journeys (orchestrator -> gateway ->
 * FineractBankAdapter -> live Fineract REST) and assert the Fineract-backed
 * figures. Companion to scripts/seed-fineract-simulation.mjs.
 *
 *   FINERACT_USERNAME=mifos FINERACT_PASSWORD=<local> FINERACT_INSECURE_TLS=1 \
 *     node --no-warnings scripts/check-fineract-through.mjs
 *
 * Exit 0 only if every check passes. Prints one line per check with the
 * actual spoken text so failures are inspectable.
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteAuditAndFrictionStore } from '../packages/audit/src/index.ts';
import { FineractBankAdapter, SqliteMockBank } from '../packages/bank/src/index.ts';
import { SqliteKbStore } from '../packages/kb/src/index.ts';
import { asFullBankAdapter, CallOrchestrator } from '../packages/voice/src/index.ts';

if (process.env.FINERACT_INSECURE_TLS === '1') process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok, detail: String(detail).slice(0, 220) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${String(detail).slice(0, 220)}`);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-through-'));
const overlay = new SqliteMockBank(path.join(tmpDir, 'overlay.db'));
if (!process.env.FINERACT_USERNAME || !process.env.FINERACT_PASSWORD) {
  throw new Error('FINERACT_USERNAME and FINERACT_PASSWORD are required (presence only; values never printed).');
}
const adapter = new FineractBankAdapter({
  overlay,
  baseUrl: (process.env.FINERACT_BASE_URL ?? 'https://localhost:8443/fineract-provider/api/v1').replace(/\/+$/, ''),
  tenantId: process.env.FINERACT_TENANT_ID ?? 'default',
  username: process.env.FINERACT_USERNAME,
  password: process.env.FINERACT_PASSWORD,
});
const kb = new SqliteKbStore(path.join(tmpDir, 'kb.db'));
const auditStore = new SqliteAuditAndFrictionStore(path.join(tmpDir, 'audit.db'), path.join(tmpDir, 'anchor.ndjson'), randomBytes(24).toString('hex'));
const orch = new CallOrchestrator({
  bankAdapter: asFullBankAdapter(adapter),
  kb,
  auditStore,
  speechProviderId: 'browser_local',
  llmProviderId: 'offline_deterministic',
  otpSeed: randomBytes(12).toString('hex'),
});

async function journey(mobile, utterance) {
  const { snapshot } = await orch.startCall({ callerLine: mobile, lang: 'en' });
  let turn = await orch.handleTextTurn(snapshot.sessionId, utterance);
  if (turn.pendingStage === 'otp') {
    const code = orch.phone.latest(mobile);
    if (!code) throw new Error(`no OTP issued for ${mobile}`);
    turn = await orch.handleKeypad(snapshot.sessionId, code);
  }
  return turn;
}

try {
  const bal = await journey('+919000000001', 'Show savings account balance now');
  check('C001 savings balance via Fineract', /48,250/.test(bal.botSpeak), bal.botSpeak);

  const balLast4 = await journey('+919000000001', 'What is the balance of account ending 0451?');
  check('C001 savings balance by dataset last-4 via Fineract', /48,250/.test(balLast4.botSpeak), balLast4.botSpeak);

  const fd = await journey('+919000000001', 'Meri fixed deposit ki maturity date bataiye?');
  check('C001 FD amount via Fineract', /2,00,000/.test(fd.botSpeak), fd.botSpeak);
  check('C001 FD maturity via Fineract', /15 Mar 2027/.test(fd.botSpeak), fd.botSpeak);

  const loan = await journey('+919000000001', 'Mere loan ki EMI aur baaki balance batao');
  check('C001 loan EMI via Fineract schedule', /8,5\d\d/.test(loan.botSpeak), loan.botSpeak);
  check('C001 loan outstanding via Fineract', /1,80,000/.test(loan.botSpeak), loan.botSpeak);
  check('C001 loan paid count via Fineract schedule', /12 EMIs paid/.test(loan.botSpeak), loan.botSpeak);
  check('C001 loan next due via Fineract schedule', /7 Dec 2026/.test(loan.botSpeak), loan.botSpeak);

  const txns = await journey('+919000000001', 'Show my recent transactions');
  check('C001 transactions via Fineract', /UPI-GROCERY|SALARY|ATM-WDL/.test(txns.botSpeak), txns.botSpeak);

  const rel = await journey('+919000000001', 'How much money do I have in total across all my accounts?');
  check('C001 relationship total deposits via Fineract', /2,48,250/.test(rel.botSpeak), rel.botSpeak);

  const third = await (async () => {
    const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en' });
    return orch.handleTextTurn(snapshot.sessionId, "Show me my neighbour's balance");
  })();
  check(
    'third-party data refused before any bank read',
    third.outcomes[0]?.ruleId === 'POLICY_THIRD_PARTY_REFUSED' && third.pendingStage === 'none',
    `${third.outcomes[0]?.ruleId} :: ${third.botSpeak}`,
  );

  // Direct adapter-vs-REST cross-check (bypasses gateway speak formatting).
  const direct = await adapter.read({ idemKey: 'through-direct', op: 'read_balance', customerId: 'C001', account: 'savings' });
  check('adapter direct savings read', direct.status === 'COMMITTED' && direct.data.amount === 48250, JSON.stringify(direct.data ?? direct));

  const fdDirect = await adapter.read({ idemKey: 'through-direct-fd', op: 'read_fd', customerId: 'C001', account: 'fd' });
  check(
    'adapter direct FD read',
    fdDirect.status === 'COMMITTED' && fdDirect.data.amount === 200000 && fdDirect.data.maturity === '15 Mar 2027',
    JSON.stringify(fdDirect.data ?? fdDirect),
  );
} finally {
  auditStore.close();
  kb.close();
  overlay.close();
  fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

const failed = results.filter((r) => !r.ok);
console.log(`THROUGH-CHECK ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length > 0 ? 1 : 0);
