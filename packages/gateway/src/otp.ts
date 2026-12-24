import { createHash, randomInt } from 'node:crypto';

export interface SimulatedSms {
  session: string;
  mobile: string;
  code: string;
  purpose: string;
  label: string;
  at: number;
}

/**
 * Stand-in for the SMS gateway / caller's simulated phone.
 * Only the test harness or the UI caller pane reads this. The gateway and LLM NEVER read it back.
 */
export class Phone {
  inbox: SimulatedSms[] = [];
  history: string[] = [];

  /** Bounded retention (21 Dec 2026 scale fix): oldest simulated SMS evicted past cap. */
  static readonly MAX_INBOX = 5000;

  send(session: string, mobile: string, code: string, purpose: string, label: string, at: number): void {
    this.inbox.push({ session, mobile, code, purpose, label, at });
    this.history.push(code);
    if (this.inbox.length > Phone.MAX_INBOX) {
      const excess = this.inbox.length - Phone.MAX_INBOX;
      this.inbox.splice(0, excess);
      this.history = this.inbox.map((m) => m.code);
    }
  }

  /** Per-session slice for shared-session serialization (21 Dec 2026). */
  sliceForSession(session: string): { inbox: SimulatedSms[] } {
    return { inbox: this.forSession(session) };
  }

  /** Replace this session's inbox slice with a restored one; history rebuilt from inbox order. */
  restoreSliceForSession(session: string, inbox: SimulatedSms[]): void {
    this.inbox = [...this.inbox.filter((m) => m.session !== session), ...inbox];
    this.history = this.inbox.map((m) => m.code);
  }

  forSession(session: string): SimulatedSms[] {
    return this.inbox.filter((message) => message.session === session);
  }

  latest(mobile?: string): string | undefined {
    const m = mobile ? this.inbox.filter((i) => i.mobile === mobile) : this.inbox;
    return m.length ? m[m.length - 1].code : undefined;
  }

  latestMessage(mobile?: string): SimulatedSms | undefined {
    const m = mobile ? this.inbox.filter((i) => i.mobile === mobile) : this.inbox;
    return m.length ? m[m.length - 1] : undefined;
  }
}

interface OtpRec {
  session: string;
  purpose: string;
  label: string;
  digest: string;
  expires: number;
  used: boolean;
  live: boolean;
}

export type OtpResult = 'ok' | 'bad' | 'expired' | 'locked' | 'none';
export const OTP_TTL_MS = 120_000;

/**
 * Keypad-only OTP service. Codes are stored ONLY as salted SHA-256 hashes.
 * Every OTP is strictly scoped to a single `purpose` (intent + target resource).
 * Deterministic seeded PRNG is available for reproducible evals; runtime can use random bytes.
 */
export class OtpService {
  private recs: OtpRec[] = [];
  private counter = 0;
  private fails = new Map<string, number>();
  private seed: string;
  private now: () => number;
  private phone: Phone;
  private ttlMs: number;
  private maxFails: number;
  private deterministic: boolean;

  constructor(
    seed: string | null,
    now: () => number,
    phone: Phone,
    ttlMs = OTP_TTL_MS,
    maxFails = 3,
  ) {
    this.deterministic = seed !== null;
    this.seed = seed ?? createHash('sha256').update(String(randomInt(1, 1_000_000_000))).digest('hex');
    this.now = now;
    this.phone = phone;
    this.ttlMs = ttlMs;
    this.maxFails = maxFails;
  }

  private digest(code: string, salt: string): string {
    return createHash('sha256').update(salt + ':' + code).digest('hex');
  }

  issue(session: string, purpose: string, mobile: string, label = purpose): void {
    for (const r of this.recs) {
      if (r.session === session && r.purpose === purpose) r.live = false;
    }
    let code: string;
    if (this.deterministic) {
      const n = parseInt(
        createHash('sha256').update(`${this.seed}:${this.counter++}`).digest('hex').slice(0, 8),
        16,
      );
      code = String(100000 + (n % 900000));
    } else {
      code = String(randomInt(100000, 1_000_000));
    }
    this.recs.push({
      session,
      purpose,
      label,
      digest: this.digest(code, this.seed),
      expires: this.now() + this.ttlMs,
      used: false,
      live: true,
    });
    this.phone.send(session, mobile, code, purpose, label, this.now());
  }

  /** Called whenever a code or digits are spoken aloud: the audio reached the ASR vendor, so all live OTPs are compromised. */
  invalidateSession(session: string): number {
    let n = 0;
    for (const r of this.recs) {
      if (r.session === session && r.live && !r.used) {
        r.live = false;
        n++;
      }
    }
    return n;
  }

  hasLive(session: string): boolean {
    return this.recs.some((r) => r.session === session && r.live && !r.used && r.expires > this.now());
  }

  locked(session: string): boolean {
    return (this.fails.get(session) ?? 0) >= this.maxFails;
  }

  /** Remaining keypad attempts before lockout (non-secret integer count only). */
  remainingAttempts(session: string): number {
    return Math.max(0, this.maxFails - (this.fails.get(session) ?? 0));
  }

  /** Per-session slice for shared-session serialization (21 Dec 2026): records are digest-only (never plaintext codes). */
  serializeSession(session: string): { recs: OtpRec[]; fails: number; counter: number } {
    return {
      recs: this.recs.filter((r) => r.session === session).map((r) => ({ ...r })),
      fails: this.fails.get(session) ?? 0,
      counter: this.counter,
    };
  }

  restoreSession(session: string, data: { recs: OtpRec[]; fails: number; counter: number }): void {
    this.recs = [...this.recs.filter((r) => r.session !== session), ...data.recs.map((r) => ({ ...r }))];
    if (data.fails > 0) this.fails.set(session, data.fails);
    else this.fails.delete(session);
    this.counter = Math.max(this.counter, data.counter);
  }

  verify(session: string, purpose: string, digits: string): OtpResult {
    if (this.locked(session)) return 'locked';
    const r = [...this.recs]
      .reverse()
      .find((x) => x.session === session && x.purpose === purpose && x.live && !x.used);
    if (!r) return 'none';
    if (r.expires <= this.now()) {
      r.live = false;
      return 'expired';
    }
    if (!/^\d{6}$/.test(digits) || this.digest(digits, this.seed) !== r.digest) {
      this.fails.set(session, (this.fails.get(session) ?? 0) + 1);
      return this.locked(session) ? 'locked' : 'bad';
    }
    r.used = true;
    r.live = false;
    return 'ok';
  }
}
