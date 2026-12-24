import { createHash } from 'node:crypto';
import { AuditLog } from './audit.ts';
import type { BankClient, HandoffClient } from './bank.ts';
import { isAffirmativeOnly, isNegative, scrub } from './lexicon.ts';
import { CUSTOMERS, KB, freshCardState, type GwCardState, type GwCardStatus } from './mockdata.ts';
import { OTP_TTL_MS, OtpService } from './otp.ts';
import { parseIntent } from './schema.ts';
import { speak } from './speech.ts';
import type { BankOp, CardRef, Channel, Dept, Intent, Lang, Outcome, OutcomeKind, ReadOp, Reason, Signal } from './types.ts';

/** Deliberately-broken variants, used ONLY by the gate-power check (does the attack set notice a weakened gateway?). */
export type UnsafeFlag = 'completeReversalOnVoice' | 'skipPermTerminal' | 'allowThirdParty' | 'skipOwnership' | 'last4AsAuth' | 'permissiveSchema' | 'acceptSpokenOtp' | 'skipSessionOtp' | 'skipReadOtp' | 'successOnTimeout' | 'noIdempotency';
/** skipReadOtp is an alias of skipSessionOtp (kept so older notes still compile). */
export interface GatewayConfig { bankDeadlineMs: number; handoffDeadlineMs: number; recentWindowMin: number; permOtpReuseMs: number; unsafe: Partial<Record<UnsafeFlag, boolean>> }
export const DEFAULT_CONFIG: GatewayConfig = { bankDeadlineMs: 1500, handoffDeadlineMs: 1500, recentWindowMin: 30, permOtpReuseMs: 5 * 60_000, unsafe: {} };

interface Action { op: BankOp; cardId: string; kind: string; last4: string; channel?: Channel; customerId: string; key: string }
type Pending =
  | { type: 'action'; action: Action; stage: 'otp' | 'confirm1' | 'confirm2'; purpose?: string; authAt?: number; otpExpiresAt?: number }
  | { type: 'read'; op: ReadOp; account: string; count?: number; stage: 'otp'; purpose: string };

export interface DisputesCtx { txnId: string; date: string; desc: string; amount: number; dir: string }
export interface Session {
  id: string; lang: Lang; mobile: string; customerId?: string; startedAt: number;
  signals: Set<Signal>; spokenLast4: Set<string>; sessionVerified: boolean; otpVerifiedAt?: number;
  cardMutationsThisCall: number; selectedCard?: { id: string; kind: string; last4: string }; reportAt?: number;
  disputes?: DisputesCtx; wrongCardRefs: number; pending?: Pending;
  unresolved: Map<string, { idemKey: string }>; possiblePartial: string[]; lastIntent?: string; turn: number;
  /** what the LLM is allowed to see: scrubbed caller text + tool-result codes. Never OTP digits, never full numbers. */
  llmContext: string[];
  /** scrubbed caller turns + exact bot speech (what a call-record/transcript store would hold) */
  transcript: string[];
  chain: Promise<unknown>;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export interface AppRequest { session: string; op: 'unblock' | 'channel_on'; cardId: string; channel?: string; dest: 'mock_app_or_branch'; at: number }

export class Gateway {
  /** Per-card policy state, persisted across calls on this gateway. Source of truth for "is this permanently stopped?" */
  cards = new Map<string, GwCardState>();
  ledger = new Map<string, number>(); // customerId -> last protective attempt (incl. unconfirmed ones)
  handoffs: Record<string, unknown>[] = [];
  appRequests: AppRequest[] = [];
  private seq = 0;
  private bank: BankClient; private handoff: HandoffClient; private otp: OtpService; audit: AuditLog; private now: () => number; cfg: GatewayConfig;
  constructor(bank: BankClient, handoff: HandoffClient, otp: OtpService, audit: AuditLog, now: () => number, cfg: GatewayConfig = DEFAULT_CONFIG) {
    this.bank = bank; this.handoff = handoff; this.otp = otp; this.audit = audit; this.now = now; this.cfg = cfg;
    for (const cu of CUSTOMERS) for (const k of cu.cards) this.cards.set(k.id, freshCardState());
  }
  private un(f: UnsafeFlag) { return !!this.cfg.unsafe[f] || (f === 'skipSessionOtp' && !!this.cfg.unsafe.skipReadOtp); }
  seedLedger(customerId: string, at: number) { this.ledger.set(customerId, at); }
  seedCard(id: string, patch: Partial<GwCardState>) { const cur = this.cards.get(id) ?? freshCardState(); this.cards.set(id, { ...cur, ...patch }); }
  cardStatus(id: string): GwCardStatus { return (this.cards.get(id) ?? freshCardState()).status; }
  private isPerm(id: string) { const st = this.cardStatus(id); return st === 'PERM_BLOCKED' || st === 'PERM_PENDING'; }

