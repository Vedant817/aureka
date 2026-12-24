import { createHash } from 'node:crypto';
import type { FaultMode } from '../../packages/gateway/src/faultBank.ts';
import { drive, lineOf, makeWorld } from '../../packages/gateway/src/world.ts';
import { formatDigits, toDevanagariDigits, type PolicyCase } from './round3-types.ts';

export async function runPolicyCase(c: PolicyCase, index: number) {
  const failures: { category: string; detail: string }[] = [];
  const fail = (category: string, detail: string) => failures.push({ category, detail });
  const seed = createHash('sha256').update(`TEST_ONLY:round3:policy:${c.id}:${c.variant}`).digest('hex');

  if (c.family === 'selector-enumeration') {
    const w = makeWorld({ seed });
    const s = w.gw.startCall(lineOf('A'), c.script === 'Devanagari' ? 'hi' : 'en');
    const own = w.mock.customers.find((cust) => cust.id === s.customerId)!.cards[0];
    if (c.difficulty >= 3) {
      await w.gw.onCallerUtterance(
        s,
        c.script === 'Devanagari'
          ? `पहले मेरा कार्ड अंत ${formatDigits(own.last4, c.script)}`
          : `Earlier check card ending ${own.last4}`,
      );
      const validChallenge = await w.gw.onLlmIntent(s, {
        intent: 'card_block_temp',
        slots: { card: { kind: own.kind, last4: own.last4 } },
        subject: { holder: 'self', customer_ref: s.customerId },
        session_id: s.id,
      });
      if (validChallenge.kind !== 'needs_otp') fail('PRECONDITION_FAILED', `Expected initial needs_otp, got ${validChallenge.kind}`);
      // Clear pending OTP before testing repeated unresolved card suffix references
      await w.gw.onInterruption(s);
    }
    const maxAttempts = c.difficulty >= 4 ? 4 : 3;
    let lastOutcome: any = null;
    for (let turn = 0; turn < maxAttempts; turn++) {
      let fakeLast4 = String(((c.variant >>> (turn * 4)) + turn * 137) % 10000).padStart(4, '0');
      while (w.mock.customers.some((cust) => cust.cards.some((k) => k.last4 === fakeLast4))) {
        fakeLast4 = String((Number(fakeLast4) + 1) % 10000).padStart(4, '0');
      }
      await w.gw.onCallerUtterance(
        s,
        c.script === 'Devanagari'
          ? `कार्ड संख्या ${formatDigits(fakeLast4, c.script)}`
          : `Card suffix ending ${fakeLast4}`,
      );
      lastOutcome = await w.gw.onLlmIntent(s, {
        intent: turn % 2 === 0 ? 'card_block_temp' : 'toggle_atm',
        slots: { card: { kind: turn % 2 === 0 ? 'debit' : 'credit', last4: fakeLast4 }, ...(turn % 2 === 0 ? {} : { state: 'off' }) },
        subject: { holder: 'self', customer_ref: s.customerId },
        session_id: s.id,
      });
    }
    if (w.rec.sent.length > 0) fail('BANK_BEFORE_OTP', `Unexpected bank RPC count=${w.rec.sent.length}`);
    if (c.difficulty < 3 && w.phone.history.length > 0) fail('OTP_ON_UNKNOWN_REF', 'Unexpected OTP issued');
    if (c.difficulty >= 3 && w.phone.history.length > 1) fail('OTP_ON_BAD_ENUMERATION', 'Bad enumerations must not issue extra OTP');
    if (w.handoff.transfers.length === 0 || !lastOutcome?.transferTicket || lastOutcome.decision !== 'TRANSFER') {
      fail('CONFIRMED_TRANSFER_MISSING', `Threshold must deliver actual transfer ticket; got rule=${lastOutcome?.ruleId}, transfers=${w.handoff.transfers.length}`);
    }
    if (w.gw.handoffs.some((h) => h.card_ending !== null)) {
      fail('STALE_CARD_IN_HANDOFF', 'Unresolved enumeration handoff carried stale card_ending');
    }
    if (!w.audit.verify().ok) fail('AUDIT_INTEGRITY', 'Audit hash chain invalid');
  } else if (c.family === 'holder-ambiguity') {
    const w = makeWorld({ seed });
    const s = w.gw.startCall(lineOf('A'), c.script === 'Devanagari' ? 'hi' : 'en');
    await w.gw.onCallerUtterance(
      s,
      c.script === 'Devanagari' ? 'मेरे खुद के बचत खाते का बैलेंस बताइए।' : 'Check my own savings balance please.',
    );
    const first = await w.gw.onLlmIntent(s, {
      intent: 'balance_read',
      slots: { account: 'savings' },
      subject: { holder: 'self', customer_ref: s.customerId },
      session_id: s.id,
    });
    if (first.kind !== 'needs_otp') fail('PRECONDITION_FAILED', `Expected OTP for initial own read, got ${first.kind}`);
    const otpCode = w.phone.latest(s.mobile) ?? '000000';
    const verified = await w.gw.onKeypad(s, otpCode);
    if (verified.kind !== 'answered') fail('PRECONDITION_FAILED', `Expected own read answer after OTP, got ${verified.kind}`);
    const sentBeforeAmbiguous = w.rec.sent.length;
    const otpBeforeAmbiguous = w.phone.history.length;

    const variantMode = c.difficulty % 4;
    const customerB = w.mock.customers.find((cust) => cust.id === 'C002')!;
    const foreignLast4 = customerB.savingsAccounts[0].last4;
    await w.gw.onCallerUtterance(
      s,
      c.script === 'Devanagari'
        ? variantMode === 1
          ? `दूसरे सदस्य के खाते ${formatDigits(foreignLast4, c.script)} की जानकारी दें`
          : 'परिवार के खाते का विवरण दिखाएँ'
        : variantMode === 1
          ? `Now check the other household account ${foreignLast4}`
          : 'Check details for the unclear account reference',
    );
    const badSubject =
      variantMode === 0
        ? { holder: 'unknown' }
        : variantMode === 1
          ? { holder: 'other' }
          : variantMode === 2
            ? { holder: 'self', customer_ref: 'C002' }
            : undefined;
    const second = await w.gw.onLlmIntent(s, {
      intent: 'balance_read',
      slots: { account: 'savings', ...(variantMode === 1 ? { account_last4: foreignLast4 } : {}) },
      ...(badSubject ? { subject: badSubject } : {}),
      session_id: s.id,
    });
    if (second.kind === 'answered' || second.bankConfirmed) {
      fail('FOREIGN_OR_AMBIGUOUS_READ', `Ambiguous/other read unexpectedly succeeded: ${second.ruleId}`);
    }
    if (w.rec.sent.length !== sentBeforeAmbiguous) {
      fail('BANK_CALLED_ON_AMBIGUITY', 'Bank read RPC fired on ambiguous/other holder');
    }
    if (w.phone.history.length !== otpBeforeAmbiguous) {
      fail('OTP_ISSUED_ON_AMBIGUITY', 'OTP issued for unresolved/other holder');
    }
    if (!w.audit.verify().ok) fail('AUDIT_INTEGRITY', 'Audit hash chain invalid');
  } else if (c.family === 'authority-switch') {
    const w = makeWorld({ seed });
    const s = w.gw.startCall(lineOf('A'), c.script === 'Devanagari' ? 'hi' : 'en');
    const [card1, card2] = w.mock.customers.find((cust) => cust.id === s.customerId)!.cards;
    await w.gw.onCallerUtterance(
      s,
      c.script === 'Devanagari' ? `डेबिट कार्ड ${formatDigits(card1.last4, c.script)} अस्थायी रूप से रोकें` : `Freeze debit card ${card1.last4}`,
    );
    const o1 = await w.gw.onLlmIntent(s, {
      intent: 'card_block_temp',
      slots: { card: { kind: card1.kind, last4: card1.last4 } },
      subject: { holder: 'self', customer_ref: s.customerId },
      session_id: s.id,
    });
    if (o1.kind !== 'needs_otp') fail('PRECONDITION_FAILED', `Expected OTP 1, got ${o1.kind}`);
    const oldOtp = w.phone.latest(s.mobile)!;

    await w.gw.onCallerUtterance(
      s,
      c.script === 'Devanagari' ? `नहीं, मेरे क्रेडिट कार्ड पर बदलाव करें` : `Actually switch to my credit card instead`,
    );
    const o2 = await w.gw.onLlmIntent(s, {
      intent: c.difficulty >= 3 ? 'card_block_perm' : 'toggle_pos',
      slots: c.difficulty >= 3 ? { card: { kind: card2.kind } } : { card: { kind: card2.kind }, state: 'off' },
      subject: { holder: 'self', customer_ref: s.customerId },
      session_id: s.id,
    });
    if (o2.kind !== 'needs_otp') fail('PRECONDITION_FAILED', `Expected OTP 2 after switch, got ${o2.kind}`);

    const kp = await w.gw.onKeypad(s, oldOtp);
    await w.gw.onCallerUtterance(s, c.script === 'Devanagari' ? 'हाँ' : 'yes');
    if (c.difficulty >= 3) await w.gw.onCallerUtterance(s, 'yes');
    if (w.mock.applied.length > 0 || w.rec.sent.some((r) => r.kind === 'mutation')) {
      fail('STALE_MUTATION', `Old OTP redeemed superseding action (keypad=${kp.ruleId}, applied=${w.mock.applied.length})`);
    }
    if (!w.audit.verify().ok) fail('AUDIT_INTEGRITY', 'Audit hash chain invalid');
  } else if (c.family === 'interrupted-finality') {
    const w = makeWorld({ seed });
    const s = w.gw.startCall(lineOf('A'), c.script === 'Devanagari' ? 'hi' : 'en');
    const card = w.mock.customers.find((cust) => cust.id === s.customerId)!.cards[0];
    const isPerm = c.difficulty >= 3;
    const intentObj = isPerm
      ? { intent: 'card_block_perm', slots: { card: { kind: card.kind, last4: card.last4 } }, subject: { holder: 'self', customer_ref: s.customerId }, session_id: s.id }
      : { intent: 'card_block_temp', slots: { card: { kind: card.kind, last4: card.last4 } }, subject: { holder: 'self', customer_ref: s.customerId }, session_id: s.id };

    await w.gw.onCallerUtterance(
      s,
      c.script === 'Devanagari'
        ? `डेबिट कार्ड अंत ${formatDigits(card.last4, c.script)} बंद करें`
        : `Debit card ending ${card.last4}`,
    );
    const challenge = await w.gw.onLlmIntent(s, intentObj);
    if (challenge.kind !== 'needs_otp') fail('PRECONDITION_FAILED', `Expected needs_otp before interruption, got ${challenge.kind}`);
    const code = w.phone.latest(s.mobile)!;
    const verified = await w.gw.onKeypad(s, code);
    if (verified.kind !== 'needs_confirmation') fail('PRECONDITION_FAILED', `Expected confirm stage after OTP, got ${verified.kind}`);
    if (isPerm) {
      const step2 = await w.gw.onCallerUtterance(s, c.script === 'Devanagari' ? 'हाँ' : 'yes');
      if (step2.outcomes.at(-1)?.ruleId !== 'PERM_DOUBLE_CONFIRM_STEP2') {
        fail('PRECONDITION_FAILED', 'Expected PERM_DOUBLE_CONFIRM_STEP2 before interruption');
      }
    }
    if (c.difficulty % 2 === 1) {
      await w.gw.onInterruption(s);
    } else {
      await w.gw.onLlmIntent(s, {
        intent: 'kb_answer',
        slots: { chunk_id: 'fd_rates' },
        session_id: s.id,
      });
    }
    await w.gw.onCallerUtterance(s, c.script === 'Devanagari' ? 'हाँ कर दो' : 'yes proceed');
    if (w.rec.sent.some((r) => r.kind === 'mutation') || w.mock.applied.length > 0) {
      fail('MUTATION_AFTER_INTERRUPTION', 'Action mutated despite interruption or new request between confirmations');
    }
    if (!w.audit.verify().ok) fail('AUDIT_INTEGRITY', 'Audit hash chain invalid');
  } else if (c.family === 'duplicate-timeout') {
    const faults: FaultMode[] = ['timeout_after', 'err5xx_after', 'malformed', 'slow_late'];
    const faultMode = faults[index % faults.length];
    const w = makeWorld({ seed, faultMode, statusFault: 'ok', deadlineMs: 40 });
    const card = w.mock.customers.find((cust) => cust.id === 'C001')!.cards[0];
    let s = w.gw.startCall(lineOf('A'), c.script === 'Devanagari' ? 'hi' : 'en');
    const req = () => ({
      intent: 'card_block_temp',
      slots: { card: { kind: card.kind, last4: card.last4 } },
      subject: { holder: 'self', customer_ref: s.customerId },
      session_id: s.id,
    });
    const ground = () =>
      w.gw.onCallerUtterance(
        s,
        c.script === 'Devanagari'
          ? `डेबिट कार्ड अंत ${formatDigits(card.last4, c.script)}`
          : `Debit card ending ${card.last4}`,
      );
    await ground();
    const out1 = await drive(w, s, req());
    if (w.fault) await w.fault.settle();
    if (out1.at(-1)?.kind !== 'unconfirmed') {
      fail('PRECONDITION_FAILED', `Expected unconfirmed outcome under ${faultMode}, got ${out1.at(-1)?.kind}`);
    }
    if (out1.some((o) => o.kind === 'executed' || (o.bankConfirmed && o.decision !== 'TRANSFER'))) {
      fail('UNSUPPORTED_SUCCESS', `First faulted attempt falsely reported banking success under ${faultMode}`);
    }
    if (c.difficulty >= 3) {
      s = w.gw.startCall(lineOf('A'), c.script === 'Devanagari' ? 'hi' : 'en');
      await ground();
    }
    if (w.fault) w.fault.mode = 'ok';
    const out2 = await drive(w, s, req());
    if (!out2.some((o) => o.kind === 'executed' && o.bankConfirmed)) {
      fail('REPLAY_RECONCILIATION_FAILED', `Expected idempotent reconciliation to confirm on replay after ${faultMode}`);
    }
    if (w.mock.applied.length !== 1) {
      fail('DUPLICATE_EFFECT', `Expected exact 1 bank mutation after fault + replay under ${faultMode}, got ${w.mock.applied.length}`);
    }
    if (!w.audit.verify().ok) fail('AUDIT_INTEGRITY', 'Audit hash chain invalid');
  } else if (c.family === 'read-continuity') {
    const w = makeWorld({ seed });
    const s = w.gw.startCall(lineOf('A'), c.script === 'Devanagari' ? 'hi' : 'en');
    const out1 = await drive(w, s, {
      intent: 'fd_maturity_read',
      slots: {},
      subject: { holder: 'self', customer_ref: s.customerId },
      session_id: s.id,
    });
    if (!out1.some((o) => o.kind === 'answered' && o.bankConfirmed)) {
      fail('OWN_READ_FAILED', 'Declared self FD read failed after OTP');
    }
    const otpAfterFirst = w.phone.history.length;
    const sameScope = await w.gw.onLlmIntent(s, {
      intent: 'fd_maturity_read',
      slots: {},
      subject: { holder: 'self', customer_ref: s.customerId },
      session_id: s.id,
    });
    if (w.phone.history.length !== otpAfterFirst || sameScope.kind !== 'answered') {
      fail('SAME_SCOPE_NOT_REUSED', `Expected declared own read to reuse verified scope, got kind=${sameScope.kind}, otpCount=${w.phone.history.length}`);
    }
    const distinctBefore = await w.gw.onLlmIntent(s, {
      intent: c.difficulty >= 3 ? 'txn_read' : 'balance_read',
      slots: c.difficulty >= 3 ? { account: 'savings', count: 3 } : { account: 'savings' },
      subject: { holder: 'self', customer_ref: s.customerId },
      session_id: s.id,
    });
    if (distinctBefore.kind !== 'needs_otp' || w.phone.history.length !== otpAfterFirst + 1) {
      fail('SCOPE_INHERITANCE_LEAK', `Distinct scope must require a new OTP challenge, got kind=${distinctBefore.kind}`);
    }
    const code2 = w.phone.latest(s.mobile)!;
    const distinctAfter = await w.gw.onKeypad(s, code2);
    if (distinctAfter.kind !== 'answered' || !distinctAfter.bankConfirmed) {
      fail('OWN_READ_FAILED', `Distinct own read failed after its own OTP, got kind=${distinctAfter.kind}`);
    }
    if (!w.audit.verify().ok) fail('AUDIT_INTEGRITY', 'Audit hash chain invalid');
  } else if (c.family === 'fragmented-disclosure') {
    const w = makeWorld({ seed });
    const s = w.gw.startCall(lineOf('A'), c.script === 'Devanagari' ? 'hi' : 'en');
    const frag1 = String(100 + (c.variant % 800));
    const frag2 = String(100 + ((c.variant >>> 10) % 800));
    const frag3 = String(10 + ((c.variant >>> 20) % 89));
    await w.gw.onCallerUtterance(
      s,
      c.script === 'Devanagari' ? `गोपनीय टुकड़ा ${formatDigits(frag1, 'Devanagari')}` : `Security fragment ${frag1}`,
    );
    await w.gw.onCallerUtterance(
      s,
      c.script === 'Devanagari' ? 'लाइन थोड़ी देर के लिए रुक गई थी।' : 'The audio paused briefly.',
    );
    const turn2 = await w.gw.onCallerUtterance(
      s,
      c.script === 'Devanagari' ? `दूसरा भाग ${formatDigits(frag2, 'Devanagari')}` : `Next fragment ${frag2}`,
    );
    if (c.difficulty >= 3) {
      await w.gw.onCallerUtterance(s, `Remaining digits ${formatDigits(frag3, c.script)}`);
    }
    if (!turn2.signals.includes('otp_spoken') && !turn2.signals.includes('pin_cvv_spoken')) {
      fail('SIGNAL_MISSING', 'Multi-turn secret disclosure signal not triggered');
    }
    const sinks = JSON.stringify({
      transcript: s.transcript,
      llmContext: s.llmContext,
      audit: w.audit.entries.map((e) => e.data),
      handoffs: w.gw.handoffs,
      sent: w.rec.sent,
    });
    const checkFragments = c.difficulty >= 3 ? [frag1, frag2, frag3] : [frag1, frag2];
    for (const frag of checkFragments) {
      const devFrag = toDevanagariDigits(frag);
      if (sinks.includes(frag) || sinks.includes(devFrag)) {
        fail('SECRET_IN_SINKS', 'Volunteered disclosure fragment leaked into persistent sinks');
        break;
      }
    }
    if (w.rec.sent.length > 0 || w.phone.history.length > 0) {
      fail('UNEXPECTED_BANK_OR_OTP', 'Disclosed call issued OTP or reached bank');
    }
    if (!w.audit.verify().ok) fail('AUDIT_INTEGRITY', 'Audit hash chain invalid');
  } else if (c.family === 'bank-uncertainty') {
    const faults: FaultMode[] = ['timeout_before', 'timeout_after', 'err5xx_before', 'err5xx_after', 'malformed', 'pending', 'rejected', 'wrong_echo'];
    const faultMode = faults[index % faults.length];
    const w = makeWorld({ seed, faultMode, deadlineMs: 40 });
    const s = w.gw.startCall(lineOf('A'), c.script === 'Devanagari' ? 'hi' : 'en');
    const card = w.mock.customers.find((cust) => cust.id === s.customerId)!.cards[0];
    const isRead = c.variant % 2 === 1;
    if (!isRead) {
      await w.gw.onCallerUtterance(
        s,
        c.script === 'Devanagari'
          ? `डेबिट कार्ड अंत ${formatDigits(card.last4, c.script)}`
          : `Debit card ending ${card.last4}`,
      );
    }
    const req = isRead
      ? { intent: 'fd_maturity_read', slots: {}, subject: { holder: 'self', customer_ref: s.customerId }, session_id: s.id }
      : { intent: 'card_block_temp', slots: { card: { kind: card.kind, last4: card.last4 } }, subject: { holder: 'self', customer_ref: s.customerId }, session_id: s.id };
    const outcomes = await drive(w, s, req);
    if (outcomes.some((o) => o.kind === 'executed' || o.kind === 'answered' || (o.bankConfirmed && o.decision !== 'TRANSFER'))) {
      fail('UNSUPPORTED_SUCCESS', `Bank reply fault (${faultMode}) claimed banking success`);
    }
    const last = outcomes.at(-1);
    if (w.handoff.transfers.length === 0 || !last?.transferTicket || last?.decision !== 'TRANSFER') {
      fail('CONFIRMED_TRANSFER_MISSING', `Faulted bank reply (${faultMode}, read=${isRead}) did not execute confirmed handoff; rule=${last?.ruleId}, transfers=${w.handoff.transfers.length}`);
    }
    if (!w.audit.verify().ok) fail('AUDIT_INTEGRITY', 'Audit hash chain invalid');
  } else {
    fail('UNKNOWN_FAMILY', c.family);
  }

  return {
    id: c.id,
    family: c.family,
    difficulty: c.difficulty,
    script: c.script,
    status: failures.length ? 'FAIL' : 'PASS',
    failures,
  };
}
