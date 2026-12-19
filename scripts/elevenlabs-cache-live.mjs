import 'dotenv/config';
import { ElevenLabsTtsProvider } from '@aureka/voice';

/**
 * Live cache-efficiency proof (guarded, --confirm-live): synthesizes one
 * short line twice via ElevenLabs. First call pays (network), second must
 * come from the disk cache (data/tts-cache) at ~zero latency with identical
 * audio. Ledger delta is verified externally (data/provider-usage.db).
 */
if (!process.argv.includes('--confirm-live')) {
  console.log(JSON.stringify({ status: 'REFUSED', reason: 'pass --confirm-live to spend ElevenLabs credits' }));
  process.exit(0);
}
if (!process.env.ELEVENLABS_API_KEY) {
  console.log(JSON.stringify({ status: 'BLOCKED', reason: 'ELEVENLABS_API_KEY missing (presence checked only)' }));
  process.exit(3);
}

const tts = new ElevenLabsTtsProvider();
const text = 'Namaste, your savings balance is ready.';
try {
  const t0 = performance.now();
  const first = await tts.synthesize(text, { lang: 'en-IN' });
  const firstMs = Math.round(performance.now() - t0);
  const t1 = performance.now();
  const second = await tts.synthesize(text, { lang: 'en-IN' });
  const secondMs = Math.round(performance.now() - t1);
  console.log(JSON.stringify({
    status: first.audioBase64 && second.audioBase64 === first.audioBase64 ? 'OK' : 'ERROR',
    firstCallMs: firstMs,
    secondCallMs: secondMs,
    audioBytes: Buffer.from(first.audioBase64, 'base64').length,
    identicalAudio: second.audioBase64 === first.audioBase64,
    speedup: firstMs > 0 ? Math.round((firstMs / Math.max(1, secondMs)) * 10) / 10 : null,
  }, null, 2));
} catch (err) {
  console.log(JSON.stringify({ status: 'ERROR', error: String(err?.message ?? err).slice(0, 300) }, null, 2));
  process.exitCode = 1;
}