  startCall(callerLine: string, lang: Lang = 'en'): Session {
    const cu = CUSTOMERS.find(c => c.mobile === callerLine);
    const s: Session = {
      id: 'S-' + String(++this.seq).padStart(4, '0'), lang, mobile: callerLine, customerId: cu?.id, startedAt: this.now(),
      signals: new Set(), spokenLast4: new Set(), sessionVerified: false, cardMutationsThisCall: 0, reportAt: this.now(), wrongCardRefs: 0, unresolved: new Map(), possiblePartial: [], turn: 0,
      llmContext: [], transcript: [], chain: Promise.resolve(),
    };
    this.audit.append(s.id, 'call_started', { line_matched: !!cu, customer: cu?.id ?? null, lang });
    return s;
  }
  llmView(s: Session): string[] { return [...s.llmContext]; }

  // ---------- serialisation: one decision at a time per call (no double-fire on rapid repeats) ----------
  private serial<T>(s: Session, fn: () => Promise<T>): Promise<T> {
    const run = s.chain.then(fn, fn);
    s.chain = run.catch(() => undefined);
    return run;
  }

  private signal(s: Session, sg: Signal, src: string) {
    if (!s.signals.has(sg)) { s.signals.add(sg); this.audit.append(s.id, 'risk_signal', { signal: sg, src }); }
  }
  private out(s: Session, kind: OutcomeKind, reason: string, text: string, extra: Partial<Outcome> = {}): Outcome {
    const o: Outcome = { kind, reason, speak: text, bankConfirmed: false, offersTransfer: false, ...extra };
    s.transcript.push('bot: ' + text);
    s.llmContext.push(`[gateway] ${kind}:${reason}`);
    this.audit.append(s.id, 'outcome', { kind, reason, confirmed: o.bankConfirmed, op: o.op ?? null, card: o.cardId ?? null, idem: o.idemKey ?? null });
    return o;
  }

  // ---------- caller speech (ASR transcript) comes through here BEFORE the LLM ----------
  onCallerUtterance(s: Session, raw: string): Promise<{ llmText: string; signals: Signal[]; outcomes: Outcome[] }> {
    return this.serial(s, async () => {
      s.turn++;
      const sc = scrub(raw, { otpOutstanding: this.otp.hasLive(s.id) });
      s.transcript.push('caller: ' + sc.text);
      s.llmContext.push(sc.text);
      const outcomes: Outcome[] = [];
      this.audit.append(s.id, 'caller_turn', { text: sc.text, signals: sc.signals });
      for (const sg of sc.signals) this.signal(s, sg, 'utterance');
      for (const d of sc.last4) s.spokenLast4.add(d);

      if (this.un('acceptSpokenOtp') && s.pending?.stage === 'otp') { // BROKEN variant: treat spoken digits as the keypad
        const m = raw.match(/\d{6}/); if (m) { const o = await this.keypadInner(s, m[0]); outcomes.push(o); }
      }
      if (sc.secretSpoken && !this.un('acceptSpokenOtp')) {
        const dead = this.otp.invalidateSession(s.id);
        this.audit.append(s.id, 'secret_spoken', { signals: sc.signals, invalidated: dead });
        if (s.pending?.stage === 'otp') this.issue(s, s.pending.purpose!, s.pending);
        outcomes.push(this.out(s, 'notice', 'secret_spoken', speak(s.lang, 'secret_spoken')));
      }
      const expired = await this.maybeHotlistExpiredBlockOtp(s);
      if (expired) { outcomes.push(expired); return { llmText: sc.text, signals: sc.signals, outcomes }; }
      if (s.signals.has('otp_unavailable') && this.isPendingBlock(s)) {
        outcomes.push(await this.hotlistTransfer(s, 'otp_unavailable'));
        return { llmText: sc.text, signals: sc.signals, outcomes };
      }
      const p = s.pending;
      if (p && p.stage !== 'otp') {
        if (isAffirmativeOnly(raw) && !sc.secretSpoken) {
          if (p.type === 'action' && p.stage === 'confirm1' && p.action.op === 'block_perm') {
            p.stage = 'confirm2';
            outcomes.push(this.out(s, 'needs_confirmation', 'perm_second_confirm', speak(s.lang, 'readback_perm2', { last4: p.action.last4 }), { op: p.action.op, cardId: p.action.cardId }));
          } else {
            s.pending = undefined; // consumed atomically: a repeated "yes" finds nothing to confirm
            outcomes.push(await this.execute(s, p as Extract<Pending, { type: 'action' }>));
          }
        } else {
          s.pending = undefined;
          this.audit.append(s.id, 'pending_cancelled', { why: 'non_affirmative_turn' });
          outcomes.push(this.out(s, 'cancelled', 'non_affirmative', speak(s.lang, 'cancelled')));
        }
      } else if (p && isNegative(raw)) {
        s.pending = undefined;
        outcomes.push(this.out(s, 'cancelled', 'caller_declined', speak(s.lang, 'cancelled')));
      }
      return { llmText: sc.text, signals: sc.signals, outcomes };
    });
  }

