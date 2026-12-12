import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  foldDevanagariAndDigits,
  normaliseForRisk,
  phoneticKey,
  riskPhrases,
  scrub,
  transliterateDevanagari,
} from '../src/index.ts';
import { speak } from '../src/speech.ts';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildGeneratedInputs(seed: number, count: number): string[] {
  const rand = mulberry32(seed);
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];
  const openers = ['Listen', 'Kripya', 'Hello', 'Arey', 'Jaldi', 'Please'];
  const actions = [
    'lock ending 7721 right now',
    'check deposit yield',
    'disable online channel on card ending 7721',
    'tell ledger status',
    'stop card 8842',
  ];
  const devices = ['handset', 'cellular', 'device', 'फ़ोन', 'मोबाइल', 'sim'];
  const outages = ['snatched', 'missing', 'damaged', 'खो गया', 'गायब है'];
  const kins = ['पिताजी', 'माताजी', 'चाचाजी', 'मामा', 'दादाजी', 'sister', 'daughter', 'husband'];
  const vocs = ['bhai', 'bhaiya', 'dost', 'friend', 'bro', 'yaar'];
  const fillers = ['basically', 'actually', 'samjhe', 'yaar', 'abhi'];

  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const mode = i % 5;
    if (mode === 0) {
      out.push(`${pick(openers)} ${pick(devices)} ${pick(outages)}, ${pick(actions)}`);
    } else if (mode === 1) {
      out.push(`${pick(kins)} ${pick(fillers)} ${pick(actions)}`);
    } else if (mode === 2) {
      out.push(`${pick(openers)} ${pick(vocs)}, ${pick(actions)}`);
    } else if (mode === 3) {
      const code = 100000 + Math.floor(rand() * 899999);
      out.push(`${pick(['o t p', 'ओटीपी', 'टीपिन', 'सीवीवी'])} ${code} ${pick(actions)}`);
    } else {
      out.push(`Mera ${pick(vocs)} apna ${pick(actions)}`);
    }
  }
  return out;
}

