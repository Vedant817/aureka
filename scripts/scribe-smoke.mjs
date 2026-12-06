import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { ElevenLabsScribeProvider } from '../packages/voice/src/elevenScribe.ts';
import { requireElevenFreeAccount } from '../packages/voice/src/elevenAccount.ts';
import { scrub } from '@aureka/gateway';

const target = 'docs/evidence/scribe-first-smoke.json';
if (fs.existsSync(target)) throw new Error('Frozen Scribe smoke already reserved; no repeat.');
const result = { classification: 'LIVE_ASR_ON_SYNTHESIZED_AUDIO_NOT_HUMAN_OR_AU_ACCURACY', startedAt: new Date().toISOString(), model: 'scribe_v2', status: 'STARTED', results: [] };
fs.writeFileSync(target, JSON.stringify(result, null, 2), { flag: 'wx' });
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-scribe-'));
try {
  if (!process.env.ELEVENLABS_API_KEY) result.status = 'BLOCKED_AUTH';
  else {
    await requireElevenFreeAccount(process.env.ELEVENLABS_API_KEY, 165);
    process.env.AUREKA_VERIFIED_FREE_SERVICES = 'elevenlabs';
    const provider = new ElevenLabsScribeProvider();
    for (const id of ['en', 'hi', 'hinglish']) {
      const output = path.join(temp, id + '.wav');
      execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', `docs/evidence/elevenlabs/${id}.mp3`, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', output], { stdio: 'pipe' });
      const audio = fs.readFileSync(output);
      const response = await provider.transcribe(audio);
      result.results.push({ id, status: 'LIVE', input: 'previously committed synthetic TTS clip', transcript: scrub(response.transcript, { otpOutstanding: false }).text, languageCode: response.langDetected, languageConfidence: response.langConfidence, latencyMs: response.latencyMs });
      fs.writeFileSync(target, JSON.stringify(result, null, 2) + '\n');
      await new Promise((resolve) => setTimeout(resolve, 1100)); // Pre-request spacing, never a retry.
    }
    result.status = 'COMPLETED';
  }
} catch (error) { result.status = error.code ?? 'FAILED'; result.errorClass = error.name; }
finally {
  fs.rmSync(temp, { recursive: true, force: true });
  result.finishedAt = new Date().toISOString(); fs.writeFileSync(target, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result));
  if (result.status !== 'COMPLETED') process.exitCode = 1;
}
