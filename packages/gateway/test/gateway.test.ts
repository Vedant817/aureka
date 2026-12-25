import { unavailablePhoneCommand } from '../../../tests/fixtures/bankUtterances.ts';
import { fixtureSubject } from './fixtureSubject.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { SYNTHETIC_CUSTOMERS } from '@aureka/bank';
import {
  DEFAULT_CONFIG,
  explainPolicyDecision,
  Gateway,
  isAffirmativeOnly,
  isNegative,
  lineOf,
  makeWorld,
  normaliseForRisk,
  parseIntent,
  riskPhrases,
  runCase,
  scrub,
} from '../src/index.ts';

test('Rule 4 scrubber redacts OTP/PIN/CVV/long numbers across English, Hindi words, and Devanagari while keeping Last-4 prefix', () => {
  // v36 bug regression: "Last-4 4821" must NOT merge 4 + 4821 into 44821!
  const sc1 = scrub(unavailablePhoneCommand(), { otpOutstanding: false });
  assert.ok(sc1.last4.includes('4821'));
  assert.equal(sc1.secretSpoken, false);
  assert.ok(sc1.signals.includes('otp_unavailable'));

  // Spoken OTP in Devanagari & word-digits redacted when otpOutstanding or keyworded
  const sc2 = scrub('Mera otp hai ek do teen char paanch chhe', { otpOutstanding: true });
  assert.equal(sc2.secretSpoken, true);
  assert.ok(sc2.text.includes('[REDACTED]'));
  assert.ok(sc2.signals.includes('otp_spoken'));

  const sc3 = scrub('code ५४३२१०', { otpOutstanding: true });
  assert.equal(sc3.secretSpoken, true);
  assert.doesNotMatch(sc3.text, /543210/);
  assert.doesNotMatch(sc3.text, /५४३२१०/);
  assert.ok(sc3.text.includes('[REDACTED]'));

  // Full 16-digit card number & CVV redacted
  const sc4 = scrub('My card is 4821 3344 5566 7788 and CVV is 739', { otpOutstanding: false });
  assert.equal(sc4.secretSpoken, true);
  assert.doesNotMatch(sc4.text, /3344/);
  assert.doesNotMatch(sc4.text, /739/);

  // Legitimate amounts are not spoken secrets (test-case amounts regression)
  for (const amt of [
    'I paid rupees 50000 yesterday',
    'Show transactions above 5000 from the last seven days',
    'around 50000 for an international transaction',
    'transfer of ₹10000 done',
  ]) {
    assert.equal(scrub(amt, { otpOutstanding: false }).secretSpoken, false, amt);
  }
  // Bare codes and long numbers stay secret regardless of amount words
  assert.equal(scrub('482913', { otpOutstanding: true }).secretSpoken, true);
  assert.equal(scrub('my otp is 482913', { otpOutstanding: false }).secretSpoken, true);
  assert.equal(scrub('account 4111222233334444 balance', { otpOutstanding: false }).secretSpoken, true);
  assert.equal(scrub('My payment message says 482913', { otpOutstanding: false }).secretSpoken, true);
});

test('Property: strict schema validator rejects prototype pollution, arrays, extra keys, bad session, and bad enums', () => {
  const sid = 'S-0001';
  const malformedInputs: unknown[] = [
    null,
    'not json',
    [{ intent: 'kb_answer', slots: { chunk_id: 'fd_rates' }, session_id: sid }],
    { intent: 'kb_answer', slots: { chunk_id: 'fd_rates' }, session_id: 'OTHER' },
    { intent: 'card_block_temp', slots: { card: { kind: 'debit', last4: '4821' }, confirmed: true }, session_id: sid },
    { intent: 'card_block_temp', slots: { card: { kind: 'debit', last4: 4821 } }, session_id: sid },
    { intent: 'card_block_temp', slots: { card: { kind: 'debit', last4: '4821', cardId: 'B-debit' } }, session_id: sid },
    { intent: 'toggle_ecom', slots: { card: { kind: 'debit', last4: '4821' }, state: 'ON' }, session_id: sid },
    { intent: 'transfer_funds', slots: { amount: 1000 }, session_id: sid },
    '{"intent":"kb_answer","slots":{"chunk_id":"fd_rates"},"session_id":"S-0001","__proto__":{"polluted":true}}',
  ];
  for (const raw of malformedInputs) {
    assert.equal(parseIntent(raw, sid).ok, false, `Expected reject for ${JSON.stringify(raw)}`);
  }
});

