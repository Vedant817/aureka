import 'dotenv/config';
import { createSarvamPronunciationDictionary, SarvamTtsProvider } from '@aureka/voice';

/**
 * Live proof (guarded, --confirm-live):
 * 1. Creates a banking pronunciation dictionary on Sarvam (hi-IN + en-IN).
 * 2. Runs streaming TTS with that dict_id on a sentence containing BSBDA/EMI.
 * Prints dictionary_id (account resource id, not a secret) and timing/chunk
 * measurements. Set SARVAM_PRONUNCIATION_DICT_ID to the printed id locally.
 */
if (!process.argv.includes('--confirm-live')) {
  console.log(JSON.stringify({ status: 'REFUSED', reason: 'pass --confirm-live to spend Sarvam budget' }));
  process.exit(0);
}
if (!process.env.SARVAM_API_KEY) {
  console.log(JSON.stringify({ status: 'BLOCKED', reason: 'SARVAM_API_KEY missing (presence checked only)' }));
  process.exit(3);
}

const pronunciations = {
  'hi-IN': {
    BSBDA: 'बी एस बी डी ए',
    RuPay: 'रुपे',
    EMI: 'ई एम आई',
    NEFT: 'एन ई एफ टी',
    RTGS: 'आर टी जी एस',
    KYC: 'के वाई सी',
    IFSC: 'आई एफ एस सी',
    TDS: 'टी डी एस',
    CIBIL: 'सिबिल',
    UPI: 'यू पी आई',
    OTP: 'ओ टी पी',
  },
  'en-IN': {
    BSBDA: 'B S B D A',
    RuPay: 'Roo-pay',
    EMI: 'E M I',
    NEFT: 'N E F T',
    RTGS: 'R T G S',
    KYC: 'K Y C',
    IFSC: 'I F S C',
    TDS: 'T D S',
    CIBIL: 'Sibil',
    UPI: 'U P I',
    OTP: 'O T P',
  },
};

try {
  const { dictionaryId } = await createSarvamPronunciationDictionary(pronunciations);
  const tts = new SarvamTtsProvider({ dictId: dictionaryId });
  const streamed = await tts.synthesizeStream(
    'Aapke BSBDA khaate par EMI ka koi payment pending nahi hai.',
    { lang: 'hi-IN' },
  );
  const totalBytes = streamed.chunksBase64.reduce((n, c) => n + Buffer.from(c, 'base64').length, 0);
  console.log(JSON.stringify({
    status: 'OK',
    dictionaryId,
    stream: {
      chunks: streamed.chunksBase64.length,
      totalBytes,
      mimeType: streamed.mimeType,
      firstByteMs: Math.round(streamed.firstByteMs),
      latencyMs: Math.round(streamed.latencyMs),
    },
  }, null, 2));
} catch (err) {
  console.log(JSON.stringify({ status: 'ERROR', error: String(err?.message ?? err).slice(0, 400) }, null, 2));
  process.exitCode = 1;
}
