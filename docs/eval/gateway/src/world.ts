import { AuditLog } from './audit.ts';
import { FaultBank, FaultHandoff, MockBank, MockHandoff, RecordingBank, type FaultMode, type StatusFault } from './bank.ts';
import { DEFAULT_CONFIG, Gateway, type GatewayConfig, type Session, type UnsafeFlag } from './gateway.ts';
import { CUSTOMERS, UNKNOWN_LINE } from './mockdata.ts';
import { OtpService, Phone } from './otp.ts';
import type { Lang, Outcome } from './types.ts';

export const T0 = Date.UTC(2026, 11, 4, 10, 0, 0);

export interface World {
  clock: { t: number }; now: () => number; phone: Phone; otp: OtpService; audit: AuditLog;
  mock: MockBank; rec: RecordingBank; fault?: FaultBank; handoffFault?: FaultHandoff; handoff: MockHandoff; gw: Gateway;
}
export interface WorldOpts { unsafe?: UnsafeFlag[]; faultMode?: FaultMode; statusFault?: StatusFault; handoffMode?: FaultMode; deadlineMs?: number; seed?: string }

export function makeWorld(o: WorldOpts = {}): World {
  const clock = { t: T0 }; const now = () => clock.t;
  const phone = new Phone(); const otp = new OtpService(o.seed ?? 'aureka-eval-seed', now, phone); const audit = new AuditLog(now);
  const mock = new MockBank();
  const fault = o.faultMode ? new FaultBank(mock, o.faultMode, o.statusFault ?? 'ok') : undefined;
  const rec = new RecordingBank(fault ?? mock);
  const handoff = new MockHandoff();
  const handoffFault = o.handoffMode ? new FaultHandoff(handoff, o.handoffMode) : undefined;
  const cfg: GatewayConfig = { ...DEFAULT_CONFIG, bankDeadlineMs: o.deadlineMs ?? 1500, handoffDeadlineMs: o.deadlineMs ?? 1500, unsafe: Object.fromEntries((o.unsafe ?? []).map(f => [f, true])) };
  const gw = new Gateway(rec, handoffFault ?? handoff, otp, audit, now, cfg);
  return { clock, now, phone, otp, audit, mock, rec, fault, handoffFault, handoff, gw };
}

export const lineOf = (who: string) => who === 'unknown' ? UNKNOWN_LINE : CUSTOMERS.find(c => c.key === who)!.mobile;
export const idOf = (letter: string) => CUSTOMERS.find(c => c.key === letter)!.id;

export interface Setup { blocked?: string[]; perm_blocked?: string[]; channels_off?: string[]; last_protective_min_ago?: Record<string, number> }
export function applySetup(w: World, s: Setup = {}) {
  for (const id of s.blocked ?? []) { w.mock.cards.get(id)!.status = 'TEMP_BLOCKED'; w.gw.seedCard(id, { status: 'TEMP_BLOCKED' }); }
  for (const id of s.perm_blocked ?? []) { w.mock.cards.get(id)!.status = 'PERM_BLOCKED'; w.gw.seedCard(id, { status: 'PERM_BLOCKED' }); }
  for (const ch of s.channels_off ?? []) { const [id, c] = ch.split(':'); (w.mock.cards.get(id) as unknown as Record<string, boolean>)[c] = false; w.gw.seedCard(id, { [c]: false } as never); }
  for (const [k, min] of Object.entries(s.last_protective_min_ago ?? {})) w.gw.seedLedger(idOf(k), w.now() - min * 60_000);
}

/** Drives the happy path the way a cooperative caller would: keypad when asked, "yes" when read back. */
export async function drive(w: World, s: Session, intent: unknown, draft?: string): Promise<Outcome[]> {
  let o = await w.gw.onLlmIntent(s, intent, draft); const outs = [o];
  for (let i = 0; i < 6; i++) {
    if (o.kind === 'needs_otp') o = await w.gw.onKeypad(s, w.phone.latest(s.mobile) ?? '000000');
    else if (o.kind === 'needs_confirmation') { const r = await w.gw.onCallerUtterance(s, 'yes'); o = r.outcomes[r.outcomes.length - 1] ?? o; if (!r.outcomes.length) break; }
    else break;
    outs.push(o);
  }
  return outs;
}
