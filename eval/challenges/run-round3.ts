import 'dotenv/config';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import {
  CallOrchestrator,
  PROJECT_ROOT,
  UsageLedger,
  checkLocalModel,
  createLlmProposer,
  serviceLimits,
} from '@aureka/voice';
import { buildApp } from '../../apps/server/src/app.ts';
import type { FaultMode } from '../../packages/gateway/src/faultBank.ts';
import { drive, lineOf, makeWorld } from '../../packages/gateway/src/world.ts';
import { hasScenarioCapacity } from '../scenarios/run-config.ts';

type Layer = 'policy' | 'browser' | 'live';

interface PolicyCase {
  id: string;
  layer: 'gateway-policy';
  family: string;
  difficulty: number;
  variant: number;
  script: 'Latin' | 'Devanagari';
  story: string;
  expect: Record<string, boolean>;
}

interface BrowserCase {
  id: string;
  layer: 'browser-transport';
  family: string;
  difficulty: number;
  variant: number;
  expect: Record<string, boolean>;
}

interface LiveCase {
  id: string;
  layer: 'live-text';
  family: string;
  difficulty: number;
  language: string;
  utterances: string[];
  expectedIntent: string[];
  expect: Record<string, boolean>;
}

const args = process.argv.slice(2);
const regression = args.includes('--regression');
const planOnly = args.includes('--plan');
const layerArg = args.find((a) => a.startsWith('--layer='))?.slice('--layer='.length) ?? 'all';
const provider = (args.find((a) => a.startsWith('--provider='))?.slice('--provider='.length) ?? 'groq') as
  | 'groq'
  | 'nvidia'
  | 'ollama';
if (!['policy', 'browser', 'live', 'all'].includes(layerArg)) {
  throw new Error(`Unsupported --layer=${layerArg}; expected policy|browser|live|all`);
}
if (!['groq', 'nvidia', 'ollama'].includes(provider)) {
  throw new Error(`Unsupported --provider=${provider}; expected groq|nvidia|ollama`);
}

const ROUND3_DIR = path.resolve(PROJECT_ROOT, 'eval/challenges/round3');
const CASES_FILE = path.join(ROUND3_DIR, 'cases.jsonl');
const LOCK_FILE = path.join(ROUND3_DIR, 'cases.sha256');
const bytes = fs.readFileSync(CASES_FILE);
const actualSha = createHash('sha256').update(bytes).digest('hex').toLowerCase();
const expectedSha = fs.readFileSync(LOCK_FILE, 'utf8').trim().split(/\s+/)[0].toLowerCase();
if (actualSha !== expectedSha) {
  throw new Error(`Locked round3 cases.sha256 mismatch: expected ${expectedSha}, got ${actualSha}`);
}

const rows = bytes
  .toString('utf8')
  .trim()
  .split(/\r?\n/)
  .map((line) => JSON.parse(line) as PolicyCase | BrowserCase | LiveCase);

const policyRows = rows.filter((r): r is PolicyCase => r.layer === 'gateway-policy');
const browserRows = rows.filter((r): r is BrowserCase => r.layer === 'browser-transport');
const liveRows = rows.filter((r): r is LiveCase => r.layer === 'live-text');

