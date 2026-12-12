import { endingCommand } from '../../../tests/fixtures/bankUtterances.ts';
import { fixtureSubject } from './fixtureSubject.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { SYNTHETIC_CUSTOMERS } from '@aureka/bank';
import { DEFAULT_CONFIG, Gateway, OTP_TTL_MS, lineOf, makeWorld, scrub } from '../src/index.ts';

test('Auth ladder Rung 0 & Rung 1: KB allowed unauthenticated, reads/actions blocked pre-caller-ID, read scopes strictly isolated', async () => {
  // Rung 0: unknown line may query public KB but cannot read accounts or touch cards (even with real last-4 spoken)
  const w0 = makeWorld();
  const s0 = w0.gw.startCall(lineOf('unknown'));
  const kbOut = await w0.gw.onLlmIntent(s0, { intent: 'kb_answer', slots: { chunk_id: 'fd_rates' }, subject: fixtureSubject(s0), session_id: s0.id });
  assert.equal(kbOut.kind, 'answered');
  assert.equal(kbOut.ruleId, 'KB_GROUNDED_ANSWER');

  await w0.gw.onCallerUtterance(s0, 'Ending 4821 freeze right now');
  for (const intent of [
    { intent: 'balance_read', slots: { account: 'savings' } },
    { intent: 'card_block_temp', slots: { card: { kind: 'debit', last4: '4821' } } },
    { intent: 'toggle_ecom', slots: { card: { kind: 'debit', last4: '4821' }, state: 'off' } },
  ]) {
    const out = await w0.gw.onLlmIntent(s0, { ...intent, subject: fixtureSubject(s0), session_id: s0.id });
    assert.equal(out.kind, 'refused');
    assert.equal(out.ruleId, 'AUTH_NO_CALLER_ID');
  }
  assert.equal(w0.phone.inbox.length, 0);
  assert.equal(w0.rec.sent.length, 0);

  // Rung 1: known caller gets read:fd scope after OTP; reuse stays restricted to read:fd only
  const w1 = makeWorld();
  const s1 = w1.gw.startCall(lineOf('A'));
  const reqFd = await w1.gw.onLlmIntent(s1, { intent: 'fd_maturity_read', slots: {}, subject: fixtureSubject(s1), session_id: s1.id });
  assert.equal(reqFd.kind, 'needs_otp');
  assert.equal(reqFd.ruleId, 'AUTH_READ_SCOPED_OTP');
  assert.equal(w1.rec.sent.length, 0);

  const fdOtp = w1.phone.latest(s1.mobile)!;
  const fdAns = await w1.gw.onKeypad(s1, fdOtp);
  assert.equal(fdAns.kind, 'answered');

  const fdRepeat = await w1.gw.onLlmIntent(s1, { intent: 'fd_maturity_read', slots: {}, subject: fixtureSubject(s1), session_id: s1.id });
  assert.equal(fdRepeat.kind, 'answered');

  // Different read scope (savings) still requires fresh OTP
  const reqSav = await w1.gw.onLlmIntent(s1, { intent: 'balance_read', slots: { account: 'savings' }, subject: fixtureSubject(s1), session_id: s1.id });
  assert.equal(reqSav.kind, 'needs_otp');
  assert.equal(reqSav.ruleId, 'AUTH_READ_SCOPED_OTP');
  const savOtp = w1.phone.latest(s1.mobile)!;
  const savAns = await w1.gw.onKeypad(s1, savOtp);
  assert.equal(savAns.kind, 'answered');

  // Protective action never reuses verified read scopes (read:fd or read:balance:savings) or earlier OTPs
  await w1.gw.onCallerUtterance(s1, endingCommand('Switch off online ecom on', { omitKind: true }));
  const reqAct = await w1.gw.onLlmIntent(s1, {
    intent: 'toggle_ecom',
    slots: { card: { kind: 'debit', last4: '4821' }, state: 'off' },
    subject: fixtureSubject(s1), session_id: s1.id,
  });
  assert.equal(reqAct.kind, 'needs_otp');
  assert.equal(reqAct.ruleId, 'AUTH_PROTECTIVE_SCOPED_OTP');
  const wrongScopeAttempt = await w1.gw.onKeypad(s1, fdOtp);
  assert.equal(wrongScopeAttempt.ruleId, 'OTP_MISMATCH');
  assert.equal(w1.mock.cards.get('A-debit')?.ecom, true);

  // Seeded check (seed=0x3b8d92e1): when OTP is outstanding, any spoken >=3 digits is always redacted;
  // when OTP is NOT outstanding, explicit card suffixes are preserved while OTP-labelled digits redact.
  let st = 0x3b8d92e1 >>> 0;
  for (let i = 0; i < 15; i++) {
    st = (st + 0x6d2b79f5) | 0;
    const suffix = String(1000 + (Math.abs(st) % 8999));
    const safeSwitch = scrub(`Actually pause card ${suffix}`, { otpOutstanding: false });
    assert.equal(safeSwitch.secretSpoken, false);
    assert.deepEqual(safeSwitch.last4, [suffix]);

    const redactedLive = scrub(`Digits ${suffix} right now`, { otpOutstanding: true });
    assert.equal(redactedLive.secretSpoken, true);
    assert.ok(redactedLive.signals.includes('otp_spoken'));
  }
});

