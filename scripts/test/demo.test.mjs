import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('Judge launcher explains missing selected provider keys and strict secrets before building', () => {
  const env = { ...process.env, SARVAM_API_KEY: '', LLM_API_KEY: '', SPEECH_PROVIDER: 'sarvam', LLM_PROVIDER: 'offline_deterministic' };
  let run = spawnSync(process.execPath, ['scripts/demo.mjs', '--check'], { env, encoding: 'utf8' });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /SARVAM_API_KEY/);
  for (const name of ['OPERATOR_TOKEN', 'AUREKA_OPERATOR_TOKEN', 'OTP_SEED', 'AUREKA_OTP_SEED', 'ANCHOR_SECRET', 'AUREKA_ANCHOR_HMAC_SECRET']) env[name] = '';
  env.SPEECH_PROVIDER = 'browser_local';
  run = spawnSync(process.execPath, ['scripts/demo.mjs', '--check', '--strict'], { env, encoding: 'utf8' });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /Strict mode requires OPERATOR_TOKEN/);
  run = spawnSync(process.execPath, ['scripts/demo.mjs', '--check'], { env, encoding: 'utf8' });
  assert.equal(run.status, 0);
  assert.match(run.stdout, /SIMULATED\/MOCK/);
});