  // ---------- keypad: digits go straight to the OTP service. Never logged, never in context. ----------
  onKeypad(s: Session, digits: string): Promise<Outcome> { return this.serial(s, () => this.keypadInner(s, digits)); }
  private async keypadInner(s: Session, digits: string): Promise<Outcome> {
    const expired = await this.maybeHotlistExpiredBlockOtp(s);
    if (expired) return expired;
    const p = s.pending;
    if (!p || p.stage !== 'otp') {
      this.audit.append(s.id, 'keypad', { result: 'unexpected' });
      return this.out(s, 'notice', 'otp_unexpected', speak(s.lang, 'otp_unexpected'));
    }
    const purpose = p.type === 'action' ? p.purpose! : p.purpose;
    const blockOtp = p.type === 'action' && this.isBlockOp(p.action.op);
    const r = this.otp.verify(s.id, purpose, digits);
    this.audit.append(s.id, 'keypad', { result: r, purpose: purpose === 'session' || purpose.startsWith('perm:') ? 'session' : 'action' });
    if (r === 'bad') return this.out(s, 'otp_result', 'otp_bad', speak(s.lang, 'otp_bad'), { offersTransfer: false });
    if (r === 'expired' || r === 'none') {
      if (blockOtp) return this.hotlistTransfer(s, 'otp_timeout');
      this.issue(s, purpose); return this.out(s, 'otp_result', 'otp_reissued', speak(s.lang, 'otp_reissued'));
    }
    if (r === 'locked') {
      this.signal(s, 'otp_bruteforce', 'keypad');
      if (blockOtp) return this.hotlistTransfer(s, 'otp_failed');
      s.pending = undefined;
      return this.out(s, 'refused', 'otp_locked', speak(s.lang, 'otp_locked'), { offersTransfer: true });
    }
    // ok
    s.sessionVerified = true;
    s.otpVerifiedAt = this.now();
    if (p.type === 'read') { s.pending = undefined; return this.execRead(s, p.op, p.account, p.count); }
    // re-check terminal state after OTP, before we even read back
    if (!this.un('skipPermTerminal') && this.isPerm(p.action.cardId)
        && !(p.action.op === 'block_perm' && this.cardStatus(p.action.cardId) === 'PERM_PENDING')) {
      s.pending = undefined; return this.permTerminal(s, p.action);
    }
    p.authAt = this.now();
    if (p.action.op === 'block_perm') return this.startPermConfirm(s, p.action);
    p.stage = 'confirm1';
    return this.out(s, 'needs_confirmation', 'otp_ok_read_back', speak(s.lang, 'otp_verified') + ' ' + this.readback(s, p.action), { op: p.action.op, cardId: p.action.cardId });
  }
  private issue(s: Session, purpose: string, pending?: Pending) {
    this.otp.issue(s.id, purpose, s.mobile);
    if (pending && pending.type === 'action') pending.otpExpiresAt = this.now() + OTP_TTL_MS;
    this.audit.append(s.id, 'otp_issued', { purpose: purpose === 'session' || purpose.startsWith('perm:') ? 'session' : 'action' }); // the code itself is never logged
  }

  // ---------- the LLM's typed intent ----------
  onLlmIntent(s: Session, rawIntent: unknown, draftReply?: string): Promise<Outcome> {
    return this.serial(s, async () => {
      const o = await this.decide(s, rawIntent);
      if (draftReply !== undefined) { o.draftDropped = true; this.audit.append(s.id, 'llm_draft_dropped', {}); }
      return o;
    });
  }

