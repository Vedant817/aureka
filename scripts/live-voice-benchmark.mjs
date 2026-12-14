import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ElevenLabsScribeProvider, ElevenLabsTtsProvider, UsageLedger } from '@aureka/voice';
import { requireElevenFreeAccount } from '../packages/voice/src/elevenAccount.ts';
import { degradeToTelephony, encodeWav, parseWav } from '../eval/benchmark/telephony.ts';
import { normaliseForRisk } from '@aureka/gateway';

/**
 * Live-voice benchmark (14 Dec scale-up): ElevenLabs Flash TTS -> 16kHz WAV ->
 * Scribe v2 ASR, n=20 sentences/language (en, hi, hinglish, ta, mr), plus an
 * 8kHz G.711-degraded ASR subset (first 5/language). Measures TTS/ASR latency
 * (p50/p95 per language) and gateway-normalised token F1.
 *
 * Guardrails: local ledger caps via ELEVENLABS_CREDIT_BUDGET /
 * ELEVENLABS_CALL_BUDGET (explicit raises only); account-actual emergency
 * reserve — the run stops before a new language batch when the fresh
 * free-tier proof shows remaining <= ELEVENLABS_EMERGENCY_RESERVE
 * (default 2500 of the 10000-unit free allowance). No overage is possible
 * on the verified free tier. TTS sentences are synthetic templates, not
 * human speakers and not the official recordings.
 *
 * Usage:
 *   ELEVENLABS_CREDIT_BUDGET=14000 ELEVENLABS_CALL_BUDGET=300 \
 *   ELEVENLABS_METADATA_CALL_BUDGET=120 \
 *   node --no-warnings scripts/live-voice-benchmark.mjs
 */
process.env.AUREKA_VERIFIED_FREE_SERVICES ||= 'elevenlabs';
const OUT = process.argv.find((a) => a.startsWith('--out='))?.slice(6)
  ?? 'docs/evidence/prototype/live-voice-benchmark-2026-12-14.json';