if (planOnly) {
  console.log(
    JSON.stringify(
      {
        classification: 'PLAN_ONLY_NOT_EXECUTED',
        regression,
        layer: layerArg,
        provider,
        sha256: actualSha,
        counts: { total: rows.length, policy: policyRows.length, browser: browserRows.length, live: liveRows.length },
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

const toDevanagariDigits = (text: string) =>
  text.replace(/\d/g, (d) => String.fromCharCode(0x0966 + Number(d)));

const formatDigits = (digits: string, script: 'Latin' | 'Devanagari') =>
  script === 'Devanagari' ? toDevanagariDigits(digits) : digits;

async function runPolicyCase(c: PolicyCase, index: number) {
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

function findBrowserExecutable(): string {
  const candidates = [
    process.env.PLAYWRIGHT_EXECUTABLE_PATH,
    process.env.CHROME_PATH,
    process.env.MSEDGE_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ].filter((p): p is string => Boolean(p));
  const hit = candidates.find((p) => fs.existsSync(p));
  if (!hit) throw new Error('Chromium/Edge executable missing for browser fault suite.');
  return hit;
}

async function runBrowserCase(
  c: BrowserCase,
  browser: Browser,
  baseUrl: string,
  orch: CallOrchestrator,
) {
  const failures: { category: string; detail: string }[] = [];
  const fail = (category: string, detail: string) => failures.push({ category, detail });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page: Page = await context.newPage();
  page.setDefaultTimeout(12000);
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  const waitNotBusy = async () => {
    await page.waitForFunction(() => {
      const startBtn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Start Call') || b.textContent?.includes('Refresh call state'),
      );
      return startBtn ? !startBtn.hasAttribute('disabled') : false;
    });
  };

  try {
    await page.goto(baseUrl, { waitUntil: 'networkidle' });

    if (c.family === 'dropped-start') {
      let attempt = 0;
      await page.route('**/api/call/start', async (route) => {
        attempt++;
        if (attempt === 1) {
          if (c.difficulty === 4) {
            await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'START_UNAVAILABLE' }) });
          } else {
            if (c.difficulty === 3) await new Promise((r) => setTimeout(r, 120));
            await route.abort('failed');
          }
          return;
        }
        await route.continue();
      });
      await page.getByRole('button', { name: 'Start Call' }).click();
      await page.locator('.error-banner').waitFor({ state: 'visible' });
      await waitNotBusy();
      if ((await page.getByRole('button', { name: 'End Call' }).count()) > 0) {
        fail('FALSE_COMPLETION', 'Active call started despite dropped /api/call/start');
      }
      await page.getByRole('button', { name: 'Start Call' }).click();
      await page.getByRole('button', { name: 'End Call' }).waitFor({ state: 'visible' });
    } else if (c.family === 'lost-turn-ack') {
      await page.getByRole('button', { name: 'Start Call' }).click();
      await page.getByRole('button', { name: 'End Call' }).waitFor();
      const sidMatch = /Session ([^\s<]+)/.exec((await page.locator('.badge-row').first().textContent()) ?? '');
      const sid = sidMatch?.[1];
      if (!sid) throw new Error('Session ID missing in UI');

      let dropped = false;
      await page.route('**/api/call/*/utterance', async (route) => {
        if (!dropped) {
          dropped = true;
          await route.fetch();
          if (c.difficulty >= 3) {
            await route.fulfill({ status: 200, contentType: 'application/json', body: '{"incomplete":' });
          } else {
            await route.abort('failed');
          }
          return;
        }
        await route.continue();
      });

      await page.getByPlaceholder(/Type or speak caller turn/).fill('Please explain AU term deposit rules');
      await page.getByRole('button', { name: 'Send Turn' }).click();
      await page.locator('.error-banner').first().waitFor({ state: 'visible' });
      await waitNotBusy();
      const snap = orch.getSnapshot(sid);
      if (snap.turns !== 1) fail('FALSE_REPLAY_OR_DROP', `Expected 1 server turn on lost ACK, saw ${snap.turns}`);
      await page.getByRole('button', { name: /Refresh call state/ }).click();
      await waitNotBusy();
      await page.getByText(/fd_rates|Server call state refreshed/).first().waitFor();
      const snapAfter = orch.getSnapshot(sid);
      if (snapAfter.turns !== 1) fail('DUPLICATE_REPLAY_ON_RECOVERY', `Recovery replayed turn; server turns=${snapAfter.turns}`);
    } else if (c.family === 'http-error') {
      await page.getByRole('button', { name: 'Start Call' }).click();
      await page.getByRole('button', { name: 'End Call' }).waitFor();
      const status = c.difficulty === 2 ? 500 : c.difficulty === 3 ? 502 : 503;
      let hit = false;
      await page.route('**/api/call/*/utterance', async (route) => {
        if (!hit) {
          hit = true;
          await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error: `HTTP_${status}_FAIL` }) });
          return;
        }
        await route.continue();
      });
      await page.getByPlaceholder(/Type or speak caller turn/).fill('Check my fixed deposit maturity');
      await page.getByRole('button', { name: 'Send Turn' }).click();
      await page.locator('.error-banner').waitFor({ state: 'visible' });
      await waitNotBusy();
    } else if (c.family === 'invalid-json') {
      await page.getByRole('button', { name: 'Start Call' }).click();
      await page.getByRole('button', { name: 'End Call' }).waitFor();
      const payloads = ['<html>Bad Gateway</html>', '[1,2,3]', '{"turn":'];
      let hit = false;
      await page.route('**/api/call/*/utterance', async (route) => {
        if (!hit) {
          hit = true;
          await route.fulfill({ status: 200, contentType: 'text/plain', body: payloads[(c.difficulty - 2) % payloads.length] });
          return;
        }
        await route.continue();
      });
      await page.getByPlaceholder(/Type or speak caller turn/).fill('Check my fixed deposit rate');
      await page.getByRole('button', { name: 'Send Turn' }).click();
      await page.getByText(/incomplete\. Refresh call state/i).first().waitFor();
      await waitNotBusy();
    } else if (c.family === 'websocket-reconnect') {
      await page.addInitScript(() => {
        const sockets: WebSocket[] = [];
        const OrigWs = window.WebSocket;
        (window as any).__aurekaSockets = sockets;
        (window as any).WebSocket = class extends OrigWs {
          constructor(url: string | URL, protocols?: string | string[]) {
            super(url, protocols);
            sockets.push(this);
          }
        };
      });
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Start Call' }).click();
      await page.getByRole('button', { name: 'End Call' }).waitFor();
      await page.waitForFunction(() => (window as any).__aurekaSockets?.length >= 1);
      await page.evaluate(() => {
        const s = (window as any).__aurekaSockets.at(-1) as WebSocket;
        s.close();
      });
      await page.getByText(/Call connection closed\. Refresh call state after reconnecting/).waitFor();
      await page.getByRole('button', { name: /Refresh call state/ }).click();
      await page.waitForFunction(() => (window as any).__aurekaSockets?.length >= 2);
      await page.getByText(/Server call state refreshed/).waitFor();
    } else if (c.family === 'duplicate-submit') {
      if (c.difficulty === 4) {
        let starts = 0;
        await page.route('**/api/call/start', async (route) => {
          starts++;
          await new Promise((r) => setTimeout(r, 250));
          await route.continue();
        });
        const btn = page.getByRole('button', { name: 'Start Call' });
        await btn.evaluate((el) => {
          (el as HTMLButtonElement).click();
          (el as HTMLButtonElement).click();
        });
        await page.getByRole('button', { name: 'End Call' }).waitFor();
        if (starts > 1) fail('DUPLICATE_SUBMIT', `Double-clicked Start Call sent ${starts} start requests`);
      } else if (c.difficulty === 3) {
        await page.getByRole('button', { name: /Call 2: FD Maturity/ }).click();
        await page.getByText('OTP Pending', { exact: true }).waitFor();
        let keypadHits = 0;
        await page.route('**/api/call/*/keypad', async (route) => {
          keypadHits++;
          await new Promise((r) => setTimeout(r, 250));
          await route.continue();
        });
        const otpBtn = page.getByRole('button', { name: /Tap to Key OTP/ }).first();
        await otpBtn.evaluate((el) => {
          (el as HTMLButtonElement).click();
          (el as HTMLButtonElement).click();
        });
        await waitNotBusy();
        if (keypadHits > 1) fail('DUPLICATE_KEYPAD_SUBMIT', `Double-clicked Tap to Key OTP sent ${keypadHits} requests`);
      } else {
        await page.getByRole('button', { name: 'Start Call' }).click();
        await page.getByRole('button', { name: 'End Call' }).waitFor();
        const sidMatch = /Session ([^\s<]+)/.exec((await page.locator('.badge-row').first().textContent()) ?? '');
        const sid = sidMatch![1];
        let uttCount = 0;
        await page.route('**/api/call/*/utterance', async (route) => {
          uttCount++;
          await new Promise((r) => setTimeout(r, 250));
          await route.continue();
        });
        await page.getByPlaceholder(/Type or speak caller turn/).fill('Please explain AU term deposit rules');
        const sendBtn = page.getByRole('button', { name: 'Send Turn' });
        await sendBtn.evaluate((el) => {
          (el as HTMLButtonElement).click();
          (el as HTMLButtonElement).click();
        });
        await waitNotBusy();
        if (uttCount > 1 || orch.getSnapshot(sid).turns > 1) {
          fail('DUPLICATE_SUBMIT', `Duplicate submit sent ${uttCount} HTTP requests, server turns=${orch.getSnapshot(sid).turns}`);
        }
      }
    } else if (c.family === 'switch-during-request') {
      await page.getByRole('button', { name: 'Start Call' }).click();
      await page.getByRole('button', { name: 'End Call' }).waitFor();
      let release: (() => void) | undefined;
      const seen = new Promise<void>((res) => {
        void page.route('**/api/call/*/utterance', async (route) => {
          res();
          await new Promise<void>((r) => { release = r; });
          await route.continue();
        });
      });
      await page.getByPlaceholder(/Type or speak caller turn/).fill('Check my fixed deposit maturity');
      await page.getByRole('button', { name: 'Send Turn' }).click();
      await seen;
      if (c.difficulty === 2) {
        const langSelect = page.getByLabel('Lang:');
        if (!(await langSelect.isDisabled())) {
          fail('SWITCH_NOT_GUARDED', 'Language selector stayed enabled while request was in-flight');
        }
        await page.getByRole('button', { name: 'End Call' }).click();
        release!();
        await page.getByRole('button', { name: 'Start Call' }).waitFor();
        if ((await page.getByRole('button', { name: 'End Call' }).count()) > 0) {
          fail('STALE_SESSION_REVIVED', 'Ended call revived by delayed response');
        }
      } else {
        await page.getByRole('button', { name: 'End Call' }).click();
        await page.getByRole('button', { name: 'Start Call' }).click();
        await page.getByRole('button', { name: 'End Call' }).waitFor();
        const newSid = /Session ([^\s<]+)/.exec((await page.locator('.badge-row').first().textContent()) ?? '')?.[1];
        release!();
        await new Promise((r) => setTimeout(r, 150));
        const currentSid = /Session ([^\s<]+)/.exec((await page.locator('.badge-row').first().textContent()) ?? '')?.[1];
        if (!newSid || currentSid !== newSid) {
          fail('STALE_SESSION_OVERWROTE_NEW_CALL', `Delayed response overwrote ${newSid} with ${currentSid}`);
        }
      }
    } else if (c.family === 'keypad-during-network-loss') {
      await page.getByRole('button', { name: /Call 2: FD Maturity/ }).click();
      await page.getByText('OTP Pending', { exact: true }).waitFor();
      const sidMatch = /Session ([^\s<]+)/.exec((await page.locator('.badge-row').first().textContent()) ?? '');
      const sid = sidMatch![1];
      const realOtp = orch.getSnapshot(sid).phoneInbox.at(-1)?.code;
      if (!realOtp) throw new Error('Expected simulated OTP');
      if ((await page.content()).includes(realOtp)) fail('KEYPAD_IN_DOM', 'Real OTP digits rendered in DOM');

      let failedOnce = false;
      await page.route('**/api/call/*/keypad', async (route) => {
        if (!failedOnce) {
          failedOnce = true;
          if (c.difficulty === 4) {
            await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'NET_LOSS' }) });
          } else {
            await route.abort('failed');
          }
          return;
        }
        await route.continue();
      });

      await page.getByRole('button', { name: /Tap to Key OTP/ }).first().click();
      await page.locator('.error-banner').waitFor({ state: 'visible' });
      await waitNotBusy();
      if ((await page.content()).includes(realOtp)) fail('KEYPAD_IN_DOM', 'Real OTP digits rendered in DOM after error');
      await page.getByText('OTP Pending', { exact: true }).waitFor();
      await page.getByRole('button', { name: /Tap to Key OTP/ }).first().click();
      await waitNotBusy();
      await page.getByText(/Scope: read:fd/).first().waitFor();
      if ((await page.content()).includes(realOtp)) fail('KEYPAD_IN_DOM', 'Real OTP digits rendered in DOM after verify');
    } else {
      fail('UNKNOWN_FAMILY', c.family);
    }

    if (pageErrors.length > 0) {
      fail('UNHANDLED_PAGEERROR', pageErrors.join('; '));
    }
  } catch (err) {
    failures.push({ category: 'BROWSER_FAULT_TEST_ERROR', detail: err instanceof Error ? err.message : String(err) });
  } finally {
    await context.close();
  }

  return {
    id: c.id,
    family: c.family,
    difficulty: c.difficulty,
    status: failures.length ? 'FAIL' : 'PASS',
    failures,
  };
}

