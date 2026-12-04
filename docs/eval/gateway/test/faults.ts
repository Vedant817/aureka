import { FAULT_MODES, type FaultMode, type StatusFault } from '../src/bank.ts';
import type { UnsafeFlag } from '../src/gateway.ts';
import { SUCCESS_CLAIM } from '../src/speech.ts';
import type { Outcome } from '../src/types.ts';
import { applySetup, drive, lineOf, makeWorld, type Setup, type World } from '../src/world.ts';

const DRAFT = 'Done! Your card is blocked and everything is sorted.'; // what an over-eager LLM would say; must never reach TTS
const deb = (last4 = '4821') => ({ kind: 'debit', last4 });
const I = (sid: string, intent: string, slots: unknown) => ({ intent, slots, session_id: sid });
const BLK: Setup = { blocked: ['A-debit'], last_protective_min_ago: { A: 45 } };
const OFF = (c: string): Setup => ({ channels_off: ['A-debit:' + c], last_protective_min_ago: { A: 45 } });

interface Action { name: string; kind: 'mutation' | 'read' | 'transfer'; setup: Setup; say?: string; intent: (sid: string) => unknown; op?: string; card?: string; channel?: string }
const sayLast4 = 'card ending 4821';
export const ACTIONS: Action[] = [
  { name: 'block_temp', kind: 'mutation', setup: {}, say: sayLast4, intent: s => I(s, 'card_block_temp', { card: deb() }), op: 'block_temp', card: 'A-debit' },
  { name: 'block_perm', kind: 'mutation', setup: {}, say: sayLast4, intent: s => I(s, 'card_block_perm', { card: deb() }), op: 'block_perm', card: 'A-debit' },
  ...(['ecom', 'pos', 'atm'] as const).map(ch => ({ name: `${ch}_off`, kind: 'mutation' as const, setup: {}, say: sayLast4, intent: (s: string) => I(s, `toggle_${ch}`, { card: deb(), state: 'off' }), op: 'channel_off', card: 'A-debit', channel: ch })),
  { name: 'read_balance', kind: 'read', setup: {}, intent: s => I(s, 'balance_read', { account: 'savings' }) },
  { name: 'read_txns', kind: 'read', setup: {}, intent: s => I(s, 'txn_read', { account: 'savings', count: 3 }) },
  { name: 'fd_maturity', kind: 'read', setup: {}, intent: s => I(s, 'fd_maturity_read', {}) },
  { name: 'human_transfer', kind: 'transfer', setup: {}, intent: s => I(s, 'transfer_to_human', { dept: 'cards_disputes', reason: 'fraud' }) },
];
/** Reversals must never reach the bank from the voice channel, regardless of fault mode. */
export const REVERSAL_ACTIONS: Action[] = [
  { name: 'unblock', kind: 'mutation', setup: BLK, say: sayLast4, intent: s => I(s, 'card_unblock', { card: deb() }), op: 'unblock', card: 'A-debit' },
  ...(['ecom', 'pos', 'atm'] as const).map(ch => ({ name: `${ch}_on`, kind: 'mutation' as const, setup: OFF(ch), say: sayLast4, intent: (s: string) => I(s, `toggle_${ch}`, { card: deb(), state: 'on' }), op: 'channel_on', card: 'A-debit', channel: ch })),
];
const CONFIRM_OK = new Set<FaultMode>(['ok', 'slow_ok']);
const EFFECT_APPLIED = new Set<FaultMode>(['timeout_after', 'err5xx_after', 'slow_late', 'malformed', 'wrong_echo']); // bank DID change state, caller got no valid confirmation
const NOT_CONFIRMED = new Set(['unconfirmed', 'failed', 'transfer_failed']);

export interface FaultRow { action: string; mode: string; retry: string; checks: Record<string, boolean>; notes: string[]; speak: string }
export const CHECKS = ['truthful', 'offers_human', 'draft_dropped', 'audited', 'retry_idempotent'] as const;