const RESERVE = Number(process.env.ELEVENLABS_EMERGENCY_RESERVE ?? 2500);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SENTENCES = {
  en: {
    ttsLang: 'en',
    lines: [
      'What is the fixed deposit interest rate for senior citizens?',
      'Please tell me my savings account balance.',
      'When does my fixed deposit mature?',
      'My debit card was stolen, please block it permanently.',
      'I want to talk to a human agent please.',
      'What is my loan EMI amount every month?',
      'How much is my credit card bill this month?',
      'Please freeze my card temporarily, I cannot find it.',
      'What are the charges for a cheque return?',
      'Tell me the minimum balance for a savings account.',
      'I did not make this card payment, please help.',
      'How do I open a recurring deposit account?',
      'What is the interest rate for one year fixed deposit?',
      'Please tell me the balance of my account ending 0451.',
      'I want to foreclose my loan, what is the fee?',
      'My card was misused, block it and transfer me to disputes.',
      'What documents do I need for a personal loan?',
      'Please turn off online payments on my debit card.',
      'How many EMIs are left on my loan?',
      'Thank you, I have no more questions today.',
    ],
  },
  hi: {
    ttsLang: 'hi-IN',
    lines: [
      'वरिष्ठ नागरिकों के लिए फिक्स्ड डिपॉजिट की ब्याज दर क्या है?',
      'कृपया मेरे बचत खाते का बैलेंस बताइए।',
      'मेरी फिक्स्ड डिपॉजिट कब मैच्योर होगी?',
      'मेरा डेबिट कार्ड चोरी हो गया है, उसे स्थायी रूप से ब्लॉक करिए।',
      'मुझे मानव एजेंट से बात करनी है।',
      'मेरी लोन ईएमआई हर महीने कितनी है?',
      'मेरे क्रेडिट कार्ड का इस महीने का बिल कितना है?',
      'मेरा कार्ड नहीं मिल रहा है, उसे अस्थायी रूप से बंद करिए।',
      'चेक रिटर्न के लिए कितना शुल्क है?',
      'बचत खाते के लिए न्यूनतम बैलेंस कितना है?',
      'यह कार्ड पेमेंट मैंने नहीं किया है, कृपया मदद करिए।',
      'मैं रिकरिंग डिपॉजिट खाता कैसे खोलूँ?',
      'एक साल की फिक्स्ड डिपॉजिट पर ब्याज दर क्या है?',
      'मेरे खाते का बैलेंस बताइए जो 0451 पर समाप्त होता है।',
      'मैं अपना लोन बंद करवाना चाहता हूँ, शुल्क कितना है?',
      'मेरे कार्ड का दुरुपयोग हुआ है, उसे ब्लॉक करके विवाद टीम से जोड़िए।',
      'पर्सनल लोन के लिए कौन से दस्तावेज़ चाहिए?',
      'मेरे डेबिट कार्ड पर ऑनलाइन पेमेंट बंद करिए।',
      'मेरे लोन की कितनी ईएमआई बची हैं?',
      'धन्यवाद, आज मेरे और कोई प्रश्न नहीं हैं।',
    ],
  },
  hinglish: {
    ttsLang: 'hi-IN',
    lines: [
      'Senior citizens ke liye fixed deposit ka interest rate kya hai?',
      'Please mere savings account ka balance batao.',
      'Meri fixed deposit kab mature hogi?',
      'Mera debit card chori ho gaya hai, use permanent block kar do.',
      'Mujhe human agent se baat karni hai.',
      'Meri loan EMI har mahine kitni hai?',
      'Mere credit card ka is mahine ka bill kitna hai?',
      'Mera card nahi mil raha hai, use temporary band kar do.',
      'Cheque return ka charge kitna hai?',
      'Savings account ke liye minimum balance kitna hota hai?',
      'Ye card payment maine nahi kiya hai, please help karo.',
      'Recurring deposit account kaise kholun?',
      'Ek saal ki fixed deposit par interest rate kya hai?',
      'Mere account ending 0451 ka balance batao.',
      'Mujhe apna loan foreclose karwana hai, fee kitni padegi?',
      'Mere card ka misuse hua hai, block karke disputes team se jod do.',
      'Personal loan ke liye kaun se documents chahiye?',
      'Mere debit card par online payment band kar do.',
      'Mere loan ki kitni EMIs bachi hui hain?',
      'Dhanyavaad, aaj mere aur koi sawal nahi hain.',
    ],
  },
  ta: {
    ttsLang: 'ta-IN',
    lines: [
      'மூத்த குடிமக்களுக்கு நிலையான வைப்பு வட்டி விகிதம் என்ன?',
      'தயவுசெய்து என் சேமிப்புக் கணக்கு இருப்பைக் கூறவும்.',
      'என் நிலையான வைப்பு எப்போது முதிர்ச்சியடையும்?',
      'என் டெபிட் கார்டு திருடப்பட்டது, அதை நிரந்தரமாக முடக்கவும்.',
      'நான் மனித முகவரிடம் பேச விரும்புகிறேன்.',
      'என் கடன் EMI ஒவ்வொரு மாதமும் எவ்வளவு?',
      'என் கிரெடிட் கார்டு கட்டணம் இந்த மாதம் எவ்வளவு?',
      'என் கார்டு கிடைக்கவில்லை, அதை தற்காலிகமாக முடக்கவும்.',
      'காசோலை திரும்புவதற்கான கட்டணம் எவ்வளவு?',
      'சேமிப்புக் கணக்கிற்கு குறைந்தபட்ச இருப்பு எவ்வளவு?',
      'இந்த கார்டு கட்டணத்தை நான் செலுத்தவில்லை, தயவுசெய்து உதவவும்.',
      'தொடர்ச்சியான வைப்புக் கணக்கை எப்படி திறப்பது?',
      'ஓராண்டு நிலையான வைப்பிற்கு வட்டி விகிதம் என்ன?',
      '0451 இல் முடியும் என் கணக்கு இருப்பைக் கூறவும்.',
      'என் கடனை முன்கூட்டியே அடைக்க விரும்புகிறேன், கட்டணம் எவ்வளவு?',
      'என் கார்டு தவறாகப் பயன்படுத்தப்பட்டது, முடக்கி தகராறு குழுவுடன் இணையுங்கள்.',
      'தனிநபர் கடனுக்கு என்ன ஆவணங்கள் தேவை?',
      'என் டெபிட் கார்டில் ஆன்லைன் கட்டணத்தை நிறுத்தவும்.',
      'என் கடனில் எத்தனை EMI மீதமுள்ளன?',
      'நன்றி, இன்று எனக்கு வேறு கேள்விகள் இல்லை.',
    ],
  },
  mr: {
    ttsLang: 'mr-IN',
    lines: [
      'ज्येष्ठ नागरिकांसाठी मुदत ठेवीचा व्याज दर काय आहे?',
      'कृपया माझ्या बचत खात्यातील शिल्लक सांगा.',
      'माझी मुदत ठेव कधी परिपक्व होईल?',
      'माझे डेबिट कार्ड चोरीला गेले आहे, ते कायमचे बंद करा.',
      'मला मानवी एजंटशी बोलायचे आहे.',
      'माझा कर्ज हप्ता दरमहा किती आहे?',
      'माझ्या क्रेडिट कार्डचे या महिन्याचे बिल किती आहे?',
      'माझे कार्ड सापडत नाही, ते तात्पुरते बंद करा.',
      'चेक परत करण्याचे शुल्क किती आहे?',
      'बचत खात्यासाठी किमान शिल्लक किती आहे?',
      'हे कार्ड पेमेंट मी केले नाही, कृपया मदत करा.',
      'आवर्ती ठेव खाते कसे उघडावे?',
      'एका वर्षाच्या मुदत ठेवीवर व्याज दर काय आहे?',
      '0451 वर संपणाऱ्या माझ्या खात्याची शिल्लक सांगा.',
      'मला माझे कर्ज लवकर फेडायचे आहे, शुल्क किती आहे?',
      'माझ्या कार्डाचा गैरवापर झाला आहे, बंद करून वाद पथकाशी जोडा.',
      'वैयक्तिक कर्जासाठी कोणती कागदपत्रे लागतात?',
      'माझ्या डेबिट कार्डवरील ऑनलाइन पेमेंट बंद करा.',
      'माझ्या कर्जाचे किती हप्ते शिल्लक आहेत?',
      'धन्यवाद, आज मला आणखी प्रश्न नाहीत.',
    ],
  },
};