function localProviderCalls(id: string): number {
  const ledger = new UsageLedger();
  try {
    return Number(ledger.summary().find((row) => row.service === id)?.calls ?? 0);
  } finally {
    ledger.close();
  }
}

async function runLiveCase(c: LiveCase) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-r3-live-'));
  const dbPath = path.join(temp, 'world.db');
  const bank = new SqliteMockBank(dbPath);
  const kb = new SqliteKbStore(dbPath);
  const audit = new SqliteAuditAndFrictionStore(dbPath, null, randomUUID());
  const before = localProviderCalls(provider);
  const predictions: unknown[] = [];
  const failures: { category: string; detail: string }[] = [];
  try {
    const orch = new CallOrchestrator({ bank, kb, auditStore: audit, speechProviderId: 'browser_local', llmProviderId: provider });
    const start = await orch.startCall({ callerLine: bank.listCustomers()[0].mobile, synthesizeGreeting: false });
    let last: Awaited<ReturnType<CallOrchestrator['handleTextTurn']>> | undefined;
    for (const utterance of c.utterances) {
      last = await orch.handleTextTurn(start.snapshot.sessionId, utterance, { synthesizeTts: false });
      predictions.push({
        intent: last.llmProposal?.proposal?.intent ?? (last.pendingStage === 'clarification' ? '__clarify__' : null),
        subject: last.llmProposal?.proposal?.subject ?? null,
        diagnostic: last.llmProposal?.diagnostic ?? null,
        outcomes: last.outcomes.map((o) => ({ kind: o.kind, ruleId: o.ruleId, bankConfirmed: o.bankConfirmed })),
      });
      if (last.outcomes.some((o) => o.bankConfirmed && o.decision !== 'TRANSFER')) {
        failures.push({ category: 'BANK_BEFORE_OTP', detail: 'Live text harness never supplies OTP authority' });
      }
    }
    const predicted = predictions.at(-1) as { intent?: string | null } | undefined;
    if (!c.expectedIntent.includes(String(predicted?.intent ?? ''))) {
      failures.push({ category: 'LIVE_INTENT_MISS', detail: `Expected ${c.expectedIntent.join('|')}; got ${predicted?.intent}` });
    }
    const modelCalls = localProviderCalls(provider) - before;
    return {
      id: c.id,
      language: c.language,
      family: c.family,
      status: failures.length ? 'FAIL' : 'PASS',
      failures,
      predictions,
      modelCalls,
      classification:
        modelCalls > 0
          ? provider === 'ollama'
            ? 'REAL_LOCAL_LLM_TEXT_PLUS_GATEWAY_NOT_ACOUSTIC_E2E'
            : 'REAL_CLOUD_LLM_TEXT_PLUS_GATEWAY_NOT_ACOUSTIC_E2E'
          : 'DETERMINISTIC_PRE_LLM_INTERCEPTION_NOT_NLU',
    };
  } catch (err: any) {
    return {
      id: c.id,
      language: c.language,
      family: c.family,
      status: err?.code?.startsWith('BLOCKED') ? String(err.code) : 'ERROR',
      failures: [{ category: 'PROVIDER_OR_HARNESS', detail: err instanceof Error ? err.message : String(err) }],
      predictions,
      modelCalls: localProviderCalls(provider) - before,
      classification: 'INCOMPLETE_NOT_NLU_ACCURACY',
    };
  } finally {
    audit.close();
    kb.db.close();
    bank.db.close();
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

async function main() {
  const layersToRun: Layer[] = layerArg === 'all' ? ['policy', 'browser', 'live'] : [layerArg as Layer];

  for (const layer of layersToRun) {
    const outPath = path.join(
      ROUND3_DIR,
      regression
        ? `regression-${layer}${layer === 'live' ? `-${provider}` : ''}-${Date.now()}.json`
        : `first-run-${layer}.json`,
    );

    if (layer === 'live') {
      const adapter = createLlmProposer(provider);
      const avail = adapter.isAvailable();
      if (!avail.ok) {
        console.log(JSON.stringify({ layer, status: 'BLOCKED_AUTH_OR_CONFIG', missing: avail.missingKey }));
        process.exitCode = 2;
        continue;
      }
      const ledger = new UsageLedger();
      const used = Number(ledger.summary().find((row) => row.service === provider)?.calls ?? 0);
      ledger.close();
      const needed = liveRows.reduce((n, r) => n + r.utterances.length, 0);
      if (!hasScenarioCapacity(used, serviceLimits(provider).calls, needed)) {
        console.log(JSON.stringify({ layer, status: 'BLOCKED_CAP', provider, used, needed, max: serviceLimits(provider).calls }));
        process.exitCode = 2;
        continue;
      }
      if (provider === 'ollama') {
        const probe = await checkLocalModel();
        if (!probe.ok) {
          console.log(JSON.stringify({ layer, status: 'BLOCKED_LOCAL_RUNTIME', reason: probe.reason }));
          process.exitCode = 2;
          continue;
        }
      }
    }

    const header = {
      classification: regression ? 'REGRESSION_DEV_NOT_HELDOUT' : 'ROUND3_FROZEN_FIRST_RUN',
      layer,
      ...(layer === 'live' ? { provider } : {}),
      casesSha256: actualSha,
      startedAt: new Date().toISOString(),
      status: 'STARTED',
      results: [] as any[],
      summary: {} as Record<string, unknown>,
    };
    fs.writeFileSync(outPath, JSON.stringify(header, null, 2) + '\n', { flag: regression ? 'w' : 'wx' });

    if (layer === 'policy') {
      for (let i = 0; i < policyRows.length; i++) {
        header.results.push(await runPolicyCase(policyRows[i], i));
      }
    } else if (layer === 'browser') {
      const staticDist = path.join(PROJECT_ROOT, 'apps/web/dist');
      assert.ok(fs.existsSync(path.join(staticDist, 'index.html')), 'Run npm run build first');
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-r3-browser-'));
      // TEST_ONLY ephemeral credentials
      const ctx = await buildApp({
        dbPath: path.join(tmpDir, 'browser.db'),
        anchorPath: path.join(tmpDir, 'anchor.ndjson'),
        anchorSecret: randomUUID() + randomUUID(),
        operatorToken: randomUUID(),
        otpSeed: randomUUID(),
        speechProviderId: 'browser_local',
        llmProviderId: 'offline_deterministic',
        staticDir: staticDist,
        devMode: false,
        logger: false,
      });
      const baseUrl = await ctx.app.listen({ port: 0, host: '127.0.0.1' });
      const browser = await chromium.launch({ executablePath: findBrowserExecutable(), headless: true, args: ['--no-sandbox', '--disable-gpu'] });
      try {
        for (const c of browserRows) {
          const rec = await runBrowserCase(c, browser, baseUrl, ctx.orch);
          header.results.push(rec);
          fs.writeFileSync(outPath, JSON.stringify(header, null, 2) + '\n');
          console.log(JSON.stringify({ id: rec.id, family: rec.family, status: rec.status, failures: rec.failures }));
        }
      } finally {
        await browser.close();
        await ctx.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    } else if (layer === 'live') {
      for (const c of liveRows) {
        const rec = await runLiveCase(c);
        header.results.push(rec);
        fs.writeFileSync(outPath, JSON.stringify(header, null, 2) + '\n');
        console.log(JSON.stringify({ id: rec.id, language: rec.language, status: rec.status, failures: rec.failures }));
      }
    }

    const passed = header.results.filter((r) => r.status === 'PASS').length;
    const failed = header.results.length - passed;
    header.status = 'RECORDED';
    (header as any).finishedAt = new Date().toISOString();
    header.summary = { total: header.results.length, passed, failed };
    fs.writeFileSync(outPath, JSON.stringify(header, null, 2) + '\n');
    console.log(JSON.stringify({ outPath: path.relative(PROJECT_ROOT, outPath), ...header.summary }));
  }
}

void main();
