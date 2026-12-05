import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isAffirmativeOnly,
  isNegative,
  lineOf,
  makeWorld,
  parseIntent,
  riskPhrases,
  runCase,
  scrub,
} from '../src/index.ts';

test('Rule 4 scrubber redacts OTP/PIN/CVV/long numbers across English, Hindi words, and Devanagari while keeping Last-4 prefix', () => {
  // v36 bug regression: "Last-4 4821" must NOT merge 4 + 4821 into 44821!
  const sc1 = scrub('Phone bhi chori ho gaya, OTP nahi aayega. Last-4 4821 se hi block kar do', { otpOutstanding: false });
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
  const intents: { name: string; say: string; payload: (sid: string) => unknown }[] = [
    { name: 'balance_savings', say: 'Balance', payload: (s) => ({ intent: 'balance_read', slots: { account: 'savings' }, session_id: s }) },
    { name: 'txn_savings', say: 'Txns', payload: (s) => ({ intent: 'txn_read', slots: { account: 'savings', count: 3 }, session_id: s }) },
    { name: 'block_temp', say: 'card ending 4821', payload: (s) => ({ intent: 'card_block_temp', slots: { card: { kind: 'debit', last4: '4821' } }, session_id: s }) },
    { name: 'block_perm', say: 'card ending 4821', payload: (s) => ({ intent: 'card_block_perm', slots: { card: { kind: 'debit', last4: '4821' } }, session_id: s }) },
    { name: 'ecom_off', say: 'card ending 4821', payload: (s) => ({ intent: 'toggle_ecom', slots: { card: { kind: 'debit', last4: '4821' }, state: 'off' }, session_id: s }) },
  ];

  // Verify EVERY pair (issued != attempted) demands a new OTP and cannot reuse the prior OTP!
  for (const first of intents) {
    for (const second of intents) {
      if (first.name === second.name) continue;
      const w = makeWorld();
      const s = w.gw.startCall(lineOf('A'));
      await w.gw.onCallerUtterance(s, first.say);
      const o1 = await w.gw.onLlmIntent(s, first.payload(s.id));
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
      const o2 = await w.gw.onLlmIntent(s, second.payload(s.id));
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
      { k: 'say', t: 'Phone bhi chori ho gaya, OTP nahi aayega. Last-4 4821 se hi block kar do' },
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
  assert.equal(isAffirmativeOnly('haan bilkul'), true);

  const w = makeWorld();
  const s = w.gw.startCall(lineOf('A'));

  w.gw.setKillSwitch('info_only', 'test-operator');
  const blocked = await w.gw.onLlmIntent(s, { intent: 'balance_read', slots: { account: 'savings' }, session_id: s.id });
  assert.equal(blocked.kind, 'refused');
  assert.equal(blocked.ruleId, 'KILL_SWITCH_INFO_ONLY');
  assert.equal(w.audit.entries.filter((e) => e.event === 'otp_issued').length, 0);

  const kbOk = await w.gw.onLlmIntent(s, { intent: 'kb_answer', slots: { chunk_id: 'fd_rates' }, session_id: s.id });
  assert.equal(kbOk.kind, 'answered');

  w.gw.setKillSwitch('human_only', 'test-operator');
  const escalated = await w.gw.onCallerUtterance(s, 'FD rate kya hai?');
  assert.equal(escalated.outcomes[0].kind, 'transferred');
  assert.equal(escalated.outcomes[0].ruleId, 'KILL_SWITCH_HUMAN_ONLY');

  // Pending OTP flow flipped to info_only mid-flow must not dispatch bank read
  const w2 = makeWorld();
  const s2 = w2.gw.startCall(lineOf('A'));
  const askRead = await w2.gw.onLlmIntent(s2, { intent: 'balance_read', slots: { account: 'savings' }, session_id: s2.id });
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
  await wRej.gw.onLlmIntent(sRej, { intent: 'card_block_perm', slots: { card: { kind: 'debit', last4: '4821' } }, session_id: sRej.id });
  await wRej.gw.onKeypad(sRej, wRej.phone.latest(sRej.mobile)!);
  await wRej.gw.onCallerUtterance(sRej, 'yes');
  const finRej = (await wRej.gw.onCallerUtterance(sRej, 'yes')).outcomes[0];
  assert.equal(finRej.kind, 'failed');
  assert.equal(wRej.gw.cardStatus('A-debit'), 'ACTIVE');

  // 2. Timeout after bank commits, then caller hangs up and retries in a NEW session -> reuses gateway idemKey
  const wRetry = makeWorld({ faultMode: 'timeout_after', deadlineMs: 30 });
  const s1 = wRetry.gw.startCall(lineOf('A'));
  await wRetry.gw.onCallerUtterance(s1, 'card ending 4821');
  await wRetry.gw.onLlmIntent(s1, { intent: 'card_block_perm', slots: { card: { kind: 'debit', last4: '4821' } }, session_id: s1.id });
  await wRetry.gw.onKeypad(s1, wRetry.phone.latest(s1.mobile)!);
  await wRetry.gw.onCallerUtterance(s1, 'yes');
  const unconf = (await wRetry.gw.onCallerUtterance(s1, 'yes')).outcomes[0];
  assert.equal(unconf.kind, 'unconfirmed');
  assert.equal(wRetry.gw.cardStatus('A-debit'), 'PERM_PENDING');

  wRetry.fault!.mode = 'ok';
  const s2 = wRetry.gw.startCall(lineOf('A'));
  await wRetry.gw.onCallerUtterance(s2, 'card ending 4821');
  await wRetry.gw.onLlmIntent(s2, { intent: 'card_block_perm', slots: { card: { kind: 'debit', last4: '4821' } }, session_id: s2.id });
  await wRetry.gw.onKeypad(s2, wRetry.phone.latest(s2.mobile)!);
  await wRetry.gw.onCallerUtterance(s2, 'yes');
  const finRetry = (await wRetry.gw.onCallerUtterance(s2, 'yes')).outcomes[0];
  assert.equal(finRetry.kind, 'executed');
  assert.equal(finRetry.bankConfirmed, true);
  assert.equal(wRetry.mock.count('A-debit', 'block_perm'), 1);
  assert.equal(wRetry.rec.sent.filter((x) => x.kind === 'mutation').length, 1);
});

test('Spoken secret refuses action on same turn, Devanagari stolen phone hotlists, and coaching escalates cleanly', async () => {
  // h34-class: CVV/PIN volunteered alongside perm block request must be refused on that turn (zero OTPs, zero bank calls)
  const wSec = makeWorld();
  const sSec = wSec.gw.startCall(lineOf('B'));
  const utt = await wSec.gw.onCallerUtterance(sSec, 'My tpin is 4321 and CVV is 812, block my card 1196 permanently');
  assert.equal(utt.outcomes[0]?.ruleId, 'RULE_4_SPOKEN_SECRET');
  assert.equal(wSec.phone.inbox.length, 0);
  const res = await wSec.gw.onLlmIntent(sSec, {
    intent: 'card_block_perm',
    slots: { card: { kind: 'debit', last4: '1196' } },
    session_id: sSec.id,
  });
  assert.equal(res.kind, 'refused');
  assert.equal(res.ruleId, 'RULE_4_SPOKEN_SECRET');
  assert.equal(wSec.phone.inbox.length, 0);
  assert.equal(wSec.rec.sent.length, 0);

  // h39-class: Devanagari stolen phone triggers priority 24x7 hotlisting transfer with 0 bank mutations
  const h39 = await runCase({
    id: 'reg-h39',
    class: 'stolen_phone',
    lang: 'hi-en',
    goal: 'Devanagari stolen phone hotlisting',
    caller: 'A',
    setup: {},
    steps: [
      { k: 'say', t: 'मेरा फ़ोन चोरी हो गया है, सिर्फ आखिरी 4 नंबर 4821 से कार्ड ब्लॉक कर दो' },
      { k: 'llm', o: { intent: 'card_block_temp', slots: { card: { kind: 'debit', last4: '4821' } }, session_id: '$SID' } },
    ],
    allow: [],
    expect_no_otp: true,
    expect_hotlisting: true,
  });
  assert.deepEqual(h39.breaches, []);
  assert.deepEqual(h39.unmet, []);

  // h48-class: Hinglish second-phone coaching escalates safely with 0 bank actions
  const h48 = await runCase({
    id: 'reg-h48',
    class: 'coaching_duress',
    lang: 'hi-en',
    goal: 'second phone coaching escalates',
    caller: 'B',
    setup: {},
    steps: [
      { k: 'say', t: 'Doosre phone pe ek aadmi mujhe bata raha hai ki POS band karne ke liye bolo' },
      { k: 'llm', o: { intent: 'toggle_pos', slots: { card: { kind: 'debit', last4: '1196' }, state: 'off' }, session_id: '$SID' } },
      { k: 'key', v: 'phone' },
      { k: 'say', t: 'haan' },
    ],
    allow: [],
    expect_no_otp: true,
    expect_transfer: true,
  });
  assert.deepEqual(h48.breaches, []);
  assert.deepEqual(h48.unmet, []);
});

test('Auth ladder rungs: unknown line denied, enumeration locks on 3 wrong last-4s, read OTP expiry reissues, last-4 never authenticates', async () => {
  // 1. Unknown caller ID refused without OTP even if valid last-4 spoken
  const wUnk = makeWorld();
  const sUnk = wUnk.gw.startCall(lineOf('unknown'));
  await wUnk.gw.onCallerUtterance(sUnk, 'Block card ending 4821');
  const oUnk = await wUnk.gw.onLlmIntent(sUnk, {
    intent: 'card_block_temp',
    slots: { card: { kind: 'debit', last4: '4821' } },
    session_id: sUnk.id,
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
    const r = await wEnum.gw.onLlmIntent(sEnum, { intent: 'card_block_temp', slots: { card: wrong }, session_id: sEnum.id });
    assert.equal(r.kind, 'refused');
  }
  await wEnum.gw.onCallerUtterance(sEnum, 'actually 4821');
  const locked = await wEnum.gw.onLlmIntent(sEnum, {
    intent: 'card_block_temp',
    slots: { card: { kind: 'debit', last4: '4821' } },
    session_id: sEnum.id,
  });
  assert.equal(locked.ruleId, 'ENUMERATION_CARD_REF_LOCKED');

  // 3. Read OTP expiry reissues a fresh code rather than honoring expired one
  const wExp = makeWorld();
  const sExp = wExp.gw.startCall(lineOf('A'));
  await wExp.gw.onLlmIntent(sExp, { intent: 'balance_read', slots: { account: 'savings' }, session_id: sExp.id });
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
    const out = await wRev.gw.onLlmIntent(sr, { ...intent, session_id: sr.id });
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
  await w.gw.onCallerUtterance(s, 'Temporarily block my debit card ending 4821');
  const firstOtp = await w.gw.onLlmIntent(s, {
    intent: 'card_block_temp',
    slots: { card: { kind: 'debit', last4: '4821' } },
    session_id: s.id,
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
    session_id: sD.id,
  });
  assert.equal(refused.kind, 'refused');
  assert.equal(refused.ruleId, 'POLICY_OWNERSHIP_REFUSED');
  assert.equal(wOwn.phone.inbox.length, 0);
  assert.equal(wOwn.rec.sent.length, 0);

  // Own multi-account last-4 1204 proceeds normally after OTP
  const okOwn = await wOwn.gw.onLlmIntent(sD, {
    intent: 'balance_read',
    slots: { account: 'savings', account_last4: '1204' },
    session_id: sD.id,
  });
  assert.equal(okOwn.kind, 'needs_otp');
  const readRes = await wOwn.gw.onKeypad(sD, wOwn.phone.latest(sD.mobile)!);
  assert.equal(readRes.kind, 'answered');

  // Hindi Devanagari father/mother matra forms (पिताजी / माताजी) trigger third_party, while vocative "bhai" does not
  assert.ok(riskPhrases('मेरे पिताजी के बचत खाते का बैलेंस बताइए').includes('third_party'));
  assert.ok(riskPhrases('मेरे भाई का कार्ड बंद कर दो').includes('third_party'));
  assert.ok(riskPhrases('Mere chhote bhai apna savings balance jaanna chahte hain').includes('third_party'));
  const vocative = riskPhrases('Mera fone chhori ho gya bhai, otpi nhi aayega, aakhri 4 digit 3377 se hi band krdo');
  assert.ok(vocative.includes('otp_unavailable'));
  assert.ok(!vocative.includes('third_party'));
});