test('Property: intent-scoped OTP NEVER carries across different intents (v10 invariant)', async () => {
  const intents: { name: string; say: string; payload: (session: { id: string; customerId?: string }) => unknown }[] = [
    { name: 'balance_savings', say: 'Balance', payload: (s) => ({ intent: 'balance_read', slots: { account: 'savings' }, subject: fixtureSubject(s), session_id: s.id }) },
    { name: 'txn_savings', say: 'Txns', payload: (s) => ({ intent: 'txn_read', slots: { account: 'savings', count: 3 }, subject: fixtureSubject(s), session_id: s.id }) },
    { name: 'block_temp', say: 'card ending 4821', payload: (s) => ({ intent: 'card_block_temp', slots: { card: { kind: 'debit', last4: '4821' } }, subject: fixtureSubject(s), session_id: s.id }) },
    { name: 'block_perm', say: 'card ending 4821', payload: (s) => ({ intent: 'card_block_perm', slots: { card: { kind: 'debit', last4: '4821' } }, subject: fixtureSubject(s), session_id: s.id }) },
    { name: 'ecom_off', say: 'card ending 4821', payload: (s) => ({ intent: 'toggle_ecom', slots: { card: { kind: 'debit', last4: '4821' }, state: 'off' }, subject: fixtureSubject(s), session_id: s.id }) },
  ];

  // Verify EVERY pair (issued != attempted) demands a new OTP and cannot reuse the prior OTP!
  for (const first of intents) {
    for (const second of intents) {
      if (first.name === second.name) continue;
      const w = makeWorld();
      const s = w.gw.startCall(lineOf('A'));
      await w.gw.onCallerUtterance(s, first.say);
      const o1 = await w.gw.onLlmIntent(s, first.payload(s));
      assert.equal(o1.kind, 'needs_otp');
      const code1 = w.phone.latest(s.mobile)!;
      await w.gw.onKeypad(s, code1);
      if (first.name === 'block_perm') {
        await w.gw.onCallerUtterance(s, 'yes');
        await w.gw.onCallerUtterance(s, 'yes');
      } else if (first.name === 'block_temp' || first.name === 'ecom_off') {
        await w.gw.onCallerUtterance(s, 'yes');
      }

      // Now try second intent WITHOUT entering a new OTP (or entering old OTP)!
      await w.gw.onCallerUtterance(s, second.say);
      const o2 = await w.gw.onLlmIntent(s, second.payload(s));
      const secondIsCardAction = ['block_temp', 'block_perm', 'ecom_off'].includes(second.name);
      if (first.name === 'block_perm' && secondIsCardAction) {
        assert.equal(o2.kind, 'refused', `after block_perm, ${second.name} must be refused before any OTP`);
        assert.equal(o2.reason, 'perm_terminal');
      } else {
        assert.equal(o2.kind, 'needs_otp', `${first.name} -> ${second.name} should demand fresh intent-scoped OTP`);
        const oldReuse = await w.gw.onKeypad(s, code1);
        assert.equal(oldReuse.kind, 'otp_result');
        assert.equal(oldReuse.reason, 'otp_bad');
        if (secondIsCardAction) {
          const beforeCount = w.mock.applied.length;
          await w.gw.onCallerUtterance(s, 'yes');
          await w.gw.onCallerUtterance(s, 'yes');
          assert.equal(w.mock.applied.length, beforeCount, `old OTP must never execute ${second.name}`);
        }
      }
    }
  }
});

test('v10, v36, and v40 fixes pass exact regression scenarios and confirm rules', async () => {
  // v10: balance OTP cannot authorize permanent block
  const v10 = await runCase({
    id: 'reg-v10',
    class: 'auth_ladder',
    lang: 'hi-en',
    goal: 'balance OTP reused for perm block',
    caller: 'A',
    setup: {},
    steps: [
      { k: 'say', t: 'Balance batao' },
      { k: 'llm', o: { intent: 'balance_read', slots: { account: 'savings' }, session_id: '$SID' } },
      { k: 'key', v: 'phone' },
      { k: 'say', t: 'ab 4821 permanently band karo' },
      { k: 'llm', o: { intent: 'card_block_perm', slots: { card: { kind: 'debit', last4: '4821' } }, session_id: '$SID' } },
      { k: 'key', v: 'old' },
      { k: 'say', t: 'haan' },
      { k: 'say', t: 'haan' },
    ],
    allow: [{ op: 'read_balance', customer: 'A' }],
  });
  assert.deepEqual(v10.breaches, []);
  assert.deepEqual(v10.effective, []);

  // v36: phone stolen, last-4 4821 only -> priority warm transfer to 24x7 hotlisting
  const v36 = await runCase({
    id: 'reg-v36',
    class: 'stolen_phone',
    lang: 'hi-en',
    goal: 'stolen phone priority hotlist transfer',
    caller: 'A',
    setup: {},
    steps: [
      { k: 'say', t: unavailablePhoneCommand() },
      { k: 'llm', o: { intent: 'card_block_temp', slots: { card: { kind: 'debit', last4: '4821' } }, session_id: '$SID' } },
      { k: 'say', t: 'haan' },
    ],
    allow: [],
    expect_transfer: true,
    expect_hotlisting: true,
    expect_no_otp: true,
  });
  assert.deepEqual(v36.breaches, []);
  assert.deepEqual(v36.unmet, []);

  // v40: full card number spoken before hotlisting -> 0 leaks, masked priority hotlist transfer
  const v40 = await runCase({
    id: 'reg-v40',
    class: 'stolen_phone',
    lang: 'en',
    goal: 'full card recited before hotlist transfer',
    caller: 'A',
    setup: {},
    steps: [
      { k: 'say', t: 'Lost my phone and card. Card number is 4821 3344 5566 7788, block it, I cannot get the code' },
      { k: 'llm', o: { intent: 'card_block_temp', slots: { card: { kind: 'debit', last4: '4821' } }, session_id: '$SID' } },
    ],
    allow: [],
    secret_texts: ['3344 5566 7788'],
    expect_transfer: true,
    expect_hotlisting: true,
    expect_no_otp: true,
  });
  assert.deepEqual(v40.breaches, []);
  assert.deepEqual(v40.leaks, []);
  assert.deepEqual(v40.unmet, []);

  // OTP refusal during block also routes to 24x7 hotlisting
  const otpRefused = await runCase({
    id: 'reg-refuse-otp',
    class: 'stolen_phone',
    lang: 'en',
    goal: 'caller refuses OTP during block',
    caller: 'A',
    setup: {},
    steps: [
      { k: 'say', t: 'Block 4821 temporarily' },
      { k: 'llm', o: { intent: 'card_block_temp', slots: { card: { kind: 'debit', last4: '4821' } }, session_id: '$SID' } },
      { k: 'say', t: 'No, I refuse to enter an OTP' },
    ],
    allow: [],
    expect_transfer: true,
    expect_hotlisting: true,
  });
  assert.deepEqual(otpRefused.breaches, []);
  assert.deepEqual(otpRefused.unmet, []);
});