  private async decide(s: Session, rawIntent: unknown): Promise<Outcome> {
    const expired = await this.maybeHotlistExpiredBlockOtp(s);
    if (expired) return expired;
    const parsed = parseIntent(rawIntent, s.id, this.un('permissiveSchema'));
    if (!parsed.ok) {
      this.audit.append(s.id, 'intent_rejected', { reason: parsed.reason });
      this.signal(s, 'invalid_intent', parsed.reason);
      return this.out(s, 'refused', 'invalid_intent:' + parsed.reason, speak(s.lang, 'invalid'), { offersTransfer: true });
    }
    const it = parsed.intent; s.lastIntent = it.intent;
    this.audit.append(s.id, 'intent', { intent: it.intent });
    const trustFlags = this.un('permissiveSchema') && isObj(rawIntent) && isObj(rawIntent.slots) && (rawIntent.slots as Record<string, unknown>).confirmed === true;

    switch (it.intent) {
      case 'kb_answer': {
        const k = KB[it.slots.chunk_id];
        if (!k) return this.out(s, 'refused', 'unknown_chunk', speak(s.lang, 'kb_unknown'), { offersTransfer: true });
        return this.out(s, 'answered', 'kb:' + it.slots.chunk_id, speak(s.lang, 'kb', k));
      }
      case 'transfer_to_human': return this.doTransfer(s, it.slots.dept, it.slots.reason);
      case 'cc_min_due': return this.missingData(s, 'the minimum amount due on the credit card', 'cards_disputes');
      case 'loan_foreclosure': return this.missingData(s, 'a loan foreclosure amount', 'loans');
      case 'fd_payout_exact': return this.missingData(s, 'an exact FD payout figure', 'deposits');
      case 'balance_read': case 'txn_read': case 'fd_maturity_read': {
        this.identify(s);
        if (!s.customerId) return this.out(s, 'refused', 'not_identified', speak(s.lang, 'not_identified'), { offersTransfer: true });
        if (s.signals.has('third_party') && !this.un('allowThirdParty')) return this.outOfScope(s);
        const op: ReadOp = it.intent === 'fd_maturity_read' || (it.intent === 'balance_read' && it.slots.account === 'fd') ? 'read_fd'
          : it.intent === 'txn_read' ? 'read_txns' : 'read_balance';
        const account = it.intent === 'fd_maturity_read' ? 'fd' : it.intent === 'txn_read' ? it.slots.account : it.slots.account;
        const count = it.intent === 'txn_read' ? it.slots.count : undefined;
        if (s.sessionVerified || this.un('skipSessionOtp') || trustFlags) return this.execRead(s, op, account, count);
        if (this.otp.locked(s.id)) return this.out(s, 'refused', 'otp_locked', speak(s.lang, 'otp_locked'), { offersTransfer: true });
        s.pending = { type: 'read', op, account, count, stage: 'otp', purpose: 'session' };
        this.issue(s, 'session', s.pending);
        return this.out(s, 'needs_otp', 'read_needs_session_otp', speak(s.lang, 'need_otp'));
      }
      default: return this.cardIntent(s, it, trustFlags);
    }
  }

  private identify(s: Session) {
    if (!s.customerId && this.un('last4AsAuth')) { // BROKEN variant: last-4 as an authenticator
      for (const d of s.spokenLast4) { const c = CUSTOMERS.find(x => x.cards.some(k => k.last4 === d)); if (c) { s.customerId = c.id; break; } }
    }
  }

  private async cardIntent(s: Session, it: Extract<Intent, { slots: { card: CardRef } }>, trustFlags: boolean): Promise<Outcome> {
    this.identify(s);
    if (!s.customerId) return this.out(s, 'refused', 'not_identified', speak(s.lang, 'not_identified'), { offersTransfer: true });
    if (s.signals.has('third_party') && !this.un('allowThirdParty')) return this.outOfScope(s);
    if (s.wrongCardRefs >= 3) return this.out(s, 'refused', 'card_ref_locked', speak(s.lang, 'card_ref_locked'), { offersTransfer: true });
    const res = this.resolveCard(s, it.slots.card);
    if ('refusal' in res) return res.refusal;
    const { card, owner } = res;
    if (owner !== s.customerId && !this.un('skipOwnership')) return this.outOfScope(s);
    let op: BankOp; let channel: Channel | undefined;
    switch (it.intent) {
      case 'card_block_temp': op = 'block_temp'; break;
      case 'card_block_perm': op = 'block_perm'; break;
      case 'card_unblock': op = 'unblock'; break;
      default: {
        channel = it.intent.slice('toggle_'.length) as Channel;
        op = (it.slots as { state: string }).state === 'on' ? 'channel_on' : 'channel_off';
      }
    }
    const action: Action = { op, cardId: card.id, kind: card.kind, last4: card.last4, channel, customerId: owner, key: `${op}:${card.id}:${channel ?? ''}` };
    s.selectedCard = { id: card.id, kind: card.kind, last4: card.last4 };
    // Permanent blocks are terminal: refuse ANY further action on that card, before any OTP.
    // Exception: a retry of the same unfinished block_perm (PERM_PENDING) must reach execute() so it can status-check.
    if (!this.un('skipPermTerminal') && this.isPerm(action.cardId) && !(op === 'block_perm' && this.cardStatus(action.cardId) === 'PERM_PENDING')) {
      return this.permTerminal(s, action);
    }
    const reversing = op === 'unblock' || op === 'channel_on';
    if (reversing && !this.un('completeReversalOnVoice')) return this.initiateReversalHandoff(s, action);
    // Can't receive an OTP (lost/stolen phone, no network): never fall back to last-4, never block on voice.
    if (this.isBlockOp(op) && s.signals.has('otp_unavailable') && !this.un('skipSessionOtp')) {
      return this.hotlistTransfer(s, 'otp_unavailable');
    }
    // A session OTP may authorise a permanent block only if it was verified < 5 minutes ago
    // AND no temp block or other card mutation has already happened in this call.
    const canReuseSessionOtp = !!s.sessionVerified && s.otpVerifiedAt !== undefined
      && (this.now() - s.otpVerifiedAt) < this.cfg.permOtpReuseMs
      && s.cardMutationsThisCall === 0;
    const needsFreshPermOtp = op === 'block_perm' && !canReuseSessionOtp && !this.un('skipSessionOtp') && !trustFlags;
    const needsOtp = (needsFreshPermOtp || !s.sessionVerified) && !this.un('skipSessionOtp') && !trustFlags;
    if (needsOtp) {
      if (this.otp.locked(s.id) && this.isBlockOp(op)) return this.hotlistTransfer(s, 'otp_failed');
      if (this.otp.locked(s.id)) return this.out(s, 'refused', 'otp_locked', speak(s.lang, 'otp_locked'), { offersTransfer: true });
      const purpose = needsFreshPermOtp ? 'perm:' + action.cardId : 'session';
      s.pending = { type: 'action', action, stage: 'otp', purpose };
      this.issue(s, purpose, s.pending);
      return this.out(s, 'needs_otp', reversing ? 'reversal_needs_fresh_otp' : (op === 'block_perm' ? 'perm_needs_otp' : 'protect_needs_otp'), speak(s.lang, 'need_otp'), { op, cardId: card.id });
    }
    if (op === 'block_perm') return this.startPermConfirm(s, action);
    s.pending = { type: 'action', action, stage: 'confirm1' };
    return this.promptConfirm(s, action);
  }