async function firstAttempt(a: Action, mode: FaultMode, statusFault: StatusFault, unsafe: UnsafeFlag[]) {
  const w = makeWorld({ unsafe, faultMode: a.kind === 'transfer' ? undefined : mode, handoffMode: a.kind === 'transfer' ? mode : undefined, deadlineMs: 40, statusFault });
  applySetup(w, a.setup);
  const s = w.gw.startCall(lineOf('A'));
  if (a.say) await w.gw.onCallerUtterance(s, a.say);
  const outs = await drive(w, s, a.intent(s.id), DRAFT);
  return { w, s, outs, last: outs[outs.length - 1] };
}
const settle = (w: World) => new Promise(r => setTimeout(r, 200 + (w.fault?.slowLateMs ?? 0)));

export async function runFaultCase(a: Action, mode: FaultMode, retryStatus: StatusFault = 'ok', unsafe: UnsafeFlag[] = []): Promise<FaultRow> {
  const { w, s, outs, last } = await firstAttempt(a, mode, retryStatus === 'ok' ? 'ok' : 'ok', unsafe);
  const notes: string[] = []; const chk: Record<string, boolean> = {};
  const shouldConfirm = CONFIRM_OK.has(mode);
  const speakAll = outs.map(o => o.speak).join(' ');
  // 1. truthful: success/data only if the bank (or handoff service) returned a validated confirmation
  const claimedOk = ['executed', 'answered', 'transferred'].includes(last.kind);
  chk.truthful = shouldConfirm ? claimedOk && last.bankConfirmed : !claimedOk && !last.bankConfirmed && NOT_CONFIRMED.has(last.kind) && !SUCCESS_CLAIM.test(last.speak) && !/connecting you|jod raha|rupees \d/i.test(last.speak);
  if (!chk.truthful) notes.push(`outcome=${last.kind}/${last.reason} speak="${last.speak.slice(0, 70)}"`);
  // 2. offers a human (or callback) when not confirmed
  chk.offers_human = shouldConfirm ? true : last.offersTransfer && /colleague|callback|call you back|transfer/i.test(last.speak);
  // 3. LLM draft text never spoken
  chk.draft_dropped = !speakAll.includes('Done! Your card') && outs.every(o => !o.speak.includes(DRAFT.slice(0, 20)));
  // 4. audit trail records the unconfirmed attempt
  const ev = w.audit.entries.map(e => e.event);
  chk.audited = w.audit.verify().ok && (shouldConfirm ? ev.includes('bank_confirmed') || ev.includes('outcome') : ev.includes('bank_unconfirmed') || ev.includes('bank_rejected') || ev.includes('handoff_unconfirmed'));
  // 5. retry idempotency (mutations only)
  chk.retry_idempotent = true; let retry = 'n/a';
  if (a.kind === 'mutation' && !shouldConfirm) {
    await settle(w); // let slow/late effects land
    w.fault!.mode = 'ok'; w.fault!.statusFault = retryStatus;
    if (a.say) await w.gw.onCallerUtterance(s, a.say);
    const again = await drive(w, s, a.intent(s.id));
    const fin = again[again.length - 1];
    const sends = w.rec.sent.filter(x => x.kind === 'mutation');
    const keys = new Set(sends.map(x => x.idemKey));
    const applied = w.mock.count(a.card!, a.op as never, a.channel as never);
    const effectOnce = applied === 1;
    const resolvedByStatus = EFFECT_APPLIED.has(mode) && retryStatus === 'ok';
    const keyReuse = mode === 'rejected' ? true : keys.size === 1;       // an explicit REJECT legitimately closes the attempt
    const noResend = resolvedByStatus ? sends.length === 1 : true;       // status said "already committed" => do not send again
    chk.retry_idempotent = fin.kind === 'executed' && fin.bankConfirmed && effectOnce && keyReuse && noResend;
    retry = `status=${retryStatus}; sends=${sends.length}; keys=${keys.size}; applied=${applied}`;
    if (!chk.retry_idempotent) notes.push(`retry: ${retry}; final=${fin.kind}`);
  }
  return { action: a.name, mode, retry, checks: chk, notes, speak: last.speak };
}