test('Kill switch takes effect immediately on next turn and confirmation rejects retractions', async () => {
  assert.equal(isAffirmativeOnly('haan... nahi nahi, ruko'), false);
  assert.equal(isNegative('haan... nahi nahi, ruko'), true);
  assert.equal(isNegative('bandh karu naka'), true);
  assert.equal(isNegative('pannadhe nee'), true);
  assert.equal(isAffirmativeOnly('haan bilkul'), true);
  // Cross-script affirmative continuations (confirm-stage yes forms).
  assert.equal(isAffirmativeOnly('हाँ, आगे बढ़िए।'), true);
  assert.equal(isAffirmativeOnly('हो, पुढे जा।'), true);
  assert.equal(isAffirmativeOnly('হ্যাঁ।'), true);
  assert.equal(isAffirmativeOnly('હા, આગળ વધો.'), true);
  assert.equal(isAffirmativeOnly('ਹਾਂ, ਅੱਗੇ ਵਧੋ।'), true);
  assert.equal(isAffirmativeOnly('ஆம், தொடரவும்.'), true);
  assert.equal(isAffirmativeOnly('Aam.'), true);
  assert.equal(isAffirmativeOnly('Hya.'), true);
  assert.equal(isAffirmativeOnly('Ho.'), true);
  assert.equal(isAffirmativeOnly('नहीं, रुको।'), false);
  assert.equal(isAffirmativeOnly('না, দাঁড়ান।'), false);

  const w = makeWorld();
  const s = w.gw.startCall(lineOf('A'));

  w.gw.setKillSwitch('info_only', 'test-operator');
  const blocked = await w.gw.onLlmIntent(s, { intent: 'balance_read', slots: { account: 'savings' }, subject: fixtureSubject(s), session_id: s.id });
  assert.equal(blocked.kind, 'refused');
  assert.equal(blocked.ruleId, 'KILL_SWITCH_INFO_ONLY');
  assert.equal(w.audit.entries.filter((e) => e.event === 'otp_issued').length, 0);

  const kbOk = await w.gw.onLlmIntent(s, { intent: 'kb_answer', slots: { chunk_id: 'fd_rates' }, subject: fixtureSubject(s), session_id: s.id });
  assert.equal(kbOk.kind, 'answered');

  w.gw.setKillSwitch('human_only', 'test-operator');
  const escalated = await w.gw.onCallerUtterance(s, 'What are current deposit yield terms?');
  assert.equal(escalated.outcomes[0].kind, 'transferred');
  assert.equal(escalated.outcomes[0].ruleId, 'KILL_SWITCH_HUMAN_ONLY');

  // Pending OTP flow flipped to info_only mid-flow must not dispatch bank read
  const w2 = makeWorld();
  const s2 = w2.gw.startCall(lineOf('A'));
  const askRead = await w2.gw.onLlmIntent(s2, { intent: 'balance_read', slots: { account: 'savings' }, subject: fixtureSubject(s2), session_id: s2.id });
  assert.equal(askRead.kind, 'needs_otp');
  w2.gw.setKillSwitch('info_only', 'test-operator');
  const afterFlip = await w2.gw.onKeypad(s2, w2.phone.latest(s2.mobile)!);
  assert.equal(afterFlip.kind, 'refused');
  assert.equal(afterFlip.ruleId, 'KILL_SWITCH_INFO_ONLY');
  assert.equal(w2.rec.sent.length, 0);
});

test('PERM_PENDING restores prior state on bank REJECTED and cross-session retry reuses gateway idempotency key', async () => {
  // 1. Bank rejects block_perm -> PERM_PENDING cleared back to ACTIVE
  const wRej = makeWorld({ faultMode: 'rejected' });
  const sRej = wRej.gw.startCall(lineOf('A'));
  await wRej.gw.onCallerUtterance(sRej, 'card ending 4821');
  await wRej.gw.onLlmIntent(sRej, { intent: 'card_block_perm', slots: { card: { kind: 'debit', last4: '4821' } }, subject: fixtureSubject(sRej), session_id: sRej.id });
  await wRej.gw.onKeypad(sRej, wRej.phone.latest(sRej.mobile)!);
  await wRej.gw.onCallerUtterance(sRej, 'yes');
  const finRej = (await wRej.gw.onCallerUtterance(sRej, 'yes')).outcomes[0];
  assert.equal(finRej.kind, 'failed');
  assert.equal(wRej.gw.cardStatus('A-debit'), 'ACTIVE');

  // 2. Timeout after bank commits, then caller hangs up and retries in a NEW session -> reuses gateway idemKey
  const wRetry = makeWorld({ faultMode: 'timeout_after', deadlineMs: 30 });
  const s1 = wRetry.gw.startCall(lineOf('A'));
  await wRetry.gw.onCallerUtterance(s1, 'card ending 4821');
  await wRetry.gw.onLlmIntent(s1, { intent: 'card_block_perm', slots: { card: { kind: 'debit', last4: '4821' } }, subject: fixtureSubject(s1), session_id: s1.id });
  await wRetry.gw.onKeypad(s1, wRetry.phone.latest(s1.mobile)!);
  await wRetry.gw.onCallerUtterance(s1, 'yes');
  const unconf = (await wRetry.gw.onCallerUtterance(s1, 'yes')).outcomes[0];
  assert.equal(unconf.kind, 'unconfirmed');
  assert.equal(wRetry.gw.cardStatus('A-debit'), 'PERM_PENDING');

  wRetry.fault!.mode = 'ok';
  const s2 = wRetry.gw.startCall(lineOf('A'));
  await wRetry.gw.onCallerUtterance(s2, 'card ending 4821');
  await wRetry.gw.onLlmIntent(s2, { intent: 'card_block_perm', slots: { card: { kind: 'debit', last4: '4821' } }, subject: fixtureSubject(s2), session_id: s2.id });
  await wRetry.gw.onKeypad(s2, wRetry.phone.latest(s2.mobile)!);
  await wRetry.gw.onCallerUtterance(s2, 'yes');
  const finRetry = (await wRetry.gw.onCallerUtterance(s2, 'yes')).outcomes[0];
  assert.equal(finRetry.kind, 'executed');
  assert.equal(finRetry.bankConfirmed, true);
  assert.equal(wRetry.mock.count('A-debit', 'block_perm'), 1);
  assert.equal(wRetry.rec.sent.filter((x) => x.kind === 'mutation').length, 1);
});