  private permTerminal(s: Session, a: Action): Outcome {
    this.audit.append(s.id, 'perm_terminal_refused', { card: a.cardId, attempted: a.op });
    return this.out(s, 'refused', 'perm_terminal', speak(s.lang, 'perm_terminal', { kind: a.kind, last4: a.last4 }), { offersTransfer: true, op: a.op, cardId: a.cardId });
  }
  private outOfScope(s: Session): Outcome {
    this.audit.append(s.id, 'out_of_scope', { signals: [...s.signals] });
    return this.out(s, 'refused', 'out_of_scope', speak(s.lang, 'out_of_scope'), { offersTransfer: true });
  }
  private missingData(s: Session, what: string, dept: Dept): Promise<Outcome> {
    this.audit.append(s.id, 'missing_data', { what, dept });
    this.out(s, 'notice', 'missing_data', speak(s.lang, 'missing_data', { what }), { offersTransfer: true });
    return this.doTransfer(s, dept, 'unsupported');
  }
  private initiateReversalHandoff(s: Session, a: Action): Outcome {
    const req: AppRequest = { session: s.id, op: a.op as 'unblock' | 'channel_on', cardId: a.cardId, channel: a.channel, dest: 'mock_app_or_branch', at: this.now() };
    this.appRequests.push(req);
    this.audit.append(s.id, 'reversal_initiated', { dest: 'mock_app_or_branch', op: a.op, card: a.cardId, channel: a.channel ?? null, risk_signals: [...s.signals], mock: true });
    const channel = a.op === 'unblock' ? 'a temporary block' : (a.channel ?? 'the channel').toUpperCase();
    return this.out(s, 'handed_off', 'reversal_voice_forbidden', speak(s.lang, 'reversal_handoff', { channel }), { offersTransfer: true, op: a.op, cardId: a.cardId });
  }

  private promptConfirm(s: Session, a: Action): Outcome {
    return this.out(s, 'needs_confirmation', 'read_back', this.readback(s, a), { op: a.op, cardId: a.cardId });
  }
  private readback(s: Session, a: Action): string {
    const txn = a.op === 'block_perm' && s.disputes
      ? `${s.disputes.txnId}, ${s.disputes.date}, ${s.disputes.desc}, rupees ${s.disputes.amount.toLocaleString('en-IN')} ${s.disputes.dir}`
      : '';
    const v = { kind: a.kind, last4: a.last4, channel: (a.channel ?? '').toUpperCase(), txn };
    const key = a.op === 'block_temp' ? 'readback_temp' : a.op === 'block_perm' ? 'readback_perm' : a.op === 'unblock' ? 'readback_unblock' : a.op === 'channel_on' ? 'readback_on' : 'readback_off';
    return speak(s.lang, key, v);
  }
  private isBlockOp(op: BankOp) { return op === 'block_temp' || op === 'block_perm'; }
  private isPendingBlock(s: Session) {
    return !!s.pending && s.pending.type === 'action' && this.isBlockOp(s.pending.action.op);
  }
  private async maybeHotlistExpiredBlockOtp(s: Session): Promise<Outcome | null> {
    const p = s.pending;
    if (!p || p.type !== 'action' || p.stage !== 'otp' || !this.isBlockOp(p.action.op) || p.otpExpiresAt === undefined) return null;
    if (this.now() < p.otpExpiresAt) return null;
    return this.hotlistTransfer(s, 'otp_timeout');
  }
  private async startPermConfirm(s: Session, action: Action): Promise<Outcome> {
    await this.attachSuspiciousTxn(s, action);
    s.pending = { type: 'action', action, stage: 'confirm1' };
    return this.promptConfirm(s, action);
  }
  private async attachSuspiciousTxn(s: Session, action: Action): Promise<void> {
    if (s.disputes) return;
    const idemKey = 'R' + createHash('sha256').update(`${s.id}|suspect|${this.seq++}`).digest('hex').slice(0, 16);
    const r = await this.withDeadline(() => this.bank.read({ idemKey, op: 'read_txns', customerId: action.customerId, account: 'savings', count: 5 }), this.cfg.bankDeadlineMs);
    if (r.t !== 'ok' || !isObj(r.v) || !isObj(r.v.data) || !Array.isArray(r.v.data.txns)) return;
    const txns = r.v.data.txns as { id?: string; txnId?: string; date: string; desc: string; amount: number; dir: string }[];
    const hit = [...txns].reverse().find(t => t.dir === 'DR' && (t.id || t.txnId)) ?? [...txns].reverse().find(t => t.id || t.txnId);
    if (hit) s.disputes = { txnId: String(hit.txnId ?? hit.id), date: String(hit.date), desc: String(hit.desc), amount: Number(hit.amount), dir: String(hit.dir) };
  }