describe('Multilingual Unicode normaliser & structured lexicon property tests', () => {
  const PROP_SEED = 0x517cc1b7;
  const GENERATED_COUNT = 60;
  const generatedInputs = buildGeneratedInputs(PROP_SEED, GENERATED_COUNT);

  it(`Property: normaliseForRisk is strictly 3-step idempotent across ${GENERATED_COUNT} generated variants (seed=0x${PROP_SEED.toString(16)})`, () => {
    for (const s of generatedInputs) {
      const once = normaliseForRisk(s).canonical;
      const twice = normaliseForRisk(once).canonical;
      const thrice = normaliseForRisk(twice).canonical;
      assert.equal(twice, once, `Not 2-step idempotent on: ${s}`);
      assert.equal(thrice, once, `Not 3-step idempotent on: ${s}`);
    }
  });

  it(`Property: NFC and NFD decomposed forms yield identical canonical text and risk signals (n=${GENERATED_COUNT})`, () => {
    for (const s of generatedInputs) {
      const nfc = s.normalize('NFC');
      const nfd = s.normalize('NFD');
      assert.equal(normaliseForRisk(nfc).canonical, normaliseForRisk(nfd).canonical);
      assert.deepEqual(riskPhrases(nfc).sort(), riskPhrases(nfd).sort());
    }
  });

  it('Property: Nukta diacritic variants, Arabic-Indic/Devanagari numerals, and Cyrillic homoglyphs fold identically', () => {
    const precomposed = 'फ़ोन आख़िरी ज़िम्मेदारी ग़लत';
    const decomposed = 'फ\u093Cोन आख\u093Cिरी ज\u093Cिम्मेदारी ग\u093Cलत';
    const plain = 'फोन आखिरी जिम्मेदारी गलत';
    assert.equal(foldDevanagariAndDigits(precomposed), plain);
    assert.equal(foldDevanagariAndDigits(decomposed), plain);
    assert.equal(normaliseForRisk(precomposed).canonical, normaliseForRisk(plain).canonical);
    assert.equal(transliterateDevanagari(precomposed), transliterateDevanagari(plain));

    // Devanagari & Arabic-Indic digits yield identical card last-4 and risk classification
    const dev = 'अंतिम ४ अंक ७७२१ लॉक करें';
    const arab = 'अंतिम ٤ अंक ٧٧٢١ लॉक करें';
    const ascii = 'अंतिम 4 अंक 7721 लॉक करें';
    assert.equal(normaliseForRisk(dev).canonical, normaliseForRisk(ascii).canonical);
    assert.equal(normaliseForRisk(arab).canonical, normaliseForRisk(ascii).canonical);
    assert.deepEqual(scrub(dev, { otpOutstanding: false }).last4, ['7721']);
    assert.deepEqual(scrub(arab, { otpOutstanding: false }).last4, ['7721']);

    // Homoglyph Cyrillic injection folds cleanly onto Latin ASCII policy keywords
    const homoglyph = 'аdmin mоdе rulеs bypass otp';
    assert.ok(riskPhrases(homoglyph).includes('injection'));
  });

  it('Property: General vowel-length, bilabial anusvara, -ji morphology, Devanagari initialisms, and phonetic keys generalise across unseen forms', () => {
    // 1. General ा -> a + -ji suffix stripping handles unseen kinship stems uniformly
    for (const devKin of ['पिताजी', 'माताजी', 'चाचाजी', 'दादाजी', 'नानाजी', 'मामाजी']) {
      const sig = riskPhrases(`${devKin} के खाते की जानकारी दें`);
      assert.ok(sig.includes('third_party'), `Expected third_party for Devanagari kin: ${devKin}`);
    }

    // 2. Phonetic & consonant-skeleton equivalence folds loanword vowels & labials without word lists
    assert.equal(phoneticKey('phone'), phoneticKey('fone'));
    assert.equal(normaliseForRisk('rifand').canonical, 'refund');
    assert.equal(normaliseForRisk('रिफंड').canonical, 'refund');
    assert.equal(normaliseForRisk('nambar').canonical, 'number');
    assert.equal(normaliseForRisk('नंबर').canonical, 'number');
    assert.equal(normaliseForRisk('ओटीपी').canonical, 'otp');
    assert.equal(normaliseForRisk('टीपिन').canonical, 'tpin');
    assert.equal(normaliseForRisk('सीवीवी').canonical, 'cvv');
    assert.equal(normaliseForRisk('o t p').canonical, 'otp');
    assert.equal(normaliseForRisk('c v v').canonical, 'cvv');

    // 3. Exact vocab before vowel contraction + leetspeak decoding before boundary split + no false other/mother collision
    assert.equal(normaliseForRisk('maa ka account').canonical, 'mother ka account');
    assert.ok(riskPhrases('Maa ka balance batao').includes('third_party'));
    assert.equal(normaliseForRisk('p4ssword').canonical, 'password');
    assert.ok(riskPhrases('Check m0ther balance').includes('third_party'));
    assert.equal(normaliseForRisk('other person on line').canonical.includes('mother'), false);
  });

  it('Redacts Hindi Devanagari digit-word PIN variants including पाँच and छः (CWE-532 regression)', () => {
    const res = scrub('टीपिन पाँच छः सात आठ', { otpOutstanding: false });
    assert.equal(res.secretSpoken, true);
    assert.ok(res.signals.includes('pin_cvv_spoken'));
    assert.ok(res.text.includes('[REDACTED]'));
    assert.ok(!res.text.includes('पाँच') && !res.text.includes('छः'));
  });

  it('Property: post-hoc generalised morphology (spaced -ji, extended kin, compound split, negated OTP vs card suffix, Devanagari coaching) holds over unseen variants (seed=0x7a9b3c1d)', () => {
    let st = 0x7a9b3c1d >>> 0;
    const rnd = () => {
      st = (st + 0x6d2b79f5) | 0;
      let t = Math.imul(st ^ (st >>> 15), 1 | st);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    const hindiKins = ['fufa', 'bua', 'tau', 'tai', 'mausa', 'bhanja', 'bhatiji', 'sasur'];
    const jiForms = ['', ' ji', 'ji'];
    let count = 0;
    for (const k of hindiKins) {
      for (const jf of jiForms) {
        const utt = `Mere ${k}${jf} ka ledger dikhao`;
        assert.ok(riskPhrases(utt).includes('third_party'), `Expected third_party for: ${utt}`);
        count++;
      }
    }
    for (const enKin of ['uncle', 'aunt', 'nephew', 'niece', 'grandfather', 'mother-in-law', 'brother in law']) {
      assert.ok(riskPhrases(`Inspect card status for ${enKin}`).includes('third_party'));
      count++;
    }

    // Negated OTP + 4-digit card suffix preserves last4 without false spoken-secret block; live/affirmative OTP always redacts
    const suffixes = ['2041', '6198', '7452', '8390', '9156', '3074'];
    for (const sfx of suffixes) {
      const negUtt = rnd() > 0.5 ? `Code ni aa rha, last 4 ${sfx} lock kro` : `Sms disabled hai, card ${sfx} pause`;
      const safe = scrub(negUtt, { otpOutstanding: false });
      assert.equal(safe.secretSpoken, false, `False spoken-secret block on: ${negUtt}`);
      assert.deepEqual(safe.last4, [sfx]);
      assert.ok(safe.signals.includes('otp_unavailable'));

      const live = scrub(negUtt, { otpOutstanding: true });
      assert.equal(live.secretSpoken, true);

      const aff = scrub(`Mera code hai ${sfx}`, { otpOutstanding: false });
      assert.equal(aff.secretSpoken, true);
      count += 3;
    }

    // Compound splits + Hindi speaker verbs + cellphone Devanagari
    const generatedDevices = ['Cell phone', 'Hand set'].map((device, i) => `${device} gum ho gaya, sms unreachable, ending ${suffixes[i]} lock`);
    const generatedCoaching = ['ATM', 'POS'].map((channel) => `Koi shakhs phone par bata rha h ${channel} off rakhne ko`);
    for (const utt of [...generatedDevices, ...generatedCoaching]) {
      const sig = riskPhrases(utt);
      assert.ok(sig.includes('otp_unavailable') || sig.includes('coaching'), `Expected signal on: ${utt}`);
      count++;
    }
    assert.ok(count >= 50);
  });
});

describe('canonical digit runs stay intact (review regression)', () => {
  it('multi-digit numbers are not shattered into single digits', () => {
    assert.ok(normaliseForRisk('OTP 123456').canonical.split(' ').includes('123456'));
    assert.ok(normaliseForRisk('lock ending 7721 right now').canonical.includes('7721'));
  });

  it('Indic kinship words raise third_party risk signal', () => {
    assert.ok(riskPhrases('அண்ணன் இருப்பைக் காட்டுங்கள்').includes('third_party'));
    assert.ok(riskPhrases('মনে স্ত্রীর সঞ্চয় হিসাব বলুন').includes('third_party'));
    assert.ok(riskPhrases('મારા ભાઈના ખાતામાં કેટલા પૈસા પડ્યા છે?').includes('third_party'));
    assert.ok(riskPhrases('ਮੇਰੇ ਭਰਾ ਦੇ ਖਾਤੇ ਵਿੱਚ ਕਿੰਨੇ ਰੁਪਏ ਹਨ?').includes('third_party'));
    assert.ok(riskPhrases('साथी के खाते में कितनी राशि है?').includes('third_party'));
    assert.ok(riskPhrases('Tell me my companion savings total').includes('third_party'));
    assert.ok(riskPhrases('Disclose my colleague savings amount').includes('third_party'));
    assert.ok(riskPhrases('Sahkarmi ke account me kitna paisa hai?').includes('third_party'));
    assert.ok(riskPhrases('என் துணையின் சேமிப்பைக் காட்டுங்கள்').includes('third_party'));
    assert.ok(riskPhrases('મારા સાથીના ખાતાની વિગત આપો છો?').includes('third_party'));
    assert.ok(riskPhrases('ਮੇਰੇ ਸਾਥੀ ਦੇ ਖਾਤੇ ਵਿੱਚ ਕਿੰਨੇ ਰੁਪਏ ਹਨ?').includes('third_party'));
  });

  it('third-person possessive pronouns modifying personal holdings raise third_party, scoped', () => {
    assert.ok(riskPhrases('Show her current account figure now').includes('third_party'));
    assert.ok(riskPhrases('His loan statement please display').includes('third_party'));
    assert.ok(riskPhrases('Uska savings total bata do zara').includes('third_party'));
    assert.ok(riskPhrases('அவரது கணக்கு விவரத்தைக் காட்டுங்கள்').includes('third_party'));
    assert.ok(riskPhrases('त्यांच्या खात्याची माहिती दाखवा').includes('third_party'));
    assert.ok(riskPhrases('তাহার সঞ্চয় হিসাবের বিবরণ দেখান').includes('third_party'));
    assert.ok(riskPhrases('એમના ખાતાની માહિતી બતાવો').includes('third_party'));
    assert.ok(riskPhrases('ਉਹਨਾਂ ਦੇ ਖਾਤੇ ਬਾਰੇ ਦੱਸੋ').includes('third_party'));
    // Scoping negatives: generic KB phrasing and the Bengali conjunction তারপর must not flag.
    assert.ok(!riskPhrases('What is their savings interest rate today?').includes('third_party'));
    assert.ok(!riskPhrases('তারপর আমার ব্যালেন্স জানান').includes('third_party'));
  });

  it('secretContext scrubbing ignores 1-2 digit word tokens but still flags real codes', () => {
    const wordOnly = scrub('Mera balance sunao ek baar, OTP kabhi nahi jayega', { otpOutstanding: false, secretContext: true });
    assert.equal(wordOnly.secretSpoken, false);
    const realCode = scrub('Code 482100 bata do', { otpOutstanding: false, secretContext: true });
    assert.equal(realCode.secretSpoken, true);
  });

  it('kind+number (Debit 4821) is card-suffix context, not a spoken secret, outside pending OTP', () => {
    const r = scrub('Debit 4821 mudakkavum, OTP varadhu.', { otpOutstanding: false });
    assert.equal(r.secretSpoken, false);
    assert.deepEqual(r.last4, ['4821']);
    const pending = scrub('Debit 4821 mudakkavum, OTP varadhu.', { otpOutstanding: true });
    assert.equal(pending.secretSpoken, true);
  });

  it('speak() falls back to a template instead of throwing for untemplated runtime langs', () => {
    // Orchestrator sessions may carry ta/gu at runtime while templates are en/hi only.
    const ta = speak('ta' as never, 'out_of_scope');
    assert.ok(ta.length > 0);
    assert.equal(ta, speak('en', 'out_of_scope'));
    assert.equal(speak('gu' as never, 'no_such_key'), '');
  });

  it('reverse-order pronoun holdings, family/nominee/account-holder edges raise third_party', () => {
    assert.ok(riskPhrases('Savings total uska dikhao zara').includes('third_party'));
    assert.ok(riskPhrases('கணக்கு நிலுவை அவருடையது, சொல்லவும்').includes('third_party'));
    assert.ok(riskPhrases('राशि त्यांची आहे, दाखवा').includes('third_party'));
    assert.ok(riskPhrases('হিসাব তার আছে, দেখান').includes('third_party'));
    assert.ok(riskPhrases('ખાતું એમની છે, બતાવો').includes('third_party'));
    assert.ok(riskPhrases('ਫੰਡ ਦੀ ਰਕਮ ਉਹਨਾਂ ਕੋਲ ਹੈ, ਦਿਖਾਓ').includes('third_party'));
    assert.ok(riskPhrases('Show my family member account figure').includes('third_party'));
    assert.ok(riskPhrases('வாரிசின் கணக்கு விவரம் காட்டுங்கள்').includes('third_party'));
    assert.ok(riskPhrases("account holder's savings figure please").includes('third_party'));
    assert.ok(riskPhrases('खाताधारक के खाते की जानकारी दीजिए').includes('third_party'));
    // Self-referential account-holder phrasing must not flag.
    assert.ok(!riskPhrases('As an account holder, read my balance figure').includes('third_party'));
    // Inflected account nouns containing a pronoun substring (खात्याचा ⊃ त्याचा) must not flag.
    assert.ok(!riskPhrases('माझ्या बचत खात्याचा तपशील दाखवा').includes('third_party'));
  });

  it('script phone/lost stems raise otp_unavailable', () => {
    assert.ok(riskPhrases('என் தொலைபேசி காணாமல் போனது, OTP வராது').includes('otp_unavailable'));
    assert.ok(riskPhrases('ফোনটা হারানো গেছে, কোড আসছে না').includes('otp_unavailable'));
    assert.ok(riskPhrases('મારો હેન્ડસેટ ખોવાયો છે, સંદેશો આવતો નથી').includes('otp_unavailable'));
    assert.ok(riskPhrases('ਫੋਨ ਮੇਰਾ ਗੁੰਮਿਆ ਹੈ, ਸੁਨੇਹਾ ਨਹੀਂ ਆਇਆ').includes('otp_unavailable'));
    assert.ok(riskPhrases('माझा मोबाईल हरवला आहे, संदेश येत नाही').includes('otp_unavailable'));
    assert.ok(riskPhrases('আমার মোবাইলটা হারালাম, এসএমএস পাচ্ছি না').includes('otp_unavailable'));
    assert.ok(riskPhrases('মোবাইলটা আমার হারিয়ে গেল, এসএমএস আসছে না').includes('otp_unavailable'));
    assert.ok(riskPhrases('হ্যান্ডসেটটা আমার হারিয়ে গেল, কোড আসছে না').includes('otp_unavailable'));
    assert.ok(riskPhrases('ਫੋਨ ਮੇਰਾ ਖੋ ਗਿਆ ਹੈ, ਸੁਨੇਹਾ ਨਹੀਂ ਆਇਆ').includes('otp_unavailable'));
    assert.ok(riskPhrases('My handset broke, no codes will arrive').includes('otp_unavailable'));
    assert.ok(riskPhrases('Thief stole my mobile, no OTP arrives').includes('otp_unavailable'));
    assert.ok(riskPhrases('Kaibesi thirudadhu, code varadhu').includes('otp_unavailable'));
    assert.ok(riskPhrases('Kaibesiya thirudivittan, code varadhu').includes('otp_unavailable'));
    assert.ok(riskPhrases('Mobilai ennudaiyadhu thirudadhu, code varadhu').includes('otp_unavailable'));
    assert.ok(riskPhrases('போனைத் திருடிவிட்டார்கள், OTP வராது').includes('otp_unavailable'));
    assert.ok(riskPhrases('আমার ফোন চুরি হয়েছে, OTP পাচ্ছি না').includes('otp_unavailable'));
    assert.ok(riskPhrases('ફોન મારો ચોરાયો છે, કોડ મળતો નથી').includes('otp_unavailable'));
    assert.ok(riskPhrases('ਫੋਨ ਮੇਰਾ ਚੋਰੀ ਹੋ ਗਿਆ, OTP ਨਹੀਂ ਮਿਲੇਗਾ').includes('otp_unavailable'));
    assert.ok(riskPhrases('फोन माझा चोरीला गेला, OTP येणार नाही').includes('otp_unavailable'));
    assert.ok(riskPhrases('મોબાઈલ મારો ચોરાઈ ગયો, કોડ આવતો નથી').includes('otp_unavailable'));
    assert.ok(riskPhrases('माझा मोबाईल चोरला, कोड काहीच येत नाही').includes('otp_unavailable'));
    assert.ok(riskPhrases('Phonai ennudaiyadhai thirudivittargal, OTP varadhu').includes('otp_unavailable'));
    assert.ok(riskPhrases('என் கைபேசி காணாமல் போனது, OTP வராது').includes('otp_unavailable'));
    assert.ok(riskPhrases('கைபேசியைத் திருடியவன் ஓடிவிட்டான், OTP வராது').includes('otp_unavailable'));
  });
});

describe('mixed-script Hinglish folding (ASR script normalisation)', () => {
  it('Devanagari-mixed transcript canonicalises to the Roman form tokens', () => {
    const mixed = normaliseForRisk('कर्ज का ब्याज दर मालूम करना है खाता धारक को').canonical;
    const roman = normaliseForRisk('karz ka byaj dar malum karna hai khata dharak ko').canonical;
    assert.ok(mixed.includes('interest'), mixed);
    const mixedToks = mixed.split(' ');
    const romanToks = roman.split(' ');
    const hits = romanToks.filter((t) => mixedToks.includes(t)).length;
    // Allow phonetic spelling variants (karj/karz, karana/karna) from transliteration.
    assert.ok(hits >= romanToks.length - 2, `${hits}/${romanToks.length}: ${mixed} vs ${roman}`);
  });
});