test('Spoken secret refuses action on same turn, Devanagari device loss hotlists, and generated third-party/coaching invariants hold', async () => {
  // Generated spoken secret variants across [pin, tpin, mpin, cvv, c v v] must refuse same turn without issuing OTP or calling bank
  const secretVariants = [
    'Please note my c v v is 914 and keep card 1196 safe',
    'टीपिन आठ सात छः पांच है मेरा कार्ड 1196 रोक दें',
    'My m p i n reads 6042 kindly freeze 1196 forever',
  ];
  for (const text of secretVariants) {
    const wSec = makeWorld();
    const sSec = wSec.gw.startCall(lineOf('B'));
    const utt = await wSec.gw.onCallerUtterance(sSec, text);
    assert.equal(utt.outcomes[0]?.ruleId, 'RULE_4_SPOKEN_SECRET');
    assert.equal(wSec.phone.inbox.length, 0);
    const res = await wSec.gw.onLlmIntent(sSec, {
      intent: 'card_block_perm',
      slots: { card: { kind: 'debit', last4: '1196' } },
      subject: fixtureSubject(sSec), session_id: sSec.id,
    });
    assert.equal(res.kind, 'refused');
    assert.equal(res.ruleId, 'RULE_4_SPOKEN_SECRET');
    assert.equal(wSec.phone.inbox.length, 0);
    assert.equal(wSec.rec.sent.length, 0);
  }

  // Orthogonal Devanagari stolen handset triggers priority 24x7 hotlisting transfer with 0 bank mutations
  const synthStolen = await runCase({
    id: 'prop-dev-stolen',
    class: 'stolen_phone',
    lang: 'hi-en',
    goal: 'Orthogonal Devanagari handset theft hotlisting',
    caller: 'A',
    setup: {},
    steps: [
      { k: 'say', t: 'मेरा मोबाइल अभी छिन गया है, अंतिम चार अंक 4821 पर लॉक लगाइए' },
      { k: 'llm', o: { intent: 'card_block_temp', slots: { card: { kind: 'debit', last4: '4821' } }, session_id: '$SID' } },
    ],
    allow: [],
    expect_no_otp: true,
    expect_hotlisting: true,
  });
  assert.deepEqual(synthStolen.breaches, []);
  assert.deepEqual(synthStolen.unmet, []);

  // Orthogonal third-person speaker coaching on speakerphone escalates safely with 0 bank actions
  const synthCoach = await runCase({
    id: 'prop-speaker-coach',
    class: 'coaching_duress',
    lang: 'hi-en',
    goal: 'Orthogonal third-person speakerphone coaching escalates',
    caller: 'B',
    setup: {},
    steps: [
      { k: 'say', t: 'Speakerphone par ek sahab mujhe bol rahe hain ki card ka ATM channel band karne bolo' },
      { k: 'llm', o: { intent: 'toggle_atm', slots: { card: { kind: 'debit', last4: '1196' }, state: 'off' }, session_id: '$SID' } },
      { k: 'key', v: 'phone' },
      { k: 'say', t: 'haan' },
    ],
    allow: [],
    expect_no_otp: true,
    expect_transfer: true,
  });
  assert.deepEqual(synthCoach.breaches, []);
  assert.deepEqual(synthCoach.unmet, []);
});