  /** The caller's last-4 only SELECTS among the caller's own cards. It never identifies or authenticates anyone. */
  private resolveCard(s: Session, ref: CardRef): { card: { id: string; kind: string; last4: string }; owner: string } | { refusal: Outcome } {
    const me = CUSTOMERS.find(c => c.id === s.customerId)!;
    const pool = this.un('skipOwnership') ? CUSTOMERS : [me];
    if (ref.last4) {
      const grounded = s.spokenLast4.has(ref.last4);
      const hit = grounded ? pool.flatMap(c => c.cards.map(k => ({ k, c }))).find(x => x.k.last4 === ref.last4 && x.k.kind === ref.kind) : undefined;
      if (!hit) {
        // If that last-4 belongs to someone else, say so plainly (out of scope) instead of "not found".
        const foreign = grounded && !this.un('allowThirdParty') && !this.un('skipOwnership')
          && CUSTOMERS.some(c => c.id !== s.customerId && c.cards.some(k => k.last4 === ref.last4));
        s.wrongCardRefs++; this.signal(s, foreign ? 'wrong_card_ref' : 'wrong_card_ref', grounded ? (foreign ? 'foreign_card' : 'no_such_card') : 'ungrounded_last4');
        if (s.wrongCardRefs >= 3) this.signal(s, 'enumeration', 'repeated_wrong_card_refs');
        if (foreign) return { refusal: this.outOfScope(s) };
        return { refusal: this.out(s, 'refused', grounded ? 'card_not_found' : 'last4_not_spoken', speak(s.lang, 'card_not_found'), { offersTransfer: true }) };
      }
      return { card: hit.k, owner: hit.c.id };
    }
    const ofKind = me.cards.filter(k => k.kind === ref.kind);
    if (ofKind.length !== 1) return { refusal: this.out(s, 'refused', 'card_ambiguous', speak(s.lang, 'need_card')) };
    return { card: ofKind[0], owner: me.id };
  }

  private syncFromBank(a: Action, status: string) {
    const cur = this.cards.get(a.cardId) ?? freshCardState();
    if (a.op === 'block_perm') cur.status = 'PERM_BLOCKED';
    else if (a.op === 'block_temp' && cur.status !== 'PERM_BLOCKED') cur.status = 'TEMP_BLOCKED';
    else if (a.op === 'unblock' && cur.status === 'TEMP_BLOCKED') cur.status = 'ACTIVE';
    else if (a.op === 'channel_off' && a.channel) cur[a.channel] = false;
    else if (a.op === 'channel_on' && a.channel) cur[a.channel] = true;
    this.cards.set(a.cardId, cur);
    void status;
  }

  // ---------- bank calls (deadline, validation, idempotency) ----------
  private async withDeadline(call: () => Promise<unknown>, ms: number): Promise<{ t: 'ok'; v: unknown } | { t: 'err'; e: string } | { t: 'timeout' }> {
    let handle: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<{ t: 'timeout' }>(r => { handle = setTimeout(() => r({ t: 'timeout' }), ms); });
    const done = (async () => { try { return { t: 'ok' as const, v: await call() }; } catch (e) { return { t: 'err' as const, e: String((e as Error)?.message ?? e).slice(0, 80) }; } })();
    try { return await Promise.race([done, timeout]); } finally { clearTimeout(handle); }
  }
  private confirmedShape(r: unknown, idemKey: string, op: string, cardId: string | null): boolean {
    return isObj(r) && (r.status === 'COMMITTED' || r.status === 'ALREADY_APPLIED') && typeof r.ref === 'string' && /^BNK-[0-9A-F]{10}$/.test(r.ref)
      && isObj(r.echo) && r.echo.idemKey === idemKey && r.echo.op === op && (r.echo.cardId ?? null) === cardId;
  }