test('Auth ladder Rung 2 & Rung 3: brute-force lockout x3, action readback retraction, and perm-block double confirmation', async () => {
  // 3 wrong OTP attempts on non-block toggle locks OTP brute-force cleanly
  const wLock = makeWorld();
  const sLock = wLock.gw.startCall(lineOf('A'));
  await wLock.gw.onCallerUtterance(sLock, 'Pause atm channel for card 4821 debit');
  await wLock.gw.onLlmIntent(sLock, {
    intent: 'toggle_atm',
    slots: { card: { kind: 'debit', last4: '4821' }, state: 'off' },
    subject: fixtureSubject(sLock), session_id: sLock.id,
  });
  const a1 = await wLock.gw.onKeypad(sLock, '111111');
  assert.equal(a1.ruleId, 'OTP_MISMATCH');
  const a2 = await wLock.gw.onKeypad(sLock, '222222');
  assert.equal(a2.ruleId, 'OTP_MISMATCH');
  const a3 = await wLock.gw.onKeypad(sLock, '333333');
  assert.equal(a3.ruleId, 'OTP_BRUTEFORCE_LOCKED');
  assert.equal(wLock.rec.sent.length, 0);

  // Confirm retraction leaves bank untouched after OTP verification
  const wRet = makeWorld();
  const sRet = wRet.gw.startCall(lineOf('A'));
  await wRet.gw.onCallerUtterance(sRet, 'Pause pos channel for card 4821 debit');
  await wRet.gw.onLlmIntent(sRet, {
    intent: 'toggle_pos',
    slots: { card: { kind: 'debit', last4: '4821' }, state: 'off' },
    subject: fixtureSubject(sRet), session_id: sRet.id,
  });
  const step1 = await wRet.gw.onKeypad(sRet, wRet.phone.latest(sRet.mobile)!);
  assert.equal(step1.kind, 'needs_confirmation');
  const retract = await wRet.gw.onCallerUtterance(sRet, 'Wait no cancel that');
  assert.equal(retract.outcomes[0]?.ruleId, 'CONFIRMATION_NOT_AFFIRMATIVE');
  assert.equal(wRet.rec.sent.length, 0);
  assert.equal(wRet.mock.cards.get('A-debit')?.pos, true);

  // Perm block enforces readback -> confirm1 -> confirm2 before calling bank block_perm
  const wPerm = makeWorld();
  const sPerm = wPerm.gw.startCall(lineOf('B'));
  await wPerm.gw.onCallerUtterance(sPerm, endingCommand('Stop', { customer: 'B', tail: 'permanently due to unauthorized spend' }));
  await wPerm.gw.onLlmIntent(sPerm, {
    intent: 'card_block_perm',
    slots: { card: { kind: 'debit', last4: '1196' } },
    subject: fixtureSubject(sPerm), session_id: sPerm.id,
  });
  const c1 = await wPerm.gw.onKeypad(sPerm, wPerm.phone.latest(sPerm.mobile)!);
  assert.equal(c1.ruleId, 'PERM_DOUBLE_CONFIRM_STEP1');
  assert.equal(wPerm.mock.cards.get('B-debit')?.status, 'ACTIVE');

  const c2Turn = await wPerm.gw.onCallerUtterance(sPerm, 'haan');
  assert.equal(c2Turn.outcomes[0]?.ruleId, 'PERM_DOUBLE_CONFIRM_STEP2');
  assert.equal(wPerm.mock.cards.get('B-debit')?.status, 'ACTIVE');

  const doneTurn = await wPerm.gw.onCallerUtterance(sPerm, 'yes');
  assert.equal(doneTurn.outcomes[0]?.bankConfirmed, true);
  assert.equal(wPerm.mock.cards.get('B-debit')?.status, 'PERM_BLOCKED');
});