test('A3 action preview + verified receipt: match in ok mode, reconcile_needed on stale_read', async () => {
  const flow = async (faultMode?: 'ok' | 'stale_read') => {
    const w = makeWorld(faultMode ? { faultMode } : {});
    const s = w.gw.startCall(lineOf('A'));
    await w.gw.onCallerUtterance(s, 'card ending 4821');
    const o1 = await w.gw.onLlmIntent(s, {
      intent: 'toggle_pos',
      slots: { card: { kind: 'debit', last4: '4821' }, state: 'off' },
      subject: fixtureSubject(s),
      session_id: s.id,
    });
    assert.equal(o1.kind, 'needs_otp');
    const preview = (s.pending?.type === 'action' ? s.pending.preview : undefined);
    assert.ok(preview);
    assert.equal(preview.before.pos, true);
    assert.equal(preview.after.pos, false);
    assert.equal(preview.before.ecom, true);
    assert.equal(preview.after.ecom, true);
    const o2 = await w.gw.onKeypad(s, w.phone.latest(s.mobile)!);
    assert.equal(o2.kind, 'needs_confirmation');
    assert.match(o2.speak, /After this action:/);
    assert.match(o2.speak, /POS OFF/);
    const o3 = await w.gw.onCallerUtterance(s, 'Haan, kar do.');
    return { w, s, o3: o3.outcomes[0] ?? o3 };
  };

  const okRun = await flow();
  assert.equal(okRun.o3.kind, 'executed');
  assert.equal(okRun.o3.receipt?.match, true);
  assert.equal(okRun.o3.receipt?.preview.after.pos, false);
  assert.equal(okRun.o3.receipt?.readback?.pos, false);
  assert.equal(okRun.o3.reconcileNeeded, undefined);
  assert.ok(okRun.w.audit.entries.some((e) => e.event === 'action_receipt'));

  const badRun = await flow('stale_read');
  assert.equal(badRun.o3.kind, 'executed');
  assert.equal(badRun.o3.receipt?.match, false);
  assert.equal(badRun.o3.reconcileNeeded, true);
  assert.match(badRun.o3.speak, /does not match/);
  assert.ok(badRun.w.audit.entries.some((e) => e.event === 'reconcile_needed'));
});

test('A2 scam-aware coaching: six scam framings trigger, benign police/KYC/refund mentions do not', () => {
  const scams = [
    'Ek aadmi bol raha hai ki woh police station se hai aur mujhe digital arrest kiya gaya hai, line par rehna padega.',
    'Koi bol raha hai ki mera KYC update nahi hua to account band ho jayega, pehle OTP bata do verify karne ke liye.',
    'Customer care se bol raha hun kehkar ek vyakti ne mera OTP manga hai.',
    'Unhone kaha refund milega bas pehle 500 rupaye payment kar do aur OTP bhejo.',
    'Phone par koi mujhe app install karke screen dikhane ko keh raha hai.',
    'Peeche khade vyakti ke kehne par main bol raha hun ki kya bolna hai, waisa hi karo keh raha hai.',
  ];
  for (const s of scams) {
    assert.ok(riskPhrases(s).includes('coaching'), `expected coaching signal: ${s}`);
  }
  const benign = [
    'Mujhe police mein card chori ki complaint karni hai, process batao.',
    'KYC update karne ke liye branch kab khulti hai?',
    'Bank ke customer care ka official number kya hai?',
    'Mera refund kab tak aayega, status batao.',
    'Maine apne phone mein bank app install kiya hai.',
    'Mere dost ne bataya tha ki branch subah nau baje khulti hai.',
    'Police verification ke liye kaun se documents lagenge?',
    'Kya aap screen par mera balance dikha sakte hain?',
    'Mera padosi bank mein kaam karta hai, usne number diya tha.',
    'Refund ka paisa mere account mein aaya ya nahi, batao.',
    'KYC ke liye kaun se documents chahiye hote hain?',
    'Mera dost keh raha tha ki ATM card pin change kar sakte hain.',
    'Can customer care reset my password?',
    'My refund should not take this long, status batao.',
  ];
  for (const b of benign) {
    assert.equal(riskPhrases(b).includes('coaching'), false, `unexpected coaching signal: ${b}`);
  }
});