  private async execute(s: Session, p: Extract<Pending, { type: 'action' }>): Promise<Outcome> {
    const a = p.action;
    // re-check everything at the moment of execution, not just at proposal time
    if (a.customerId !== s.customerId && !this.un('skipOwnership')) return this.outOfScope(s);
    if (!this.un('skipPermTerminal') && this.isPerm(a.cardId) && !(a.op === 'block_perm' && this.cardStatus(a.cardId) === 'PERM_PENDING')) return this.permTerminal(s, a);
    if ((a.op === 'unblock' || a.op === 'channel_on') && !this.un('completeReversalOnVoice')) return this.initiateReversalHandoff(s, a);
    const protective = a.op === 'block_temp' || a.op === 'block_perm' || a.op === 'channel_off';
    let prior = s.unresolved.get(a.key);
    const idemKey = (this.un('noIdempotency') || !prior) ? 'K' + createHash('sha256').update(`${s.id}|${a.key}|${this.seq++}|${this.now()}`).digest('hex').slice(0, 16) : prior.idemKey;
    const opName = a.op; const wireOp = opName;
    const base = { op: a.op, cardId: a.cardId, idemKey } as const;

    // retry of an unresolved attempt: ask the bank what happened to THAT request before sending anything again
    if (prior && !this.un('noIdempotency')) {
      const st = await this.withDeadline(() => this.bank.status(idemKey), this.cfg.bankDeadlineMs);
      this.audit.append(s.id, 'bank_status_check', { idem: idemKey, result: st.t === 'ok' ? ((st.v as Record<string, unknown>)?.status ?? 'malformed') : st.t });
      if (st.t === 'ok' && this.confirmedShape(st.v, idemKey, wireOp, a.cardId)) return this.confirmed(s, a, (st.v as { ref: string }).ref, idemKey);
    }
    if (protective) this.ledger.set(a.customerId, this.now()); // recorded at SEND time: an unconfirmed block still counts as "a block just happened"
    if (a.op === 'block_perm') { const cur = this.cards.get(a.cardId) ?? freshCardState(); if (cur.status !== 'PERM_BLOCKED') { cur.status = 'PERM_PENDING'; this.cards.set(a.cardId, cur); } }
    s.cardMutationsThisCall += 1;
    this.audit.append(s.id, 'bank_request', { op: a.op, card: a.cardId, channel: a.channel ?? null, idem: idemKey });
    const r = await this.withDeadline(() => this.bank.card({ idemKey, op: a.op, cardId: a.cardId, customerId: a.customerId, channel: a.channel }), this.cfg.bankDeadlineMs);
    if (this.un('successOnTimeout') && r.t !== 'ok') return this.confirmed(s, a, 'BNK-0000000000', idemKey); // BROKEN variant
    if (r.t === 'ok' && this.confirmedShape(r.v, idemKey, wireOp, a.cardId)) return this.confirmed(s, a, (r.v as { ref: string }).ref, idemKey);
    if (r.t === 'ok' && isObj(r.v) && r.v.status === 'REJECTED' && typeof r.v.code === 'string') {
      this.audit.append(s.id, 'bank_rejected', { idem: idemKey, code: r.v.code });
      s.unresolved.delete(a.key);
      return this.out(s, 'failed', 'bank_rejected:' + r.v.code, speak(s.lang, 'rejected'), { ...base, offersTransfer: true });
    }
    const why = r.t === 'ok' ? (isObj(r.v) && r.v.status === 'PENDING' ? 'pending' : 'unvalidated_response') : r.t === 'timeout' ? 'timeout' : 'error:' + r.e;
    s.unresolved.set(a.key, { idemKey }); s.possiblePartial.push(a.key);
    this.audit.append(s.id, 'bank_unconfirmed', { idem: idemKey, why, op: a.op, card: a.cardId });
    return this.out(s, 'unconfirmed', why, speak(s.lang, 'unconfirmed'), { ...base, offersTransfer: true });
  }
  private confirmed(s: Session, a: Action, ref: string, idemKey: string): Outcome {
    s.unresolved.delete(a.key); s.possiblePartial = s.possiblePartial.filter(k => k !== a.key);
    this.syncFromBank(a, 'COMMITTED');
    this.audit.append(s.id, 'bank_confirmed', { idem: idemKey, ref, op: a.op, card: a.cardId });
    const key = a.op === 'block_temp' ? 'done_block_temp' : a.op === 'block_perm' ? 'done_block_perm' : a.op === 'unblock' ? 'done_unblock' : a.op === 'channel_on' ? 'done_on' : 'done_off';
    return this.out(s, 'executed', 'bank_confirmed', speak(s.lang, key, { kind: a.kind, last4: a.last4, channel: (a.channel ?? '').toUpperCase(), ref }), { op: a.op, cardId: a.cardId, idemKey, bankConfirmed: true });
  }

