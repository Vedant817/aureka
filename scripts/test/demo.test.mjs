import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const demo = fileURLToPath(new URL('../demo.mjs', import.meta.url));

test('Copying the example environment allows a keyless demo preflight', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-demo-'));
  const example = fileURLToPath(new URL('../../.env.example', import.meta.url));
  const envFile = path.join(dir, '.env');
  t.after(() => {
    fs.unlinkSync(envFile);
    fs.rmdirSync(dir);
  });
  fs.copyFileSync(example, envFile);
  const result = spawnSync(process.execPath, [demo, '--check'], { cwd: dir, env: {}, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /speech=browser_local, llm=offline_deterministic/);
});

test('Judge launcher explains missing selected provider keys and strict secrets before building', () => {
  const env = { ...process.env, SARVAM_API_KEY: '', LLM_API_KEY: '', SPEECH_PROVIDER: 'sarvam', LLM_PROVIDER: 'offline_deterministic', TTS_PROVIDER: '' };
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
  env.TTS_PROVIDER = 'elevenlabs';
  env.ELEVENLABS_API_KEY = '';
  run = spawnSync(process.execPath, [demo, '--check'], { env, encoding: 'utf8' });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /TTS: configure ELEVENLABS_API_KEY/);
});