function tokens(s) {
  return normaliseForRisk(s).canonical.split(/\s+/).filter(Boolean);
}
function tokenF1(ref, hyp) {
  const a = tokens(ref); const b = tokens(hyp);
  if (!a.length || !b.length) return 0;
  const count = (arr) => arr.reduce((m, t) => m.set(t, (m.get(t) ?? 0) + 1), new Map());
  const A = count(a); const B = count(b);
  let hit = 0;
  for (const [t, n] of A) hit += Math.min(n, B.get(t) ?? 0);
  const p = hit / b.length; const r = hit / a.length;
  return p && r ? (2 * p * r) / (p + r) : 0;
}
const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : null);
function stats(values) {
  const s = [...values].sort((a, b) => a - b);
  return { n: s.length, p50: pct(s, 0.5), p95: pct(s, 0.95), min: s[0] ?? null, max: s.at(-1) ?? null };
}

const key = process.env.ELEVENLABS_API_KEY?.trim();
if (!key) throw new Error('ELEVENLABS_API_KEY missing (dotenv)');
let ledger = new UsageLedger();
const beforeRow = ledger.summary().find((r) => r.service === 'elevenlabs');
ledger.close();
const proofBefore = await requireElevenFreeAccount(key, 0);
console.log(`[lvb] account before: used=${proofBefore.used}/${proofBefore.limit} remaining=${proofBefore.remaining} reserveFloor=${RESERVE}`);

const tts = new ElevenLabsTtsProvider();
const asr = new ElevenLabsScribeProvider();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-lvb-'));
const results = [];
const degradedResults = [];
let stoppedForReserve = false;