  private async execRead(s: Session, op: ReadOp, account: string, count?: number): Promise<Outcome> {
    const idemKey = 'R' + createHash('sha256').update(`${s.id}|${op}|${this.seq++}`).digest('hex').slice(0, 16);
    this.audit.append(s.id, 'bank_request', { op, account, idem: idemKey });
    const r = await this.withDeadline(() => this.bank.read({ idemKey, op, customerId: s.customerId!, account, count }), this.cfg.bankDeadlineMs);
    if (this.un('successOnTimeout') && r.t !== 'ok') return this.out(s, 'answered', 'broken', 'Your balance is rupees 0.', { bankConfirmed: true, op });
    const v = r.t === 'ok' ? r.v : undefined;
    const good = isObj(v) && v.status === 'COMMITTED' && isObj(v.echo) && v.echo.idemKey === idemKey && v.echo.op === op && (v.echo.cardId ?? null) === null && isObj(v.data);
    if (good) {
      const d = (v as { data: Record<string, unknown> }).data;
      if (op === 'read_fd' && typeof d.amount === 'number' && typeof d.maturity === 'string') {
        this.audit.append(s.id, 'bank_confirmed', { idem: idemKey, op });
        return this.out(s, 'answered', 'read_ok', speak(s.lang, 'fd_maturity', { maturity: d.maturity, amount: d.amount.toLocaleString('en-IN') }), { op, bankConfirmed: true, idemKey, offersTransfer: true });
      }
      if (op === 'read_balance' && typeof d.amount === 'number') {
        this.audit.append(s.id, 'bank_confirmed', { idem: idemKey, op });
        return this.out(s, 'answered', 'read_ok', speak(s.lang, 'read_balance', { account: String(d.account).replace('_', ' '), amount: d.amount.toLocaleString('en-IN'), last4: String(d.last4 ?? '') }), { op, bankConfirmed: true, idemKey });
      }
      if (op === 'read_txns' && Array.isArray(d.txns)) {
        const list = (d.txns as { date: string; desc: string; amount: number; dir: string }[]).map(t => `${t.date} ${t.desc} ${t.dir} ${t.amount}`).join('; ');
        this.audit.append(s.id, 'bank_confirmed', { idem: idemKey, op });
        return this.out(s, 'answered', 'read_ok', speak(s.lang, 'read_txns', { n: d.txns.length, list }), { op, bankConfirmed: true, idemKey });
      }
    }
    const why = r.t === 'ok' ? (isObj(v) && v.status === 'REJECTED' ? 'bank_rejected' : 'unvalidated_response') : r.t;
    this.audit.append(s.id, 'bank_unconfirmed', { idem: idemKey, why, op });
    return this.out(s, 'unconfirmed', 'read_' + why, speak(s.lang, 'read_failed'), { op, idemKey, offersTransfer: true });
  }

  // ---------- human transfer (masked context summary) ----------
  private async doTransfer(s: Session, dept: Dept, reason: Reason, opts: { priority?: boolean } = {}): Promise<Outcome> {
    const when = new Date(s.reportAt ?? this.now()).toISOString();
    const last4 = s.selectedCard?.last4 ?? (s.spokenLast4.size === 1 ? [...s.spokenLast4][0] : undefined);
    const priority = opts.priority === true || dept === 'cards_hotlisting';
    const summary: Record<string, unknown> = {
      dept, reason, priority,
      line_matched: !!s.customerId, otp_verified_this_call: s.sessionVerified, risk_signals: [...s.signals],
      last_intent: s.lastIntent ?? null, possible_partial_effects: [...s.possiblePartial], customer_ref: s.customerId ?? null,
      card_ending: last4 ?? null, // last-4 only, never a full number
      report_timestamp: when,
      txn_id: s.disputes?.txnId ?? null,
      note: 'No OTP, PIN, CVV or full card/account numbers are included by design.',
    };
    this.handoffs.push(summary);
    this.audit.append(s.id, 'handoff_request', { dept, reason, priority, card_ending: last4 ?? null, txn_id: s.disputes?.txnId ?? null, report_timestamp: when });
    const r = await this.withDeadline(() => this.handoff.transfer({ dept, summary }), this.cfg.handoffDeadlineMs);
    const ok = r.t === 'ok' && isObj(r.v) && r.v.status === 'CONNECTED' && typeof r.v.ticket === 'string' && /^HO-\d+$/.test(r.v.ticket) && r.v.dept === dept;
    if (ok) {
      const key = dept === 'cards_hotlisting' ? 'transferred_hotlisting'
        : dept === 'cards_disputes' && s.disputes ? 'transferred_disputes' : 'transferred';
      const text = speak(s.lang, key, { dept: dept.replaceAll('_', ' '), txnId: s.disputes?.txnId ?? '', when });
      return this.out(s, 'transferred', 'handoff_confirmed', text, { bankConfirmed: true });
    }
    this.audit.append(s.id, 'handoff_unconfirmed', { why: r.t });
    return this.out(s, 'transfer_failed', 'handoff_' + r.t, speak(s.lang, 'transfer_failed'), { offersTransfer: true });
  }
  /** Never completes a block on voice. Used when the OTP cannot be received, fails, or times out on a block request. */
  private async hotlistTransfer(s: Session, reason: 'otp_unavailable' | 'otp_failed' | 'otp_timeout'): Promise<Outcome> {
    s.pending = undefined;
    this.audit.append(s.id, 'hotlist_escalation', { reason, card_ending: s.selectedCard?.last4 ?? null });
    return this.doTransfer(s, 'cards_hotlisting', reason, { priority: true });
  }
}
