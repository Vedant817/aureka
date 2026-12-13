import 'dotenv/config';
import { spawnSync, spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLlmProposer, createSpeechProviders, checkLocalModel, ElevenLabsTtsProvider } from '@aureka/voice';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const strict = process.argv.includes('--strict');
const speech = process.env.SPEECH_PROVIDER || process.env.AUREKA_SPEECH_PROVIDER || 'browser_local';
const llm = process.env.LLM_PROVIDER || process.env.AUREKA_LLM_PROVIDER || 'offline_deterministic';
const ttsOverride = process.env.TTS_PROVIDER;
const errors = [];
if (!['elevenlabs', 'sarvam', 'openai_compatible', 'browser_local'].includes(speech)) errors.push('Unknown SPEECH_PROVIDER. See .env.example.');
if (!['groq', 'nvidia', 'ollama', 'sarvam', 'gemini', 'anthropic', 'openai_compatible', 'offline_deterministic'].includes(llm)) errors.push('Unknown LLM_PROVIDER. See .env.example.');
if (ttsOverride && ttsOverride !== 'elevenlabs') errors.push('TTS_PROVIDER must be elevenlabs or empty. See .env.example.');
if (llm === 'ollama') {
  const probe = await checkLocalModel();
  if (!probe.ok) errors.push(`LLM: ${probe.reason}; start local Ollama and pull qwen3:4b. No cloud fallback.`);
}
if (!errors.length) {
  const providers = createSpeechProviders(speech);
  const tts = ttsOverride ? new ElevenLabsTtsProvider() : providers.tts;
  for (const [role, adapter] of [['ASR', providers.stt], ['TTS', tts], ['LLM', createLlmProposer(llm)]]) {
    const available = adapter.isAvailable();
    if (!available.ok) errors.push(`${role}: configure ${available.missingKey} locally, or explicitly choose an offline provider in .env.`);
  }
}
if (strict) {
  for (const [names, min] of [[['OPERATOR_TOKEN', 'AUREKA_OPERATOR_TOKEN'], 16], [['OTP_SEED', 'AUREKA_OTP_SEED'], 12], [['ANCHOR_SECRET', 'AUREKA_ANCHOR_HMAC_SECRET'], 16]]) {
    const value = names.map((name) => process.env[name]?.trim()).find(Boolean);
    if (!value || value.length < min) errors.push(`Strict mode requires ${names[0]} (or ${names[1]}) with at least ${min} characters.`);
  }
}
if (errors.length) {
  console.error('DEMO BLOCKED:\n' + errors.join('\n'));
  process.exit(2);
}
const mode = `speech=${speech}, llm=${llm}${ttsOverride && ttsOverride !== speech ? `, tts=${ttsOverride}` : ''}`;
console.log(`AUreka ${strict ? 'strict' : 'local dev'} demo: ${mode}. Bank/OTP/app/transfer are SIMULATED/MOCK.`);
console.log('Offline providers are rule/browser based. Cloud connectivity remains unverified until a real request succeeds.');
if (process.argv.includes('--check')) process.exit(0);
if (!process.env.npm_execpath) throw new Error('Use npm run demo.');
const built = spawnSync(process.execPath, [process.env.npm_execpath, 'run', 'build'], { cwd: root, stdio: 'inherit' });
if (built.status !== 0) process.exit(built.status ?? 1);
const serverArgs = ['--no-warnings', 'apps/server/src/server.ts', ...(strict ? [] : ['--dev'])];
const supervised = process.argv.includes('--supervise');
const child = supervised
  ? spawn(process.execPath, ['--no-warnings', 'scripts/supervise.mjs', '--', process.execPath, ...serverArgs], {
      cwd: root, stdio: 'inherit', env: { ...process.env, SPEECH_PROVIDER: speech, LLM_PROVIDER: llm, AUREKA_DEV_MODE: strict ? 'false' : 'true' },
    })
  : spawn(process.execPath, serverArgs, {
      cwd: root, stdio: 'inherit', env: { ...process.env, SPEECH_PROVIDER: speech, LLM_PROVIDER: llm, AUREKA_DEV_MODE: strict ? 'false' : 'true' },
    });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('error', () => { console.error('Demo server failed to launch.'); process.exitCode = 1; });
child.on('exit', (code, signal) => { process.exitCode = code ?? (signal === 'SIGINT' || signal === 'SIGTERM' ? 0 : 1); });