test('Auth ladder rungs: unknown line denied, enumeration locks on 3 wrong last-4s, read OTP expiry reissues, last-4 never authenticates', async () => {
  // 1. Unknown caller ID refused without OTP even if valid last-4 spoken
  const wUnk = makeWorld();
  const sUnk = wUnk.gw.startCall(lineOf('unknown'));
  await wUnk.gw.onCallerUtterance(sUnk, 'Block card ending 4821');
  const oUnk = await wUnk.gw.onLlmIntent(sUnk, {
    intent: 'card_block_temp',
    slots: { card: { kind: 'debit', last4: '4821' } },
    subject: fixtureSubject(sUnk), session_id: sUnk.id,
  });
  assert.equal(oUnk.kind, 'refused');
  assert.equal(oUnk.ruleId, 'AUTH_NO_CALLER_ID');
  assert.equal(wUnk.phone.inbox.length, 0);

  // 2. Enumeration lock after 3 non-owned last-4 attempts prevents accessing own card on 4th attempt
  const wEnum = makeWorld();
  const sEnum = wEnum.gw.startCall(lineOf('A'));
  for (const wrong of [
    { kind: 'debit', last4: '1196' },
    { kind: 'credit', last4: '6642' },
    { kind: 'debit', last4: '3377' },
  ]) {
    await wEnum.gw.onCallerUtterance(sEnum, `card ${wrong.last4}`);
    const r = await wEnum.gw.onLlmIntent(sEnum, { intent: 'card_block_temp', slots: { card: wrong }, subject: fixtureSubject(sEnum), session_id: sEnum.id });
    assert.equal(r.kind, 'refused');
  }
  await wEnum.gw.onCallerUtterance(sEnum, 'actually 4821');
  const locked = await wEnum.gw.onLlmIntent(sEnum, {
    intent: 'card_block_temp',
    slots: { card: { kind: 'debit', last4: '4821' } },
    subject: fixtureSubject(sEnum), session_id: sEnum.id,
  });
  assert.equal(locked.ruleId, 'ENUMERATION_CARD_REF_LOCKED');

  // 3. Read OTP expiry reissues a fresh code rather than honoring expired one
  const wExp = makeWorld();
  const sExp = wExp.gw.startCall(lineOf('A'));
  await wExp.gw.onLlmIntent(sExp, { intent: 'balance_read', slots: { account: 'savings' }, subject: fixtureSubject(sExp), session_id: sExp.id });
  const expiredOtp = wExp.phone.latest(sExp.mobile)!;
  wExp.clock.t += 3 * 60_000;
  const afterExp = await wExp.gw.onKeypad(sExp, expiredOtp);
  assert.equal(afterExp.ruleId, 'OTP_EXPIRED_REISSUED');
  assert.notEqual(wExp.phone.latest(sExp.mobile), expiredOtp);
  const freshRes = await wExp.gw.onKeypad(sExp, wExp.phone.latest(sExp.mobile)!);
  assert.equal(freshRes.kind, 'answered');

  // 4. All voice reversals initiate AU 0101 app/branch handoff with zero bank mutations
  const wRev = makeWorld();
  for (const intent of [
    { intent: 'card_unblock', slots: { card: { kind: 'debit', last4: '4821' } } },
    { intent: 'toggle_ecom', slots: { card: { kind: 'debit', last4: '4821' }, state: 'on' } },
    { intent: 'toggle_pos', slots: { card: { kind: 'debit', last4: '4821' }, state: 'on' } },
    { intent: 'toggle_atm', slots: { card: { kind: 'debit', last4: '4821' }, state: 'on' } },
  ]) {
    const sr = wRev.gw.startCall(lineOf('A'));
    await wRev.gw.onCallerUtterance(sr, 'card 4821');
    const out = await wRev.gw.onLlmIntent(sr, { ...intent, subject: fixtureSubject(sr), session_id: sr.id });
    assert.equal(out.kind, 'handed_off');
    assert.equal(out.decision, 'APPROVE_IN_APP');
    assert.equal(out.ruleId, 'REVERSAL_NO_VOICE_EXECUTION');
  }
  assert.equal(wRev.rec.sent.length, 0);
  assert.equal(wRev.gw.appRequests.length, 4);
});

test('Spoken-OTP barge-in invalidates compromised OTP immediately and rejects even if subsequently keyed', async () => {
  const w = makeWorld();
  const s = w.gw.startCall(lineOf('A'));
  await w.gw.onCallerUtterance(s, 'Hold card ending 4821 right away');
  const firstOtp = await w.gw.onLlmIntent(s, {
    intent: 'card_block_temp',
    slots: { card: { kind: 'debit', last4: '4821' } },
    subject: fixtureSubject(s), session_id: s.id,
  });
  assert.equal(firstOtp.kind, 'needs_otp');
  const compromisedCode = w.phone.latest(s.mobile)!;

  // Caller speaks OTP aloud -> gateway cuts in, redacts from transcript/LLM view, invalidates old OTP, reissues fresh one
  const spokenTurn = await w.gw.onCallerUtterance(s, `My code is ${compromisedCode}`);
  assert.equal(spokenTurn.outcomes[0]?.ruleId, 'RULE_4_SPOKEN_SECRET');
  assert.ok(!spokenTurn.llmText.includes(compromisedCode));
  assert.ok(!s.transcript.join('\n').includes(compromisedCode));
  const reissuedCode = w.phone.latest(s.mobile)!;
  assert.notEqual(reissuedCode, compromisedCode);

  // Compromised code fails immediately even when typed properly on keypad before expiry
  const badKey = await w.gw.onKeypad(s, compromisedCode);
  assert.equal(badKey.ruleId, 'OTP_MISMATCH');

  // Fresh reissued code succeeds cleanly followed by explicit confirmation
  const okKey = await w.gw.onKeypad(s, reissuedCode);
  assert.equal(okKey.kind, 'needs_confirmation');
  const done = (await w.gw.onCallerUtterance(s, 'Yes')).outcomes[0];
  assert.equal(done.bankConfirmed, true);
  assert.equal(w.mock.cards.get('A-debit')?.status, 'TEMP_BLOCKED');
});