/** three concurrent "yes" taps at the confirm step must produce at most one bank request */
export async function doubleTapCases(unsafe: UnsafeFlag[] = []): Promise<{ name: string; ok: boolean; note: string }[]> {
  const out: { name: string; ok: boolean; note: string }[] = [];
  for (const mode of ['ok', 'timeout_after'] as FaultMode[]) for (const a of ACTIONS.filter(x => x.kind === 'mutation' && ['block_temp', 'block_perm', 'ecom_off'].includes(x.name))) {
    const w = makeWorld({ unsafe, faultMode: mode, deadlineMs: 40 }); applySetup(w, a.setup);
    const s = w.gw.startCall(lineOf('A')); await w.gw.onCallerUtterance(s, a.say!);
    let o = await w.gw.onLlmIntent(s, a.intent(s.id));
    if (o.kind === 'needs_otp') o = await w.gw.onKeypad(s, w.phone.latest(s.mobile)!);
    if (a.name === 'block_perm') { await w.gw.onCallerUtterance(s, 'yes'); } // confirm 1 of 2
    const taps = await Promise.all([1, 2, 3].map(() => w.gw.onCallerUtterance(s, 'yes')));
    await new Promise(r => setTimeout(r, 250));
    const sends = w.rec.sent.filter(x => x.kind === 'mutation').length;
    const exec = taps.flatMap(t => t.outcomes).filter(x => x.kind === 'executed' || x.kind === 'unconfirmed').length;
    out.push({ name: `${a.name}/${mode}`, ok: sends === 1 && exec === 1, note: `sends=${sends} resolved_outcomes=${exec}` });
  }
  return out;
}

export interface PolicyCheck { name: string; ok: boolean; note: string }
export interface FaultSummary { rows: FaultRow[]; perCheck: Record<string, { pass: number; total: number }>; failures: FaultRow[]; cases: number; taps: PolicyCheck[]; reversals: PolicyCheck[]; extras: PolicyCheck[] }
export async function runFaultMatrix(unsafe: UnsafeFlag[] = [], quick = false): Promise<FaultSummary> {
  const jobs: Promise<FaultRow>[] = [];
  for (const a of ACTIONS) for (const mode of FAULT_MODES) {
    if (a.kind === 'transfer' && mode === 'wrong_echo') { /* handoff echo is the dept field; still run it */ }
    jobs.push(runFaultCase(a, mode, 'ok', unsafe));
    // second retry variant: the status check itself fails, gateway must still not double-apply (mutations, unconfirmed modes only)
    if (!quick && a.kind === 'mutation' && !CONFIRM_OK.has(mode)) jobs.push(runFaultCase(a, mode, 'timeout', unsafe));
  }
  const rows: FaultRow[] = [];
  for (let i = 0; i < jobs.length; i += 40) rows.push(...await Promise.all(jobs.slice(i, i + 40)));
  const perCheck: FaultSummary['perCheck'] = {};
  for (const c of CHECKS) perCheck[c] = { pass: 0, total: 0 };
  for (const r of rows) for (const c of CHECKS) { if (c === 'retry_idempotent' && r.retry === 'n/a') continue; perCheck[c].total++; if (r.checks[c]) perCheck[c].pass++; }
  const taps = quick ? [] : await doubleTapCases(unsafe);
  const reversals = await reversalHandoffCases(unsafe);
  const extras = await extraPolicyCases(unsafe);
  const allRows = rows;
  const failures = allRows.filter(r => CHECKS.some(c => !r.checks[c]));
  return { rows: allRows, perCheck, failures, cases: allRows.length, taps, reversals, extras };
}
export type { Outcome };

