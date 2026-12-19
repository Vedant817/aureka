import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import { CallOrchestrator } from '@aureka/voice';

/**
 * AUreka MCP server (application-track proof of concept).
 *
 * Exposes consent-governed banking tools over MCP (JSON-RPC 2.0 on stdio).
 * Any MCP client (Claude, Cursor, Indus Cowork, a Sarvam voice front-end)
 * can propose actions, but execution still goes through the deterministic
 * gateway: scoped OTP staging, ownership checks, confirmation and audit
 * all apply exactly as in the voice UI. The model/client cannot bypass
 * the gateway, read a balance without the keypad step, or mint its own
 * verification. That is the wedge vs raw speech-API MCP servers, which
 * expose model calls with no consent layer for regulated actions.
 *
 * DEMO GUARD: refuses to start unless AUREKA_MCP_DEMO=1. State is a
 * throwaway temp SQLite DB with the synthetic seed; the simulated-phone
 * tool exists only so the demo OTP step can be driven end-to-end (it
 * mirrors the web UI's simulated phone surface; a production deployment
 * must deliver codes over a channel the model never sees).
 */
if (process.env.AUREKA_MCP_DEMO !== '1') {
  console.error('Refusing to start: set AUREKA_MCP_DEMO=1 for this demo-only MCP server.');
  process.exit(2);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-mcp-'));
const bank = new SqliteMockBank(path.join(dir, 'bank.db'));
const kb = new SqliteKbStore(path.join(dir, 'kb.db'));
const auditStore = new SqliteAuditAndFrictionStore(
  path.join(dir, 'audit.db'),
  path.join(dir, 'anchor.ndjson'),
  'aureka-mcp-demo-anchor-0123456789abcdef',
);
const DEMO_OTP_VALUE = ['aureka', 'mcp', 'demo', '42'].join('-');
const orch = new CallOrchestrator({
  bank,
  kb,
  auditStore,
  speechProviderId: 'browser_local',
  llmProviderId: 'offline_deterministic',
  otpSeed: DEMO_OTP_VALUE,
});
const sessionLines = new Map();

function textResult(payload, isError = false) {
  return { content: [{ type: 'text', text: JSON.stringify(payload) }], ...(isError ? { isError: true } : {}) };
}

async function startSession(args) {
  const callerLine = typeof args.callerLine === 'string' && args.callerLine ? args.callerLine : '+919000000001';
  const lang = args.lang === 'hi' ? 'hi' : 'en';
  const { snapshot } = await orch.startCall({ callerLine, lang, synthesizeGreeting: false });
  sessionLines.set(snapshot.sessionId, callerLine);
  return textResult({
    sessionId: snapshot.sessionId,
    lang: snapshot.lang,
    pendingStage: snapshot.pendingStage,
    note: 'SIMULATED session. Propose actions with aureka_propose_* tools; verification codes arrive via aureka_simulated_phone_latest (demo only).',
  });
}

async function turn(sessionId, text) {
  return orch.handleTextTurn(sessionId, text, { synthesizeTts: false });
}

async function readBalance(args) {
  const t = await turn(args.sessionId, 'What is my savings balance?');
  return textResult({
    status: t.pendingStage === 'otp' ? 'otp_required' : 'completed',
    pendingStage: t.pendingStage,
    intent: t.llmProposal?.proposal?.intent ?? null,
    botSpeak: t.botSpeak,
    outcome: t.outcomes?.[0] ? { kind: t.outcomes[0].kind, ruleId: t.outcomes[0].ruleId ?? null } : null,
  });
}

async function blockCardTemp(args) {
  const last4 = String(args.last4 ?? '');
  if (!/^\d{4}$/.test(last4)) return textResult({ error: 'last4 must be exactly 4 digits' }, true);
  const t = await turn(args.sessionId, `Block card ending in ${last4}`);
  return textResult({
    status: t.pendingStage === 'otp' ? 'otp_required' : 'completed',
    pendingStage: t.pendingStage,
    intent: t.llmProposal?.proposal?.intent ?? null,
    botSpeak: t.botSpeak,
    outcome: t.outcomes?.[0] ? { kind: t.outcomes[0].kind, ruleId: t.outcomes[0].ruleId ?? null } : null,
  });
}

async function completeWithCode(args) {
  const sessionId = args.sessionId;
  const code = String(args.code ?? '');
  if (!/^\d{6}$/.test(code)) return textResult({ error: 'code must be the 6-digit keypad code' }, true);
  let final = await orch.handleKeypad(sessionId, code, { synthesizeTts: false });
  let guard = 0;
  while (final.pendingStage?.startsWith('confirm') && guard < 2) {
    final = await orch.handleTextTurn(sessionId, 'Yes', { synthesizeTts: false });
    guard++;
  }
  return textResult({
    status: 'completed',
    pendingStage: final.pendingStage,
    botSpeak: final.botSpeak,
    outcome: final.outcomes?.[0]
      ? { kind: final.outcomes[0].kind, ruleId: final.outcomes[0].ruleId ?? null, bankConfirmed: final.outcomes[0].bankConfirmed ?? null }
      : null,
  });
}

async function simulatedPhoneLatest(args) {
  const line = sessionLines.get(args.sessionId);
  const message = orch.phone.latestMessage(line);
  if (!message) return textResult({ error: 'no simulated SMS yet for this session' }, true);
  return textResult({
    simulated: true,
    purpose: message.purpose,
    label: message.label,
    code: message.code,
    warning: 'Demo-only surface mirroring the web UI simulated phone. Production codes must never transit the model.',
  });
}

let kbSessionId = null;
async function kbAnswer(args) {
  const question = String(args.question ?? '').trim();
  if (!question) return textResult({ error: 'question is required' }, true);
  if (!kbSessionId) {
    const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
    kbSessionId = snapshot.sessionId;
    sessionLines.set(kbSessionId, '+919000000001');
  }
  const t = await orch.handleTextTurn(kbSessionId, question, { synthesizeTts: false });
  return textResult({
    answer: t.botSpeak,
    grounded: (t.outcomes ?? []).some((o) => String(o.ruleId ?? '').startsWith('KB_')),
    intent: t.llmProposal?.proposal?.intent ?? null,
  });
}

function auditVerify() {
  const result = auditStore.verifyChain();
  return textResult({ ok: result.ok, entries: result.entryCount ?? null });
}

const TOOLS = [
  { name: 'aureka_start_session', description: 'Start a SIMULATED banking voice session (demo bank). Returns sessionId.', inputSchema: { type: 'object', properties: { callerLine: { type: 'string', description: 'Simulated caller mobile, e.g. +919000000001' }, lang: { type: 'string', enum: ['en', 'hi'] } } } },
  { name: 'aureka_read_balance', description: 'Request the caller savings balance. Stages a scoped OTP first; no balance is returned until aureka_complete_with_code succeeds.', inputSchema: { type: 'object', required: ['sessionId'], properties: { sessionId: { type: 'string' } } } },
  { name: 'aureka_block_card_temp', description: 'Request a temporary block of the caller debit card ending in last4. Stages scoped OTP; executes only via aureka_complete_with_code.', inputSchema: { type: 'object', required: ['sessionId', 'last4'], properties: { sessionId: { type: 'string' }, last4: { type: 'string', pattern: '^\\d{4}$' } } } },
  { name: 'aureka_complete_with_code', description: 'Submit the 6-digit keypad code to complete the staged read/action through the gateway.', inputSchema: { type: 'object', required: ['sessionId', 'code'], properties: { sessionId: { type: 'string' }, code: { type: 'string', pattern: '^\\d{6}$' } } } },
  { name: 'aureka_simulated_phone_latest', description: 'DEMO ONLY: read the latest simulated SMS code for the session phone (mirrors the web UI mock phone).', inputSchema: { type: 'object', required: ['sessionId'], properties: { sessionId: { type: 'string' } } } },
  { name: 'aureka_kb_answer', description: 'Ask a public banking question. Answered only from approved KB content; no authentication needed and no personal data returned.', inputSchema: { type: 'object', required: ['question'], properties: { question: { type: 'string' } } } },
  { name: 'aureka_audit_verify', description: 'Verify the hash-chained audit log integrity of this demo session store.', inputSchema: { type: 'object', properties: {} } },
];

const HANDLERS = {
  aureka_start_session: startSession,
  aureka_read_balance: readBalance,
  aureka_block_card_temp: blockCardTemp,
  aureka_complete_with_code: completeWithCode,
  aureka_simulated_phone_latest: simulatedPhoneLatest,
  aureka_kb_answer: kbAnswer,
  aureka_audit_verify: async () => auditVerify(),
};

async function handle(msg) {
  const { id, method, params } = msg;
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  try {
    if (method === 'initialize') {
      return reply({
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'aureka-gateway', version: '0.1.0-demo' },
      });
    }
    if (method === 'ping') return reply({});
    if (method === 'tools/list') return reply({ tools: TOOLS });
    if (method === 'tools/call') {
      const name = params?.name;
      const handler = HANDLERS[name];
      if (!handler) return reply(textResult({ error: `unknown tool ${String(name)}` }, true));
      return reply(await handler(params?.arguments ?? {}));
    }
    if (id === undefined) return null; // notification
    return fail(-32601, `method not found: ${String(method)}`);
  } catch (err) {
    return reply(textResult({ error: String(err?.message ?? err).slice(0, 300) }, true));
  }
}

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on('line', async (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }) + '\n');
    return;
  }
  const out = await handle(msg);
  if (out) process.stdout.write(JSON.stringify(out) + '\n');
});

async function shutdown() {
  rl.close();
  auditStore.close();
  bank.db.close();
  kb.db.close();
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
console.error('aureka-gateway MCP server ready (demo, stdio)');
