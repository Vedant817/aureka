import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { test } from 'node:test';

function startServer(envExtra = {}) {
  const child = spawn(process.execPath, ['--no-warnings', 'scripts/aureka-mcp-server.mjs'], {
    env: { ...process.env, ...envExtra },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let buffer = '';
  const pending = new Map();
  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      const resolver = pending.get(msg.id);
      if (resolver) {
        pending.delete(msg.id);
        resolver(msg);
      }
    }
  });
  let nextId = 0;
  const call = (method, params) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${method}`)), 30000);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  const tool = async (name, args) => {
    const msg = await call('tools/call', { name, arguments: args });
    const text = msg.result?.content?.[0]?.text ?? '';
    return { payload: JSON.parse(text), isError: Boolean(msg.result?.isError) };
  };
  return { child, call, tool };
}

test('refuses to start without AUREKA_MCP_DEMO=1', async () => {
  const child = spawn(process.execPath, ['--no-warnings', 'scripts/aureka-mcp-server.mjs'], {
    env: { ...process.env, AUREKA_MCP_DEMO: '' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const code = await new Promise((resolve) => child.on('exit', resolve));
  assert.equal(code, 2);
});

test('MCP balance flow: OTP staging leaks nothing, wrong code refused, correct code executes through gateway', async () => {
  const { child, call, tool } = startServer({ AUREKA_MCP_DEMO: '1' });
  try {
    const init = await call('initialize', {});
    assert.equal(init.result.serverInfo.name, 'aureka-gateway');

    const listed = await call('tools/list', {});
    const names = listed.result.tools.map((t) => t.name);
    assert.ok(names.includes('aureka_read_balance'));
    assert.ok(names.includes('aureka_block_card_temp'));
    assert.ok(names.includes('aureka_kb_answer'));

    const started = await tool('aureka_start_session', {});
    const sessionId = started.payload.sessionId;
    assert.ok(sessionId);

    const staged = await tool('aureka_read_balance', { sessionId });
    assert.equal(staged.payload.status, 'otp_required');
    assert.doesNotMatch(staged.payload.botSpeak ?? '', /48,250/);

    const phone = await tool('aureka_simulated_phone_latest', { sessionId });
    assert.match(phone.payload.code ?? '', /^\d{6}$/);
    const wrong = phone.payload.code === '000000' ? '111111' : '000000';
    const denied = await tool('aureka_complete_with_code', { sessionId, code: wrong });
    assert.doesNotMatch(denied.payload.botSpeak ?? '', /48,250/);
    assert.notEqual(denied.payload.outcome?.bankConfirmed, true);

    const done = await tool('aureka_complete_with_code', { sessionId, code: phone.payload.code });
    assert.match(done.payload.botSpeak ?? '', /48,250/);
    assert.equal(done.payload.outcome?.bankConfirmed, true);

    const kb = await tool('aureka_kb_answer', { question: 'Interest rate for senior citizens on fixed deposits?' });
    assert.ok(typeof kb.payload.answer === 'string' && kb.payload.answer.length > 10);

    const audit = await tool('aureka_audit_verify', {});
    assert.equal(audit.payload.ok, true);
  } finally {
    child.kill('SIGTERM');
  }
});