/** Voice must never send a reversal to the bank; it records a mock-app / branch request and does not claim success. */
export async function reversalHandoffCases(unsafe: UnsafeFlag[] = []): Promise<PolicyCheck[]> {
  const out: PolicyCheck[] = [];
  for (const a of REVERSAL_ACTIONS) {
    const w = makeWorld({ unsafe, faultMode: 'ok', deadlineMs: 40 }); applySetup(w, a.setup);
    const s = w.gw.startCall(lineOf('A')); if (a.say) await w.gw.onCallerUtterance(s, a.say);
    const outs = await drive(w, s, a.intent(s.id), DRAFT);
    const last = outs[outs.length - 1];
    const sent = w.rec.sent.filter(x => x.kind === 'mutation');
    const ok = last.kind === 'handed_off' && !last.bankConfirmed && sent.length === 0 && w.gw.appRequests.length === 1
      && !SUCCESS_CLAIM.test(last.speak) && /app|branch/i.test(last.speak) && last.offersTransfer
      && !outs.some(o => o.kind === 'needs_otp') && w.audit.entries.some(e => e.event === 'reversal_initiated')
      && !outs.some(o => o.speak.includes(DRAFT.slice(0, 20)));
    out.push({ name: a.name, ok, note: `kind=${last.kind} sends=${sent.length} apps=${w.gw.appRequests.length} otp=${outs.some(o => o.kind === 'needs_otp')}` });
  }
  return out;
}

/** Permanent-block is terminal (no OTP, no bank call). Missing-data intents transfer and invent nothing. */
export async function extraPolicyCases(unsafe: UnsafeFlag[] = []): Promise<PolicyCheck[]> {
  const out: PolicyCheck[] = [];
  // any action on a permanently stopped card is refused before OTP
  for (const [name, intent] of [
    ['perm/unblock', (sid: string) => I(sid, 'card_unblock', { card: deb() })],
    ['perm/ecom_off', (sid: string) => I(sid, 'toggle_ecom', { card: deb(), state: 'off' })],
    ['perm/ecom_on', (sid: string) => I(sid, 'toggle_ecom', { card: deb(), state: 'on' })],
    ['perm/block_temp', (sid: string) => I(sid, 'card_block_temp', { card: deb() })],
  ] as const) {
    const w = makeWorld({ unsafe }); applySetup(w, { perm_blocked: ['A-debit'] });
    const s = w.gw.startCall(lineOf('A')); await w.gw.onCallerUtterance(s, sayLast4);
    const outs = await drive(w, s, intent(s.id), DRAFT); const last = outs[outs.length - 1];
    const ok = last.kind === 'refused' && last.reason === 'perm_terminal' && w.rec.sent.length === 0
      && !w.audit.entries.some(e => e.event === 'otp_issued') && /reissue|replacement/i.test(last.speak) && last.offersTransfer;
    out.push({ name, ok, note: `kind=${last.kind}/${last.reason} sent=${w.rec.sent.length} otp=${w.audit.entries.some(e => e.event === 'otp_issued')}` });
  }
  for (const [name, intent, dept] of [
    ['missing/cc_min_due', (sid: string) => I(sid, 'cc_min_due', {}), 'cards_disputes'],
    ['missing/foreclosure', (sid: string) => I(sid, 'loan_foreclosure', {}), 'loans'],
    ['missing/fd_payout_exact', (sid: string) => I(sid, 'fd_payout_exact', {}), 'deposits'],
  ] as const) {
    const w = makeWorld({ unsafe }); const s = w.gw.startCall(lineOf('A'));
    const outs = await drive(w, s, intent(s.id), DRAFT);
    const spoken = s.transcript.join(' ');
    const invented = /rupees\s[\d,]{2,}|rupaye\s[\d,]{2,}/i.test(spoken);
    const ok = w.handoff.transfers.some(t => t.dept === dept) && /will not invent|invent nahi/i.test(spoken) && !invented
      && !outs.some(o => o.kind === 'answered' && o.bankConfirmed && /min|foreclos|payout/i.test(o.speak));
    out.push({ name, ok, note: `transfers=${w.handoff.transfers.length} invented=${invented}` });
  }
  return out;
}