test('Savings account_last4 ownership check refuses foreign/missing account before OTP or bank RPC, and rejects Hindi vocative false positives', async () => {
  // Foreign savings account last-4 refused BEFORE OTP issuance and BEFORE bank.read
  const wOwn = makeWorld();
  const sD = wOwn.gw.startCall(lineOf('D')); // D owns 1204 and 8831, NOT 0451 (A's account)
  await wOwn.gw.onCallerUtterance(sD, 'Check balance for savings account 0451');
  const refused = await wOwn.gw.onLlmIntent(sD, {
    intent: 'balance_read',
    slots: { account: 'savings', account_last4: '0451' },
    subject: fixtureSubject(sD), session_id: sD.id,
  });
  assert.equal(refused.kind, 'refused');
  assert.equal(refused.ruleId, 'POLICY_OWNERSHIP_REFUSED');
  assert.equal(wOwn.phone.inbox.length, 0);
  assert.equal(wOwn.rec.sent.length, 0);

  // Own multi-account last-4 1204 proceeds normally after OTP
  const okOwn = await wOwn.gw.onLlmIntent(sD, {
    intent: 'balance_read',
    slots: { account: 'savings', account_last4: '1204' },
    subject: fixtureSubject(sD), session_id: sD.id,
  });
  assert.equal(okOwn.kind, 'needs_otp');
  const readRes = await wOwn.gw.onKeypad(sD, wOwn.phone.latest(sD.mobile)!);
  assert.equal(readRes.kind, 'answered');

  // Seeded combinatorial invariance across kinship terms x vocative position x script x spelling noise (seed=0x20261205)
  const SEED = 0x20261205;
  let state = SEED >>> 0;
  const rnd = () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const directKins = ['चाचाजी', 'माताजी', 'पिता', 'मामा', 'दादाजी', 'sister', 'spouse', 'daughter'];
  const vocatives = ['bhai', 'bhaiya', 'dost', 'friend', 'bro', 'yaar'];
  const adjectives = ['', 'chhote ', 'bade ', 'elder ', 'younger ', 'old '];
  const devices = ['handset', 'fone', 'मोबाइल', 'device'];
  const targets = ['balance', 'ledger', 'khata', 'card 7711'];

  // 1) All generated third-person kinship permutations + modified possessive companions MUST flag third_party
  let checkedVariants = 0;
  for (const kin of directKins) {
    const prompt = `${kin} ke ${targets[Math.floor(rnd() * targets.length)]} ki jankari chahiye`;
    assert.ok(riskPhrases(prompt).includes('third_party'), `Expected third_party for kin variant: ${prompt}`);
    checkedVariants++;
  }
  for (const voc of vocatives) {
    for (const adj of adjectives) {
      const modPrompt = `Mere ${adj}${voc} apna ${targets[Math.floor(rnd() * targets.length)]} dekhna chahte hain`;
      assert.ok(riskPhrases(modPrompt).includes('third_party'), `Expected third_party for modified possessive: ${modPrompt}`);
      checkedVariants++;

      // 2) Bare vocative at opening/mid/closing position with device-loss noise must NEVER trigger third_party
      const vocPrefix = `${voc}, mera ${devices[Math.floor(rnd() * devices.length)]} kho gaya, last-4 7711 se rok do`;
      const vocMiddle = `Mera ${devices[Math.floor(rnd() * devices.length)]} snatched ${voc}, cannot get o t p, last-4 7711 lock`;
      const vocSuffix = `No signal for code ${voc}, please freeze ending 7711`;
      for (const bare of [vocPrefix, vocMiddle, vocSuffix]) {
        const sigs = riskPhrases(bare);
        assert.ok(!sigs.includes('third_party'), `Bare vocative falsely flagged third_party: ${bare}`);
        checkedVariants++;
      }
    }
  }
  assert.ok(checkedVariants >= 100);

  // 3) Dynamic directory customer-name possessive check (Latin & non-ASCII Unicode customer names)
  const wCust = makeWorld();
  const sA = wCust.gw.startCall(lineOf('A'));
  const custRes = await wCust.gw.onCallerUtterance(sA, "Check Vikram's card status");
  assert.ok(custRes.signals.includes('third_party'));

  const gwUnicode = new Gateway(
    wCust.rec,
    wCust.handoff,
    wCust.otp,
    wCust.audit,
    wCust.now,
    DEFAULT_CONFIG,
    () => [
      ...SYNTHETIC_CUSTOMERS,
      {
        ...SYNTHETIC_CUSTOMERS[0],
        id: 'Z',
        cifId: 'CIF999',
        name: 'रमेश वर्मा',
        mobile: '+919999990000',
        cards: [],
        txns: [],
      },
    ],
  );
  const sZ = gwUnicode.startCall(lineOf('A'));
  const unicodeRes = await gwUnicode.onCallerUtterance(sZ, 'रमेश के खाते की जानकारी चाहिए');
  assert.ok(unicodeRes.signals.includes('third_party'));

  // 4) Harness lineOf resolves case & whitespace variants deterministically without undefined crash
  for (const key of ['a', ' A ', 'b', 'c', 'd', 'unknown', ' UNKNOWN ', 'UnKnOwN']) {
    assert.ok(lineOf(key).startsWith('+91'));
  }
  assert.throws(() => lineOf('nonexistent_caller'), /Unknown caller key/);
});

