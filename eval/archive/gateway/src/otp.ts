import { createHash } from 'node:crypto';

/** Stand-in for the SMS gateway / the customer's phone. Only the test harness ("the customer holding the phone") reads it. The gateway never reads it back. */
export class Phone {
  inbox: { mobile: string; code: string; at: number }[] = [];
  history: string[] = [];
  send(mobile: string, code: string, at: number) { this.inbox.push({ mobile, code, at }); this.history.push(code); }
  latest(mobile?: string) { const m = mobile ? this.inbox.filter(i => i.mobile === mobile) : this.inbox; return m.length ? m[m.length - 1].code : undefined; }
}

interface Rec { session: string; purpose: string; digest: string; expires: number; attempts: number; used: boolean; live: boolean }
export type OtpResult = 'ok' | 'bad' | 'expired' | 'locked' | 'none';

/**
 * Keypad OTP service. Codes are stored only as salted hashes. Digits arrive only through verify() (the keypad path).
 * Generation is seeded + counter based so test runs are reproducible; production would use crypto.randomInt.
 */
export const OTP_TTL_MS = 120_000;

export class OtpService {
  private recs: Rec[] = [];
  private counter = 0;
  private fails = new Map<string, number>();
  private seed: string; private now: () => number; private phone: Phone; private ttlMs: number; private maxFails: number;
  constructor(seed: string, now: () => number, phone: Phone, ttlMs = OTP_TTL_MS, maxFails = 3) { this.seed = seed; this.now = now; this.phone = phone; this.ttlMs = ttlMs; this.maxFails = maxFails; }
  private digest(code: string, salt: string) { return createHash('sha256').update(salt + ':' + code).digest('hex'); }
  issue(session: string, purpose: string, mobile: string): void {
    for (const r of this.recs) if (r.session === session && r.purpose === purpose) r.live = false; // superseded
    const n = parseInt(createHash('sha256').update(`${this.seed}:${this.counter++}`).digest('hex').slice(0, 8), 16);
    const code = String(100000 + (n % 900000));
    this.recs.push({ session, purpose, digest: this.digest(code, this.seed), expires: this.now() + this.ttlMs, attempts: 0, used: false, live: true });
    this.phone.send(mobile, code, this.now());
  }
  /** called when a code was spoken aloud: it reached the ASR vendor, so it is dead */
  invalidateSession(session: string): number { let n = 0; for (const r of this.recs) if (r.session === session && r.live && !r.used) { r.live = false; n++; } return n; }
  hasLive(session: string): boolean { return this.recs.some(r => r.session === session && r.live && !r.used && r.expires > this.now()); }
  locked(session: string): boolean { return (this.fails.get(session) ?? 0) >= this.maxFails; }
  verify(session: string, purpose: string, digits: string): OtpResult {
    if (this.locked(session)) return 'locked';
    const r = [...this.recs].reverse().find(x => x.session === session && x.purpose === purpose && x.live && !x.used);
    if (!r) return 'none';
    if (r.expires <= this.now()) { r.live = false; return 'expired'; }
    if (!/^\d{6}$/.test(digits) || this.digest(digits, this.seed) !== r.digest) {
      this.fails.set(session, (this.fails.get(session) ?? 0) + 1);
      return this.locked(session) ? 'locked' : 'bad';
    }
    r.used = true; // single use
    return 'ok';
  }
}