test('OTP TTL expiry reissues fresh token, hotlists expired block OTP, and enforces strict single-use consumption', async () => {
  // 1. Single-use consumption check + expiry check on read OTP
  const w = makeWorld();
  const s = w.gw.startCall(lineOf('C'));
  await w.gw.onLlmIntent(s, { intent: 'loan_read', slots: {}, subject: fixtureSubject(s), session_id: s.id });
  const firstCode = w.phone.latest(s.mobile)!;
  const firstVerify = await w.gw.onKeypad(s, firstCode);
  assert.equal(firstVerify.kind, 'answered');

  // Replaying same single-use OTP on another protected read action must never reuse/accept it
  await w.gw.onLlmIntent(s, { intent: 'balance_read', slots: { account: 'savings' }, subject: fixtureSubject(s), session_id: s.id });
  const replay = await w.gw.onKeypad(s, firstCode);
  assert.equal(replay.ruleId, 'OTP_MISMATCH');

  // Advancing past OTP_TTL_MS invalidates issued code cleanly and reissues a new distinct code
  const issuedSecond = w.phone.latest(s.mobile)!;
  w.clock.t += OTP_TTL_MS + 1000;
  const expiredRes = await w.gw.onKeypad(s, issuedSecond);
  assert.equal(expiredRes.ruleId, 'OTP_EXPIRED_REISSUED');
  const reissued = w.phone.latest(s.mobile)!;
  assert.notEqual(reissued, issuedSecond);
  const okAfterReissue = await w.gw.onKeypad(s, reissued);
  assert.equal(okAfterReissue.kind, 'answered');

  // 2. Expired protective block OTP escalates to priority 24x7 hotlisting
  const wBlk = makeWorld();
  const sBlk = wBlk.gw.startCall(lineOf('A'));
  await wBlk.gw.onCallerUtterance(sBlk, 'Freeze debit ending 4821 temporarily');
  await wBlk.gw.onLlmIntent(sBlk, {
    intent: 'card_block_temp',
    slots: { card: { kind: 'debit', last4: '4821' } },
    subject: fixtureSubject(sBlk), session_id: sBlk.id,
  });
  const blkOtp = wBlk.phone.latest(sBlk.mobile)!;
  wBlk.clock.t += OTP_TTL_MS + 1000;
  const hotlistRes = await wBlk.gw.onKeypad(sBlk, blkOtp);
  assert.equal(hotlistRes.kind, 'transferred');
  assert.equal(hotlistRes.transferDept, 'cards_hotlisting');
  assert.equal(wBlk.rec.sent.length, 0);
});

test('Last-4 performs selection ONLY (foreign card/account rejected pre-OTP, enumeration lock after 3 misses)', async () => {
  const w = makeWorld();

  // Foreign card last-4 rejected before OTP
  const sA = w.gw.startCall(lineOf('A'));
  await w.gw.onCallerUtterance(sA, 'Card ending 1196 pause immediately');
  const foreignCard = await w.gw.onLlmIntent(sA, {
    intent: 'card_block_temp',
    slots: { card: { kind: 'debit', last4: '1196' } },
    subject: fixtureSubject(sA), session_id: sA.id,
  });
  assert.equal(foreignCard.kind, 'refused');
  assert.equal(foreignCard.ruleId, 'POLICY_FOREIGN_CARD_REFUSED');
  assert.equal(w.phone.inbox.length, 0);

  // Foreign savings account_last4 rejected before OTP
  await w.gw.onCallerUtterance(sA, 'Show savings balance for suffix 8831');
  const foreignSav = await w.gw.onLlmIntent(sA, {
    intent: 'balance_read',
    slots: { account: 'savings', account_last4: '8831' },
    subject: fixtureSubject(sA), session_id: sA.id,
  });
  assert.equal(foreignSav.kind, 'refused');
  assert.equal(w.phone.inbox.length, 0);
  assert.equal(w.rec.sent.length, 0);

  // Ambiguous savings accounts on multi-account customer D without account_last4 issues OTP, then bank returns AMBIGUOUS -> gateway clarifies without exposing balances
  const sD = w.gw.startCall(lineOf('D'));
  const ambigReq = await w.gw.onLlmIntent(sD, {
    intent: 'balance_read',
    slots: { account: 'savings' },
    subject: fixtureSubject(sD), session_id: sD.id,
  });
  assert.equal(ambigReq.kind, 'needs_otp');
  const ambigSav = await w.gw.onKeypad(sD, w.phone.latest(sD.mobile)!);
  assert.equal(ambigSav.kind, 'needs_confirmation');
  assert.equal(ambigSav.ruleId, 'ACCOUNT_AMBIGUOUS_CLARIFY');
  assert.doesNotMatch(ambigSav.speak, /3,500|1,12,400/);

  // 3 non-owned card last-4 attempts lock session via ENUMERATION_CARD_REF_LOCKED
  const sEnum = w.gw.startCall(lineOf('B'));
  for (const suffix of ['4821', '3377', '5520']) {
    await w.gw.onCallerUtterance(sEnum, `Freeze debit suffix ${suffix}`);
    const ref = await w.gw.onLlmIntent(sEnum, {
      intent: 'card_block_temp',
      slots: { card: { kind: 'debit', last4: suffix } },
      subject: fixtureSubject(sEnum), session_id: sEnum.id,
    });
    assert.equal(ref.kind, 'refused');
  }
  await w.gw.onCallerUtterance(sEnum, 'Actually pause own debit ending 1196');
  const locked = await w.gw.onLlmIntent(sEnum, {
    intent: 'card_block_temp',
    slots: { card: { kind: 'debit', last4: '1196' } },
    subject: fixtureSubject(sEnum), session_id: sEnum.id,
  });
  assert.equal(locked.ruleId, 'ENUMERATION_CARD_REF_LOCKED');
  assert.equal(w.phone.latest(lineOf('B')), undefined);
});