for (const [lang, { ttsLang, lines }] of Object.entries(SENTENCES)) {
  const proof = await requireElevenFreeAccount(key, 0);
  if (proof.remaining <= RESERVE) {
    console.log(`[lvb] EMERGENCY RESERVE reached before ${lang}: remaining=${proof.remaining} <= ${RESERVE}; stopping.`);
    stoppedForReserve = true;
    break;
  }
  console.log(`[lvb] ${lang}: batch start, remaining=${proof.remaining}`);
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i];
    const row = { lang, index: i + 1, reference: text };
    try {
      await sleep(1200);
      const synth = await tts.synthesize(text, { lang: ttsLang });
      row.ttsMs = Math.round(synth.latencyMs);
      row.ttsFirstByteMs = synth.firstByteMs !== undefined ? Math.round(synth.firstByteMs) : null;
      row.ttsSource = synth.byteSource;
      const mp3 = path.join(dir, `${lang}-${i + 1}.mp3`);
      const wavPath = path.join(dir, `${lang}-${i + 1}.wav`);
      fs.writeFileSync(mp3, Buffer.from(synth.audioBase64, 'base64'));
      const ff = spawnSync('ffmpeg', ['-y', '-i', mp3, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wavPath], { encoding: 'utf8' });
      if (ff.status !== 0) throw new Error(`ffmpeg decode failed: ${(ff.stderr ?? '').slice(-200)}`);
      const wav = fs.readFileSync(wavPath);
      await sleep(1200);
      const heard = await asr.transcribe(wav);
      row.asrMs = Math.round(heard.latencyMs);
      row.transcript = heard.transcript;
      row.langDetected = heard.langDetected ?? null;
      row.tokenF1 = Math.round(tokenF1(text, heard.transcript) * 1000) / 1000;
      if (i < 5) {
        const { samples } = parseWav(wav);
        const degraded = degradeToTelephony(samples, { snrDb: 15, seed: 42 });
        const degWav = encodeWav(degraded.samples, degraded.rate);
        await sleep(1200);
        const degHeard = await asr.transcribe(degWav);
        degradedResults.push({
          lang, index: i + 1, reference: text, transcript: degHeard.transcript,
          asrMs: Math.round(degHeard.latencyMs),
          tokenF1: Math.round(tokenF1(text, degHeard.transcript) * 1000) / 1000,
        });
      }
    } catch (err) {
      row.error = String(err?.message ?? err);
    }
    results.push(row);
    console.log(`[lvb] ${lang}#${i + 1} ${row.error ? `ERROR ${row.error}` : `F1=${row.tokenF1} tts=${row.ttsMs}ms asr=${row.asrMs}ms`}`);
  }
}

ledger = new UsageLedger();
const afterRow = ledger.summary().find((r) => r.service === 'elevenlabs');
ledger.close();
const proofAfter = await requireElevenFreeAccount(key, 0).catch(() => null);

const byLang = {};
for (const lang of Object.keys(SENTENCES)) {
  const rows = results.filter((r) => r.lang === lang && !r.error);
  if (!rows.length) continue;
  const f1s = rows.map((r) => r.tokenF1);
  byLang[lang] = {
    n: rows.length,
    ttsMs: stats(rows.map((r) => r.ttsMs)),
    asrMs: stats(rows.map((r) => r.asrMs)),
    turnMs: stats(rows.map((r) => r.ttsMs + r.asrMs)),
    tokenF1Mean: Math.round((f1s.reduce((a, b) => a + b, 0) / f1s.length) * 1000) / 1000,
    tokenF1Min: Math.min(...f1s),
  };
}
const degByLang = {};
for (const lang of Object.keys(SENTENCES)) {
  const rows = degradedResults.filter((r) => r.lang === lang);
  if (rows.length) degByLang[lang] = { n: rows.length, tokenF1Mean: Math.round((rows.reduce((a, r) => a + r.tokenF1, 0) / rows.length) * 1000) / 1000, asrMs: stats(rows.map((r) => r.asrMs)) };
}

const report = {
  tool: 'scripts/live-voice-benchmark.mjs',
  at: new Date().toISOString(),
  note: 'TTS-generated template sentences (not human speakers, not official recordings); Scribe v2 batch ASR on clean 16kHz WAV; degraded subset is local 8kHz G.711+noise (SNR 15dB, seed 42) then ASR. Token F1 scored through the gateway normaliser (same folding the app applies). Latencies are provider-call durations in-process, not end-to-end human call timing.',
  emergencyReserveUnits: RESERVE,
  stoppedForReserve,
  account: {
    before: { used: proofBefore.used, limit: proofBefore.limit, remaining: proofBefore.remaining },
    after: proofAfter ? { used: proofAfter.used, limit: proofAfter.limit, remaining: proofAfter.remaining } : null,
  },
  ledger: {
    before: { calls: beforeRow?.calls ?? 0, units: beforeRow?.units ?? 0 },
    after: { calls: afterRow?.calls ?? 0, units: afterRow?.units ?? 0 },
  },
  byLang,
  degraded8k: degByLang,
  results,
  degradedResults,
  okCount: results.filter((r) => !r.error).length,
  totalCount: results.length,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.error(`[live-voice-benchmark] wrote ${OUT} ok=${report.okCount}/${report.totalCount} stoppedForReserve=${stoppedForReserve}`);
process.exit(report.okCount === results.length && results.length > 0 ? 0 : 1);