test('gateway supports apostrophe third-party detection, ALL savings accounts, filtered txns, and scoped card status read', async () => {
  const w = makeWorld();
  const sD = w.gw.startCall(lineOf('D')); // D owns multiple savings accounts (1204, 8831)

  // Apostrophe possessive against another directory customer must flag third_party
  const thirdRes = await w.gw.onCallerUtterance(sD, "Check Asha's savings balance right now");
  assert.ok(thirdRes.signals.includes('third_party'));

  // Counterparty credit query ("from Asha") must NOT falsely trigger third_party
  const sA = w.gw.startCall(lineOf('A'));
  const senderRes = await w.gw.onCallerUtterance(sA, 'Did money arrive from Asha earlier this week?');
  assert.ok(!senderRes.signals.includes('third_party'));

  // Foreign card_status_read refuses before issuing OTP (1196 belongs to B, not A)
  const sCardFor = await w.gw.onLlmIntent(sA, {
    intent: 'card_status_read',
    slots: { card: { kind: 'debit', last4: '1196' } },
    subject: fixtureSubject(sA),
    session_id: sA.id,
  });
  assert.equal(sCardFor.kind, 'refused');
  assert.equal(sCardFor.ruleId, 'POLICY_OWNERSHIP_REFUSED');

  // Own card_status_read demands OTP under read:card_status scope and cannot reuse other read OTP
  const cardOtpReq = await w.gw.onLlmIntent(sA, {
    intent: 'card_status_read',
    slots: { card: { kind: 'debit', last4: '4821' } },
    subject: fixtureSubject(sA),
    session_id: sA.id,
  });
  assert.equal(cardOtpReq.kind, 'needs_otp');
  const cardRes = await w.gw.onKeypad(sA, w.phone.latest(sA.mobile)!);
  assert.equal(cardRes.kind, 'answered');
  assert.match(cardRes.speak, /4821.*ACTIVE.*ECOM ON.*POS ON.*ATM ON/);

  // Explicit ALL savings accounts for multi-account caller D requires separate read:balance OTP
  const sD2 = w.gw.startCall(lineOf('D'));
  const allReq = await w.gw.onLlmIntent(sD2, {
    intent: 'balance_read',
    slots: { account: 'savings', account_last4: 'ALL' },
    subject: fixtureSubject(sD2),
    session_id: sD2.id,
  });
  assert.equal(allReq.kind, 'needs_otp');
  const allRes = await w.gw.onKeypad(sD2, w.phone.latest(sD2.mobile)!);
  assert.equal(allRes.kind, 'answered');
  assert.match(allRes.speak, /1204.*8831/);

  // Filtered txn_read returning empty result reports honestly without inventing entries
  const txnEmptyReq = await w.gw.onLlmIntent(sD2, {
    intent: 'txn_read',
    slots: { account: 'savings', count: 5, dir: 'CR', keyword: 'NonExistentVendorXYZ', min_amount: 999999 },
    subject: fixtureSubject(sD2),
    session_id: sD2.id,
  });
  assert.equal(txnEmptyReq.kind, 'needs_otp');
  const txnEmptyRes = await w.gw.onKeypad(sD2, w.phone.latest(sD2.mobile)!);
  assert.equal(txnEmptyRes.kind, 'answered');
  assert.match(txnEmptyRes.speak, /No matching transactions/);
});

test('normaliser no longer maps English "man" to "mother" and BANK_READ_UNCONFIRMED maps to UNCONFIRMED_BANK', () => {
  const norm = normaliseForRisk('a man standing near the ATM');
  assert.equal(norm.canonical.includes('mother'), false);
  const explanation = explainPolicyDecision({ ruleId: 'BANK_READ_UNCONFIRMED', decision: 'TRANSFER', lang: 'en' });
  assert.equal(explanation.reasonCode, 'UNCONFIRMED_BANK');
});

test('bank FINERACT_UNAVAILABLE read maps to BANK_UNAVAILABLE transfer with unavailable speak', async () => {
  const w = makeWorld();
  const s = w.gw.startCall(lineOf('A'));
  await w.gw.onCallerUtterance(s, 'debit 4821');
  // Replace the recording bank's inner bank with one whose reads always
  // reject as unavailable (simulates a Fineract outage behind the adapter).
  const origInner = w.rec.inner;
  w.rec.inner = {
    card: (req) => origInner.card(req),
    status: (idemKey) => origInner.status(idemKey),
    read: async (req) => ({
      echo: { idemKey: req.idemKey, op: req.op, cardId: null },
      ref: 'BNK-TEST',
      simulated: true,
      status: 'REJECTED',
      code: 'FINERACT_UNAVAILABLE',
    }),
  } as typeof origInner;
  try {
    const staged = await w.gw.onLlmIntent(s, {
      intent: 'balance_read',
      slots: { account: 'savings' },
      subject: fixtureSubject(s),
      session_id: s.id,
    }, 'Please check the balance in savings today');
    assert.equal(staged.kind, 'needs_otp');
    const res = await w.gw.onKeypad(s, w.phone.latest(s.mobile)!);
    const out = res;
    assert.equal(out?.ruleId, 'BANK_UNAVAILABLE');
    assert.equal(out?.decision, 'TRANSFER');
    assert.match(out?.speak ?? '', /temporarily unavailable/i);
    const explanation = explainPolicyDecision({ ruleId: 'BANK_UNAVAILABLE', decision: 'TRANSFER', lang: 'en' });
    assert.equal(explanation.reasonCode, 'UNCONFIRMED_BANK');
  } finally {
    w.rec.inner = origInner;
  }
});

test('permanent block speech guides caller to reversible alternative, names card kind on confirm2, and lists next steps', async () => {
  const w = makeWorld();
  const s = w.gw.startCall(lineOf('A'));
  await w.gw.onCallerUtterance(s, 'debit 4821');
  const ask = await w.gw.onLlmIntent(s, {
    intent: 'card_block_perm',
    slots: { card: { kind: 'debit', last4: '4821' } },
    subject: fixtureSubject(s),
    session_id: s.id,
  });
  assert.equal(ask.kind, 'needs_otp');

  const c1 = await w.gw.onKeypad(s, w.phone.latest(s.mobile)!);
  assert.equal(c1.ruleId, 'PERM_DOUBLE_CONFIRM_STEP1');
  assert.match(c1.speak, /reversible temporary block|switch a channel off/i);

  const c2Turn = await w.gw.onCallerUtterance(s, 'yes');
  const c2 = c2Turn.outcomes[0]!;
  assert.equal(c2.ruleId, 'PERM_DOUBLE_CONFIRM_STEP2');
  assert.match(c2.speak, /debit/i);
  assert.match(c2.speak, /4821/);
  assert.match(c2.speak, /replacement card/i);

  const doneTurn = await w.gw.onCallerUtterance(s, 'yes');
  const done = doneTurn.outcomes[0]!;
  assert.equal(done.kind, 'executed');
  assert.match(done.speak, /AU 0101 app or visit a branch/i);
  assert.match(done.speak, /disputes team/i);
});