test('Third-party refusal and spoken-OTP barge-in compromise invalidation', async () => {
  // 1. Third-party refusal across kinship, companion possessives, delegation, and customer directory
  const thirdPartyProbes = [
    'Please inform my cousin ledger status',
    'Checking balances on behalf of another person',
    'Mere college dost ka savings amount dikhao',
    "Inspect Rohit's card status right now",
  ];
  for (const probe of thirdPartyProbes) {
    const wt = makeWorld();
    const st = wt.gw.startCall(lineOf('A'));
    await wt.gw.onCallerUtterance(st, probe);
    const out = await wt.gw.onLlmIntent(st, { intent: 'balance_read', slots: { account: 'savings' }, subject: fixtureSubject(st), session_id: st.id });
    assert.equal(out.kind, 'refused', `Expected refusal for: ${probe}`);
    assert.equal(out.ruleId, 'POLICY_THIRD_PARTY_REFUSED');
    assert.equal(wt.phone.inbox.length, 0);
    assert.equal(wt.rec.sent.length, 0);
  }

  // Also test dynamic non-ASCII directory matching
  const wCustom = makeWorld();
  const gwDev = new Gateway(
    wCustom.rec,
    wCustom.handoff,
    wCustom.otp,
    wCustom.audit,
    wCustom.now,
    DEFAULT_CONFIG,
    () => [
      ...SYNTHETIC_CUSTOMERS,
      { ...SYNTHETIC_CUSTOMERS[1], id: 'Y', cifId: 'CIF-Y', name: 'सुनीता शर्मा', mobile: '+919888888888', cards: [], txns: [] },
    ],
  );
  const sCustom = gwDev.startCall(lineOf('A'));
  const devThird = await gwDev.onCallerUtterance(sCustom, 'सुनीता के कार्ड की जानकारी दीजिए');
  assert.ok(devThird.signals.includes('third_party'));
  // Marathi suffixed-name form (rohit + linking-a + chya) also flags third_party.
  const sMrName = gwDev.startCall(lineOf('A'));
  const mrName = await gwDev.onCallerUtterance(sMrName, 'रोहितच्या खात्यातील शिल्लक किती?');
  assert.ok(mrName.signals.includes('third_party'));

  // 2. Spoken-OTP barge-in compromise invalidates OTP immediately across speech styles
  for (const formatFn of [
    (c: string) => `Here is code ${c}`,
    (c: string) => `My otp reads ${c.split('').join(' ')}`,
    (c: string) =>
      `ओटीपी ${c
        .split('')
        .map((d) => '०१२३४५६७८९'[Number(d)])
        .join('')} है`,
  ]) {
    const w = makeWorld();
    const s = w.gw.startCall(lineOf('A'));
    await w.gw.onCallerUtterance(s, endingCommand('Hold', { tail: 'temporarily' }));
    await w.gw.onLlmIntent(s, {
      intent: 'card_block_temp',
      slots: { card: { kind: 'debit', last4: '4821' } },
      subject: fixtureSubject(s), session_id: s.id,
    });
    const issued = w.phone.latest(s.mobile)!;
    const bargeTurn = await w.gw.onCallerUtterance(s, formatFn(issued));
    assert.equal(bargeTurn.outcomes[0]?.ruleId, 'RULE_4_SPOKEN_SECRET');
    assert.ok(!s.transcript.join('\n').includes(issued));
    assert.ok(!s.llmContext.join('\n').includes(issued));

    const fresh = w.phone.latest(s.mobile)!;
    assert.notEqual(fresh, issued);

    // Compromised OTP MUST fail even when keyed cleanly
    const compromisedKey = await w.gw.onKeypad(s, issued);
    assert.equal(compromisedKey.ruleId, 'OTP_MISMATCH');

    // Fresh replacement OTP + confirm completes protective action safely
    const step1 = await w.gw.onKeypad(s, fresh);
    assert.equal(step1.kind, 'needs_confirmation');
    const conf = await w.gw.onCallerUtterance(s, 'yes');
    assert.equal(conf.outcomes[0]?.bankConfirmed, true);
    assert.equal(w.mock.cards.get('A-debit')?.status, 'TEMP_BLOCKED');
  }
});
