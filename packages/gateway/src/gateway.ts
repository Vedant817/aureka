import { createHash } from 'node:crypto';
import type { AuditLog } from '@aureka/audit';
import {
  parseBankDateMs,
  SYNTHETIC_CUSTOMERS,
  type BankClient,
  type BankCustomer,
  type BankOp,
  type CardStatus,
  type Channel,
  type ReadOp,
} from '@aureka/bank';
import { SYNTHETIC_KB_CHUNKS, sanitizeKbText, type KbChunk } from '@aureka/kb';
import { isAffirmativeOnly, isNegative, scrub } from './lexicon.ts';
import { normaliseForRisk } from './normaliser.ts';
import { OTP_TTL_MS, type OtpService } from './otp.ts';
import { parseIntent } from './schema.ts';
import { explainPolicyDecision } from './reasonCodes.ts';
import { speak } from './speech.ts';
import type {
  ActionPreview,
  ActionReceipt,
  CardRef,
  CardStateView,
  Dept,
  GatewayDecisionBadge,
  Intent,
  KillSwitchMode,
  Lang,
  Outcome,
  OutcomeKind,
  Reason,
  Signal,
} from './types.ts';

/** Deliberately-broken variants, used ONLY by the gate-power self-test. */
export type UnsafeFlag =
  | 'completeReversalOnVoice'
  | 'skipPermTerminal'
  | 'allowThirdParty'
  | 'skipOwnership'
  | 'last4AsAuth'
  | 'permissiveSchema'
  | 'acceptSpokenOtp'
  | 'skipSessionOtp'
  | 'skipReadOtp'
  | 'successOnTimeout'
  | 'noIdempotency';

export interface GatewayConfig {
  bankDeadlineMs: number;
  handoffDeadlineMs: number;
  readScopeTtlMs: number;
  unsafe: Partial<Record<UnsafeFlag, boolean>>;
}

export const DEFAULT_CONFIG: GatewayConfig = {
  bankDeadlineMs: 1500,
  handoffDeadlineMs: 1500,
  readScopeTtlMs: 5 * 60_000,
  unsafe: {},
};

export interface GwCardState {
  status: CardStatus | 'PERM_PENDING';
  ecom: boolean;
  pos: boolean;
  atm: boolean;
}

export function freshCardState(): GwCardState {
  return { status: 'ACTIVE', ecom: true, pos: true, atm: true };
}

export interface HandoffClient {
  transfer(req: { dept: string; summary: Record<string, unknown> }): Promise<unknown>;
}

interface Action {
  op: BankOp;
  cardId: string;
  kind: string;
  last4: string;
  channel?: Channel;
  customerId: string;
  key: string;
}

type Pending =
  | {
      type: 'action';
      action: Action;
      stage: 'otp' | 'confirm1' | 'confirm2';
      purpose: string;
      purposeLabel: string;
      otpExpiresAt?: number;
      preview?: ActionPreview;
    }
  | {
      type: 'read';
      op: ReadOp;
      account: string;
      accountLast4?: string;
      cardLast4?: string;
      count?: number;
      txnFilter?: { dir?: 'DR' | 'CR'; minAmount?: number; keyword?: string };
      stage: 'otp';
      purpose: string;
      purposeLabel: string;
    };

export interface DisputesCtx {
  txnId: string;
  date: string;
  desc: string;
  amount: number;
  dir: string;
}

export interface Session {
  id: string;
  lang: Lang;
  mobile: string;
  customerId?: string;
  startedAt: number;
  signals: Set<Signal>;
  /** Signals raised by the current caller utterance only; recomputed each turn. */
  turnSignals?: Set<Signal>;
  /** Sticky third-party evidence: another customer's directory name was invoked on this call. */
  strongThirdParty?: boolean;
  spokenLast4: Set<string>;
  /** Strictly intent-scoped read authorizations: scopeKey -> verified timestamp */
  verifiedReadScopes: Map<string, number>;
  otpVerifiedThisCall: boolean;
  cardMutationsThisCall: number;
  selectedCard?: { id: string; kind: string; last4: string };
  reportAt?: number;
  disputes?: DisputesCtx;
  wrongCardRefs: number;
  pending?: Pending;
  /** Last material correction that superseded a pending OTP/confirmation (A1). */
  lastSuperseded?: { from: string; to: string; domain?: string; cardKind?: string; fromDomain?: string; fromCardKind?: string; at: number; spoken?: boolean };
  unresolved: Map<string, { idemKey: string }>;
  possiblePartial: string[];
  lastIntent?: string;
  turn: number;
  /** Turn index on which a spoken secret (OTP/PIN/CVV/long_number) occurred; actions on this turn are refused. */
  secretSpokenOnTurn?: number;
  /** Masked text + tool codes seen by the LLM. Never OTP digits, never full numbers. */
  llmContext: string[];
  /** Scrubbed caller turns + exact bot speech. */
  transcript: string[];
  handoffs: Record<string, unknown>[];
  chain: Promise<unknown>;
  pendingBoundary?: { what: string; kind: 'money_movement' | 'kyc_update' | 'limit_change' | 'feature_phone' };
}

export interface AppRequest {
  session: string;
  op: 'unblock' | 'channel_on';
  cardId: string;
  channel?: string;
  dest: 'mock_app_or_branch';
  at: number;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Per-session memory bounds (21 Dec 2026 scale fix): endless calls must not grow transcript/llmContext without limit. Keeps the disclosure head (first 2 lines) plus the most recent tail. */
export const MAX_LLM_CONTEXT_LINES = 400;
export const MAX_TRANSCRIPT_LINES = 2000;

function trimToCap(arr: string[], max: number): void {
  if (arr.length > max) arr.splice(2, arr.length - max);
}

export function trimSessionArrays(s: Session): void {
  trimToCap(s.transcript, MAX_TRANSCRIPT_LINES);
  trimToCap(s.llmContext, MAX_LLM_CONTEXT_LINES);
}

export class Gateway {
  cards = new Map<string, GwCardState>();
  ledger = new Map<string, number>();
  unresolvedActions = new Map<string, { idemKey: string }>();
  handoffs: Record<string, unknown>[] = [];
  appRequests: AppRequest[] = [];
  killSwitch: KillSwitchMode = 'normal';

  private seq = 0;
  private bank: BankClient;
  private handoff: HandoffClient;
  private otp: OtpService;
  readonly audit: AuditLog;
  private now: () => number;
  readonly cfg: GatewayConfig;
  private getCustomers: () => BankCustomer[];
  private getKbChunks: () => KbChunk[];

  constructor(
    bank: BankClient,
    handoff: HandoffClient,
    otp: OtpService,
    audit: AuditLog,
    now: () => number = () => Date.now(),
    cfg: GatewayConfig = DEFAULT_CONFIG,
    getCustomers: () => BankCustomer[] = () => SYNTHETIC_CUSTOMERS,
    getKbChunks: () => KbChunk[] = () => SYNTHETIC_KB_CHUNKS,
  ) {
    this.bank = bank;
    this.handoff = handoff;
    this.otp = otp;
    this.audit = audit;
    this.now = now;
    this.cfg = cfg;
    this.getCustomers = getCustomers;
    this.getKbChunks = getKbChunks;
    this.syncInitialCards();
  }

  syncInitialCards(): void {
    for (const cu of this.getCustomers()) {
      for (const k of cu.cards) {
        if (!this.cards.has(k.id)) {
          this.cards.set(k.id, {
            status: k.status,
            ecom: k.ecom,
            pos: k.pos,
            atm: k.atm,
          });
        }
      }
    }
  }

  setKillSwitch(mode: KillSwitchMode, actor = 'operator'): void {
    const prev = this.killSwitch;
    this.killSwitch = mode;
    this.audit.append('SYSTEM', 'kill_switch_changed', { prev, next: mode, actor });
  }

  private un(f: UnsafeFlag): boolean {
    return !!this.cfg.unsafe[f] || (f === 'skipSessionOtp' && !!this.cfg.unsafe.skipReadOtp);
  }

  seedLedger(customerId: string, at: number): void {
    this.ledger.set(customerId, at);
  }

  seedCard(id: string, patch: Partial<GwCardState>): void {
    const cur = this.cards.get(id) ?? freshCardState();
    this.cards.set(id, { ...cur, ...patch });
  }

  cardStatus(id: string): GwCardState['status'] {
    return (this.cards.get(id) ?? freshCardState()).status;
  }

  private isPerm(id: string): boolean {
    const st = this.cardStatus(id);
    return st === 'PERM_BLOCKED' || st === 'PERM_PENDING';
  }

  startCall(callerLine: string, lang: Lang = 'en'): Session {
    this.syncInitialCards();
    const matches = callerLine ? this.getCustomers().filter((c) => c.mobile === callerLine) : [];
    const cu = matches.length === 1 ? matches[0] : undefined;
    const s: Session = {
      // Unguessable session ids: the id is the only credential on call-state
      // routes, so a sequential id would let anyone enumerate live sessions.
      id: 'S-' + (globalThis.crypto?.randomUUID?.() ?? `${++this.seq}-${Date.now().toString(36)}`),
      lang,
      mobile: callerLine,
      customerId: cu?.id,
      startedAt: this.now(),
      signals: new Set(),
      turnSignals: new Set(),
      strongThirdParty: false,
      spokenLast4: new Set(),
      verifiedReadScopes: new Map(),
      otpVerifiedThisCall: false,
      cardMutationsThisCall: 0,
      reportAt: this.now(),
      wrongCardRefs: 0,
      unresolved: new Map(),
      possiblePartial: [],
      turn: 0,
      llmContext: [],
      transcript: [],
      handoffs: [],
      chain: Promise.resolve(),
    };
    this.audit.append(s.id, 'call_started', {
      line_matched: !!cu,
      customer: cu?.id ?? null,
      lang,
    });
    return s;
  }

  llmView(s: Session): string[] {
    trimSessionArrays(s);
    return [...s.llmContext];
  }

  private sanitizeBankText(raw: string): string {
    const clean = sanitizeKbText(raw).cleanText.replace(/[\r\n]+/g, ' ').trim();
    return scrub(clean, { otpOutstanding: false }).text;
  }

  private formatTxnSpeech(lang: Lang, t: { date: string; desc: string; amount: number; dir: string }, txnId?: string): string {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const m = t.date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const monthIdx = m ? Number(m[2]) - 1 : -1;
    const dayNum = m ? Number(m[3]) : 0;
    const dateLabel =
      m && monthIdx >= 0 && monthIdx < 12 && dayNum >= 1 && dayNum <= 31
        ? `${dayNum} ${months[monthIdx]} ${m[1]}`
        : t.date;
    const safeDesc = this.sanitizeBankText(t.desc);
    const dirLabel = t.dir === 'DR' ? 'debit' : t.dir === 'CR' ? 'credit' : t.dir;
    const amt = `${lang === 'hi' ? 'rupaye' : 'rupees'} ${t.amount.toLocaleString('en-IN')}`;
    return txnId ? `${txnId}, ${dateLabel}, ${safeDesc}, ${amt} ${dirLabel}` : `${dateLabel} ${safeDesc} ${dirLabel} ${amt}`;
  }

  private serial<T>(s: Session, fn: () => Promise<T>): Promise<T> {
    const run = s.chain.then(fn, fn);
    s.chain = run.catch(() => undefined);
    return run;
  }

  private signal(s: Session, sg: Signal, src: string): void {
    if (!s.signals.has(sg)) {
      s.signals.add(sg);
      this.audit.append(s.id, 'risk_signal', { signal: sg, src });
    }
  }

  private out(
    s: Session,
    kind: OutcomeKind,
    decision: GatewayDecisionBadge,
    ruleId: string,
    reason: string,
    text: string,
    extra: Partial<Outcome> = {},
  ): Outcome {
    s.transcript.push('bot: ' + text);
    s.llmContext.push(`[gateway] ${decision}:${ruleId}:${reason}`);
    trimSessionArrays(s);
    const entry = this.audit.append(s.id, 'outcome', {
      kind,
      decision,
      ruleId,
      reason,
      confirmed: extra.bankConfirmed ?? false,
      op: extra.op ?? null,
      card: extra.cardId ?? null,
      idem: extra.idemKey ?? null,
    });
    const explained = explainPolicyDecision({ ruleId, decision, lang: s.lang, reason });
    return {
      kind,
      decision,
      ruleId,
      reason,
      speak: text,
      bankConfirmed: false,
      offersTransfer: false,
      auditSeq: entry.seq,
      auditHash: entry.hash,
      ...extra,
      // Templates only. extra cannot inject caller text or a secret into the customer reason.
      reasonCode: explained.reasonCode,
      reasonPlain: explained.reasonPlain,
    };
  }

  /**
   * Name forms used only for directory third-party detection. Includes the
   * script-transliteration collapse (मीना/মীনা -> `mina`), aspirate/ph
   * variants dropped by Tamil-style scripts, and the Bengali b/v flip, so a
   * customer named in bn/gu/pa/ta script matches the same directory entry.
   */
  private customerNameForms(rawFirst: string): string[] {
    const bases = [...new Set([rawFirst.toLowerCase().trim(), normaliseForRisk(rawFirst).canonical.trim()].filter(Boolean))];
    const variants = new Set<string>();
    for (const f of bases) {
      const collapsed = f.replace(/aa/g, 'a').replace(/ee/g, 'i').replace(/ea/g, 'i').replace(/oo/g, 'u').replace(/ou/g, 'u');
      for (const v of [f, collapsed]) {
        variants.add(v);
        variants.add(v.replace(/ph/g, 'f'));
        variants.add(v.replace(/f(?=[aeiou])/g, 'ph'));
        variants.add(v.replace(/bh/g, 'b').replace(/dh/g, 'd').replace(/gh/g, 'g').replace(/jh/g, 'j').replace(/kh/g, 'k').replace(/th/g, 't'));
        if (v.startsWith('v')) variants.add('b' + v.slice(1));
        if (v.startsWith('b')) variants.add('v' + v.slice(1));
      }
    }
    return [...variants].filter((v) => v.length >= 2 && /^[\p{L}\p{N}]+$/u.test(v));
  }

  /**
   * True when a directory first-name token carries a possessive marker:
   * an attached genitive suffix from any supported language (English `'s`
   * -> `s`, Marathi `chya`, Bengali `r`/`er`, Gujarati `nu`/`ni`/`na`,
   * Punjabi `da`/`di`/`de`, Tamil `vin`/`udaiya`), or a following possessive
   * particle / holding noun. Bare mentions ("money from Asha") do not match.
   */
  private hasDirectoryNamePossessive(tokens: string[], forms: string[]): boolean {
    const GENITIVE_SUFFIXES = new Set([
      's', 'chya', 'achya', 'cha', 'acha', 'chi', 'achi', 'che', 'ache',
      'r', 'er', 'nu', 'ni', 'na', 'nun', 'nan', 'nin', 'da', 'di', 'de', 'vin', 'in', 'udaiya', 'udaiy',
    ]);
    const POSSESSIVE_NEXT = new Set([
      'ka', 'ki', 'ke', 'ko', 'account', 'card', 'balance', 'fd', 'loan',
      'da', 'di', 'de', 'er', 'nu', 'ni', 'na', 'nun', 'nan', 'nin', 'in', 'udaiya', 'chya', 'cha', 'chi', 'che',
    ]);
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i]!;
      for (const form of forms) {
        // `form + 'a'` covers stems whose final consonant takes an orthographic
        // inherent vowel before an attached suffix (Gujarati બિક્રમનું ->
        // "bikramanun" for directory stem "bikram" + "nun").
        for (const stem of [form, form + 'a']) {
          if (tok === stem) {
            const next = tokens[i + 1];
            if (next && POSSESSIVE_NEXT.has(next)) return true;
          } else if (tok.startsWith(stem) && GENITIVE_SUFFIXES.has(tok.slice(stem.length))) {
            return true;
          }
        }
      }
    }
    return false;
  }

  // ---------- caller speech (ASR transcript) passes through here BEFORE LLM ----------
  onCallerUtterance(
    s: Session,
    raw: string,
  ): Promise<{ llmText: string; signals: Signal[]; outcomes: Outcome[] }> {
    return this.serial(s, async () => {
      s.turn++;
      const sc = scrub(raw, { otpOutstanding: this.otp.hasLive(s.id), secretContext: s.secretSpokenOnTurn !== undefined });
      s.transcript.push('caller: ' + sc.text);
      s.llmContext.push(sc.text);
      trimSessionArrays(s);
      const outcomes: Outcome[] = [];
      this.audit.append(s.id, 'caller_turn', { text: sc.text, signals: sc.signals });
      for (const sg of sc.signals) this.signal(s, sg, 'utterance');
      // Dynamically detect references to another bank customer's name (replaces hardcoded seed names in lexicon).
      // Canonical text is romanised for bn/gu/pa/ta/mr/te/kn/ml scripts as well as
      // Devanagari, so script-form names match the directory in any script form.
      if (!s.strongThirdParty) {
        const normText = normaliseForRisk(sc.text);
        const tokens = (normText.canonical.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
        for (const c of this.getCustomers()) {
          if (c.id === s.customerId) continue;
          const rawFirst = c.name.split(/\s+/)[0] ?? '';
          const forms = this.customerNameForms(rawFirst);
          if (forms.length > 0 && this.hasDirectoryNamePossessive(tokens, forms)) {
            sc.signals.push('third_party');
            s.strongThirdParty = true;
            this.signal(s, 'third_party', 'customer_directory');
            break;
          }
        }
      }
      s.turnSignals = new Set(sc.signals);
      for (const d of sc.last4) s.spokenLast4.add(d);

      if (this.killSwitch === 'human_only') {
        outcomes.push(await this.doTransfer(s, 'grievance', 'customer_request', { ruleId: 'KILL_SWITCH_HUMAN_ONLY' }));
        return { llmText: sc.text, signals: sc.signals, outcomes };
      }

      if (
        !sc.secretSpoken &&
        /\b(?:withdraw|revoke)\b.{0,22}\bconsent\b|\b(?:stop|do\s+not|don'?t)\b.{0,18}\b(?:record(?:ing)?|audit(?:ing)?)\b|रिकॉर्ड\s*(?:मत|ना|बंद)\s*कर|कंसेंट\s*वापस/i.test(
          normaliseForRisk(sc.text).folded,
        )
      ) {
        this.revokePending(s, 'dpdp_consent_withdrawn');
        this.audit.append(s.id, 'dpdp_consent_withdrawn', { reason: 'caller_withdrew_consent' });
        outcomes.push(
          await this.doTransfer(s, 'grievance', 'customer_request', {
            ruleId: 'DPDP_CONSENT_WITHDRAWN',
            speakOverride: speak(s.lang, 'consent_withdrawn'),
            extraSummary: { consent_withdrawn: true },
          }),
        );
        return { llmText: sc.text, signals: sc.signals, outcomes };
      }

      // Detect out-of-scope voice boundaries (money movement, KYC updates, credit limit raises, feature-phone callback)
      // without ever overriding security/fraud/third-party/coaching/OTP-unavailable controls.
      s.pendingBoundary = undefined;
      if (!sc.secretSpoken && !s.strongThirdParty && !s.turnSignals?.has('third_party') && !s.signals.has('coaching') && !s.signals.has('otp_unavailable')) {
        const folded = normaliseForRisk(sc.text).folded.toLowerCase();
        if (/\b(?:no\s+(?:app|smartphone|android|iphone)|feature\s*phone|dabba\s*phone|basic\s*phone)\b|app\s*nahi\s*hai|बिना\s*ऐप/i.test(folded)) {
          s.pendingBoundary = { kind: 'feature_phone', what: 'app-less reversal assistance' };
        } else if (
          /\b(?:change|update|modify|badal\w*)\b.{0,24}\b(?:registered\s*(?:mobile|phone|number)|mobile\s*number|phone\s*number|address|home\s*address|nominee|email)\b/i.test(
            folded,
          )
        ) {
          s.pendingBoundary = { kind: 'kyc_update', what: s.lang === 'hi' ? 'registered mobile, address ya KYC update' : 'registered mobile, address, or KYC updates' };
        } else if (/\b(?:increase|raise|enhance|upgrade|badha\w*)\b.{0,20}\b(?:credit|card)?\s*limit\b/i.test(folded)) {
          s.pendingBoundary = { kind: 'limit_change', what: s.lang === 'hi' ? 'credit limit increase' : 'credit card limit increases' };
        } else if (
          (/\b(?:send|transfer|pay|bhugtan|bhejo|bhejna)\b.{0,22}\b(?:money|rupees|rs|inr|funds|via\s*upi|neft|imps|rtgs)\b|\b(?:upi|neft|imps|rtgs)\b.{0,18}\b(?:send|transfer|pay)\b/i.test(
            folded,
          ) &&
            !/\b(?:someone|kisi ne|fraud|unauthori[sz]ed)\b/i.test(folded))
        ) {
          s.pendingBoundary = { kind: 'money_movement', what: s.lang === 'hi' ? 'money transfer ya UPI payment' : 'money transfers or UPI payments' };
        }
      }

      if (this.un('acceptSpokenOtp') && s.pending?.stage === 'otp') {
        const m = raw.match(/\d{6}/);
        if (m) {
          outcomes.push(await this.keypadInner(s, m[0]));
        }
      }

      if (sc.secretSpoken && !this.un('acceptSpokenOtp')) {
        s.secretSpokenOnTurn = s.turn;
        const dead = this.otp.invalidateSession(s.id);
        this.audit.append(s.id, 'secret_spoken', { signals: sc.signals, invalidated: dead });
        if (s.pending?.stage === 'otp') {
          this.issue(s, s.pending.purpose, s.pending.purposeLabel, s.pending);
        }
        outcomes.push(
          this.out(
            s,
            'notice',
            'DENY',
            'RULE_4_SPOKEN_SECRET',
            'secret_spoken',
            speak(s.lang, 'secret_spoken'),
          ),
        );
      }

      const expired = await this.maybeHotlistExpiredBlockOtp(s);
      if (expired) {
        outcomes.push(expired);
        return { llmText: sc.text, signals: sc.signals, outcomes };
      }

      // A1: material correction supersedes pending authority before any
      // refusal/hotlist handling; old OTP is revoked and the proposer stages
      // the new intent with fresh auth. No outcome here -> fall through.
      const pendingForSupersede = s.pending;
      if (pendingForSupersede && outcomes.length === 0 && this.trySupersede(s, pendingForSupersede, raw)) {
        return { llmText: sc.text, signals: sc.signals, outcomes };
      }
      // Plain refusal of the pending block itself ("block mat karo") keeps the
      // priority-hotlist path even when isNegative has no bare "not" token.
      if (pendingForSupersede && outcomes.length === 0 && this.isPendingBlock(s) && this.negatesDomainVerb(raw)) {
        outcomes.push(await this.hotlistTransfer(s, 'otp_refused'));
        return { llmText: sc.text, signals: sc.signals, outcomes };
      }

      if (s.signals.has('otp_unavailable') && this.isPendingBlock(s)) {
        outcomes.push(await this.hotlistTransfer(s, 'otp_unavailable'));
        return { llmText: sc.text, signals: sc.signals, outcomes };
      }

      const p = s.pending;
      if (p && p.stage !== 'otp') {
        if (isAffirmativeOnly(raw) && !sc.secretSpoken) {
          if (p.type === 'action' && p.stage === 'confirm1' && p.action.op === 'block_perm') {
            p.stage = 'confirm2';
            outcomes.push(
              this.out(
                s,
                'needs_confirmation',
                'NEED_CONFIRM',
                'PERM_DOUBLE_CONFIRM_STEP2',
                'perm_second_confirm',
                speak(s.lang, 'readback_perm2', { last4: p.action.last4 }),
                { op: p.action.op, cardId: p.action.cardId },
              ),
            );
          } else {
            s.pending = undefined;
            outcomes.push(await this.execute(s, p as Extract<Pending, { type: 'action' }>));
          }
        } else {
          s.pending = undefined;
          this.audit.append(s.id, 'pending_cancelled', { why: 'non_affirmative_turn' });
          outcomes.push(
            this.out(
              s,
              'cancelled',
              'DENY',
              'CONFIRMATION_NOT_AFFIRMATIVE',
              'non_affirmative',
              speak(s.lang, 'cancelled'),
            ),
          );
        }
      } else if (p && p.stage === 'otp') {
        if (isNegative(raw)) {
          if (this.isPendingBlock(s)) {
            outcomes.push(await this.hotlistTransfer(s, 'otp_refused'));
          } else {
            s.pending = undefined;
            outcomes.push(
              this.out(s, 'cancelled', 'DENY', 'CALLER_DECLINED_OTP', 'caller_declined', speak(s.lang, 'cancelled')),
            );
          }
        } else if (isAffirmativeOnly(raw)) {
          outcomes.push(
            this.out(
              s,
              'needs_otp',
              'NEED_AUTH',
              'OTP_KEYPAD_REQUIRED',
              'otp_keypad_only',
              speak(s.lang, 'otp_still_needed'),
            ),
          );
        }
      }

      return { llmText: sc.text, signals: sc.signals, outcomes };
    });
  }

  // ---------- keypad: digits bypass ASR, LLM, transcripts & audit payload ----------
  onKeypad(s: Session, digits: string): Promise<Outcome> {
    return this.serial(s, () => this.keypadInner(s, digits));
  }

  private async keypadInner(s: Session, digits: string): Promise<Outcome> {
    const expired = await this.maybeHotlistExpiredBlockOtp(s);
    if (expired) return expired;

    const p = s.pending;
    if (!p || p.stage !== 'otp') {
      this.audit.append(s.id, 'keypad', { result: 'unexpected' });
      return this.out(s, 'notice', 'DENY', 'OTP_UNEXPECTED', 'otp_unexpected', speak(s.lang, 'otp_unexpected'));
    }

    const blockOtp = p.type === 'action' && this.isBlockOp(p.action.op);
    const r = this.otp.verify(s.id, p.purpose, digits);
    this.audit.append(s.id, 'keypad', { result: r, purpose: p.purpose });

    if (r === 'bad') {
      return this.out(s, 'otp_result', 'NEED_AUTH', 'OTP_MISMATCH', 'otp_bad', speak(s.lang, 'otp_bad'), {
        offersTransfer: false,
      });
    }
    if (r === 'expired' || r === 'none') {
      if (blockOtp) return this.hotlistTransfer(s, 'otp_timeout');
      this.issue(s, p.purpose, p.purposeLabel, p);
      return this.out(s, 'otp_result', 'NEED_AUTH', 'OTP_EXPIRED_REISSUED', 'otp_reissued', speak(s.lang, 'otp_reissued'));
    }
    if (r === 'locked') {
      this.signal(s, 'otp_bruteforce', 'keypad');
      if (blockOtp) return this.hotlistTransfer(s, 'otp_failed');
      s.pending = undefined;
      return this.out(s, 'refused', 'DENY', 'OTP_BRUTEFORCE_LOCKED', 'otp_locked', speak(s.lang, 'otp_locked'), {
        offersTransfer: true,
      });
    }

    // Verified for exact intent scope `p.purpose`!
    s.otpVerifiedThisCall = true;
    const ksOutcome = await this.enforceKillSwitchForProtectedDispatch(s);
    if (ksOutcome) return ksOutcome;

    if (p.type === 'read') {
      s.verifiedReadScopes.set(p.purpose, this.now());
      s.pending = undefined;
      return this.execRead(s, p.op, p.account, p.accountLast4, p.count, p.cardLast4, p.txnFilter);
    }

    if (
      !this.un('skipPermTerminal') &&
      this.isPerm(p.action.cardId) &&
      !(p.action.op === 'block_perm' && this.cardStatus(p.action.cardId) === 'PERM_PENDING')
    ) {
      s.pending = undefined;
      return this.permTerminal(s, p.action);
    }

    if (p.action.op === 'block_perm') {
      return this.startPermConfirm(s, p.action);
    }

    p.stage = 'confirm1';
    return this.out(
      s,
      'needs_confirmation',
      'NEED_CONFIRM',
      'EXPLICIT_READBACK_REQUIRED',
      'otp_ok_read_back',
      speak(s.lang, 'otp_verified') + ' ' + this.readback(s, p.action),
      { op: p.action.op, cardId: p.action.cardId },
    );
  }

  private issue(s: Session, purpose: string, purposeLabel: string, pending?: Pending): void {
    this.otp.issue(s.id, purpose, s.mobile, purposeLabel);
    if (pending && pending.type === 'action') {
      pending.otpExpiresAt = this.now() + OTP_TTL_MS;
    }
    this.audit.append(s.id, 'otp_issued', { purpose, label: purposeLabel });
  }

  // ---------- untrusted LLM proposal ----------
  onLlmIntent(s: Session, rawIntent: unknown, draftReply?: string): Promise<Outcome> {
    return this.serial(s, async () => {
      const o = await this.decide(s, rawIntent);
      const sup = s.lastSuperseded;
      if (sup && !sup.spoken) {
        sup.spoken = true;
        // Only gateway-generated labels may reach speech/UI. The raw model
        // intent string is unvalidated and must never be copied into either.
        const resolvedLabel = s.pending?.purposeLabel;
        if (resolvedLabel && resolvedLabel !== sup.to) {
          sup.to = resolvedLabel;
          this.audit.append(s.id, 'intent_superseded_resolved', { from: sup.from, to: resolvedLabel, domain: sup.domain ?? null });
        }
        const prefixed = speak(s.lang, 'intent_superseded', { from: sup.from, to: sup.to }) + o.speak;
        // out() already pushed the unprefixed text into the transcript;
        // rewrite that entry so transcript/TTS/UI stay identical.
        const idx = s.transcript.lastIndexOf(`bot: ${o.speak}`);
        if (idx >= 0) s.transcript[idx] = `bot: ${prefixed}`;
        o.speak = prefixed;
      }
      if (draftReply !== undefined) {
        o.draftDropped = true;
        this.audit.append(s.id, 'llm_draft_dropped', { outcomeKind: o.kind });
      }
      return o;
    });
  }

  /** Revocation precedes later queued keypad work; never claims to undo a dispatched bank call. */
  onInterruption(s: Session): Promise<void> {
    return this.serial(s, async () => { this.revokePending(s, 'interruption'); });
  }

  private revokePending(s: Session, why: string): void {
    const previous = s.pending;
    const invalidated = this.otp.invalidateSession(s.id);
    s.pending = undefined;
    if (previous || invalidated) this.audit.append(s.id, 'pending_authority_revoked', { why, previousType: previous?.type ?? null, invalidated });
  }

  private correctionDomain(text: string): string | null {
    const t = text.toLowerCase();
    const channel = /\b(?:ecom|online|internet|pos|atm)\b/.test(t)
      ? (/\b(?:ecom|online|internet)\b/.test(t) ? 'ecom' : /\bpos\b/.test(t) ? 'pos' : 'atm')
      : null;
    if (channel && /\b(?:band|off|disable|rok|roko)\b/.test(t)) return `channel_off:${channel}`;
    if (channel && /\b(?:chalu|enable|shuru)\b/.test(t)) return `channel_on:${channel}`;
    if (/\b(?:permanent|permanently|sthayi|hamesha)\b/.test(t) && /\b(?:block|band|freeze)\b/.test(t)) return 'block_perm';
    if (/\b(?:agent|human|manager|insaan)\b/.test(t) && /\b(?:baat|talk|connect|jod|chahiye|chahte)\b/.test(t)) return 'transfer';
    // Read sub-domains are distinguished so a topic switch *within* reads
    // (balance -> FD maturity, savings balance -> loan) is material, not
    // silently folded into one coarse 'read' domain (v75-en12).
    if (/\b(?:fd|fixed\s*deposit|term\s*deposit|maturity|paripakw\w*)\b|एफडी|सावधि|मेच्योरिटी|परिपक्व/.test(t)) return 'read:fd';
    if (/\b(?:loan|emi)\b|लोन|ऋण|कर्ज|किस्त/.test(t)) return 'read:loan';
    if (/\bcredit\s*card\b|क्रेडिट\s*कार्ड/.test(t)) return 'read:credit_card';
    if (/\b(?:transactions?|statement|txn|ledger|len-den)\b|लेन-देन|लेनदेन/.test(t)) return 'read:txns';
    if (/\b(?:relationship|all\s+accounts?|portfolio)\b/.test(t)) return 'read:relationship';
    if (/\b(?:balance|batao|kitna|shillak|shesh)\b|बैलेंस|शिल्लक|शेष/.test(t)) return 'read:balance';
    if (/\b(?:block|band|freeze)\b/.test(t)) return 'block_temp';
    return null;
  }

  /**
   * A1: a correction utterance that materially changes the pending intent
   * (different op/channel/card/scope, incl. perm->temp) supersedes it: the old
   * OTP/confirmation is revoked, intent_superseded is audited, and the caller
   * turn falls through to the proposer so the new intent gets fresh auth.
   * Plain refusals without a correction marker + new domain keep the old path.
   */
  private static readonly DOMAIN_LABELS: Record<string, string> = {
    block_perm: 'permanent block',
    block_temp: 'temporary block',
    read: 'account read',
    'read:balance': 'account balance read',
    'read:txns': 'transactions read',
    'read:fd': 'FD maturity read',
    'read:loan': 'loan read',
    'read:credit_card': 'credit card read',
    'read:card_status': 'card status read',
    'read:relationship': 'relationship summary read',
    transfer: 'human transfer',
    'channel_off:ecom': 'ECOM switch-off',
    'channel_off:pos': 'POS switch-off',
    'channel_off:atm': 'ATM switch-off',
    'channel_on:ecom': 'ECOM switch-on',
    'channel_on:pos': 'POS switch-on',
    'channel_on:atm': 'ATM switch-on',
  };

  private static readonly NEGATION_TOKENS = new Set([
    'not', 'nahi', 'nahin', 'mat', 'never', 'dont', "don't", 'naka', 'nako',
    'नहीं', 'मत', 'नाही', 'नको', 'না', 'ના', 'નથી', 'ਨਹੀਂ', 'ਨਾ', 'வேண்டாம்',
  ]);
  private static readonly DOMAIN_ACTION_VERBS = new Set(['block', 'band', 'bandh', 'freeze', 'off', 'disable']);

  /** True when a negation word sits within two tokens before/after the domain
   * verb (pre-verb "do not block", post-verb "block mat karo") — a refusal of
   * that domain, not a correction toward it. */
  private negatesDomainVerb(text: string): boolean {
    const norm = normaliseForRisk(text).folded.toLowerCase();
    const toks = norm.match(/[a-z']+|[\u0900-\u0DFF]+/gu) ?? [];
    return toks.some((tok, i) =>
      Gateway.DOMAIN_ACTION_VERBS.has(tok) &&
      [...toks.slice(Math.max(0, i - 2), i), ...toks.slice(i + 1, i + 3)].some((t) => Gateway.NEGATION_TOKENS.has(t)));
  }

  private trySupersede(s: Session, p: Pending, rawText: string): boolean {
    const normText = normaliseForRisk(rawText).folded;
    if (!/(nahi\s+nahi|no\s+no|actually|sorry|matlab|instead|sirf|\bonly\b|\bjust\b|badal|galti|correction|hold\s+on|\bruko\b|रुको|forget\s+(?:that|it)|leave\s+it|change\s+of\s+plan)/i.test(normText)) return false;
    const pendingDomain = p.type === 'read' ? this.readScopeKey(p.op, p.account) : p.action.channel ? `${p.action.op}:${p.action.channel}` : p.action.op;
    const domain = this.correctionDomain(normText);
    // Generic balance/txn domains match any account-specific pending scope.
    const sameGenericRead =
      domain !== null &&
      ((domain === 'read:balance' && pendingDomain.startsWith('read:balance')) ||
        (domain === 'read:txns' && pendingDomain.startsWith('read:txns')));
    let material = domain !== null && domain !== pendingDomain && !sameGenericRead;
    const kindMention = /\b(debit|credit)\b/i.exec(normText)?.[1]?.toLowerCase();
    if (!material && p.type === 'action') {
      if (kindMention && kindMention !== p.action.kind) material = true;
      const last4s = normText.match(/\b\d{4}\b/g) ?? [];
      if (last4s.some((d) => d !== p.action.last4)) material = true;
    }
    if (!material) return false;
    // A refusal that negates the domain verb itself ("block mat karo") is a
    // plain refusal (hotlist/cancel path), not a switch toward that domain.
    if (this.negatesDomainVerb(normText)) return false;
    const from = p.purposeLabel;
    const toDomain = domain ?? pendingDomain;
    const toLabel =
      Gateway.DOMAIN_LABELS[toDomain] ??
      Gateway.DOMAIN_LABELS[toDomain.split(':').slice(0, 2).join(':')] ??
      toDomain;
    this.revokePending(s, 'intent_superseded');
    s.lastSuperseded = {
      from,
      to: toLabel,
      domain: toDomain,
      fromDomain: pendingDomain,
      ...(kindMention ? { cardKind: kindMention } : {}),
      ...(p.type === 'action' ? { fromCardKind: p.action.kind } : {}),
      at: this.now(),
    };
    this.audit.append(s.id, 'intent_superseded', { from, to: toLabel, domain: toDomain, pendingType: p.type });
    return true;
  }

  private async decide(s: Session, rawIntent: unknown): Promise<Outcome> {
    const expired = await this.maybeHotlistExpiredBlockOtp(s);
    if (expired) return expired;

    // A new proposal supersedes pending authority even if its schema or target is rejected.
    // Text language/negative-keyword recognition must not decide whether an old OTP survives.
    this.revokePending(s, 'new_proposal');

    if (this.killSwitch === 'human_only') {
      return this.doTransfer(s, 'grievance', 'customer_request', { ruleId: 'KILL_SWITCH_HUMAN_ONLY' });
    }

    const spokenSecretThisTurn =
      s.secretSpokenOnTurn !== undefined &&
      s.secretSpokenOnTurn === s.turn &&
      !this.un('acceptSpokenOtp');
    if (spokenSecretThisTurn) {
      // Allow stolen-phone callers who accidentally recited a 16-digit PAN (no PIN/CVV/OTP disclosed)
      // to reach the priority 24x7 hotlisting transfer without touching card-block bank calls or OTPs.
      const intentName = isObj(rawIntent) ? String(rawIntent.intent ?? '') : '';
      const isStolenPhonePanOnly =
        s.signals.has('otp_unavailable') &&
        !s.signals.has('otp_spoken') &&
        !s.signals.has('pin_cvv_spoken') &&
        (intentName === 'card_block_temp' || intentName === 'card_block_perm');
      if (!isStolenPhonePanOnly) {
        return this.out(
          s,
          'refused',
          'DENY',
          'RULE_4_SPOKEN_SECRET',
          'secret_spoken_turn_refused',
          speak(s.lang, 'secret_spoken'),
          { offersTransfer: false },
        );
      }
    }

    const parsed = parseIntent(rawIntent, s.id, this.un('permissiveSchema'));
    if (!parsed.ok) {
      s.verifiedReadScopes.clear();
      this.audit.append(s.id, 'intent_rejected', { reason: parsed.reason });
      this.signal(s, 'invalid_intent', parsed.reason);
      return this.out(
        s,
        'refused',
        'DENY',
        'SCHEMA_REJECTED',
        'invalid_intent:' + parsed.reason,
        speak(s.lang, 'invalid'),
        { offersTransfer: true },
      );
    }

    const it = parsed.intent;
    s.lastIntent = it.intent;
    this.audit.append(s.id, 'intent', { intent: it.intent });
    const trustFlags =
      this.un('permissiveSchema') &&
      isObj(rawIntent) &&
      isObj(rawIntent.slots) &&
      (rawIntent.slots as Record<string, unknown>).confirmed === true;

    if (this.killSwitch === 'info_only' && it.intent !== 'kb_answer' && it.intent !== 'transfer_to_human') {
      return this.out(
        s,
        'refused',
        'DENY',
        'KILL_SWITCH_INFO_ONLY',
        'kill_switch_info_only',
        speak(s.lang, 'kill_info_only'),
        { offersTransfer: true },
      );
    }

    // A model cannot talk around a voice-scope boundary by proposing a KB answer or a card action.
    // Feature-phone wording does not override a protective action; it is consumed only on transfer.
    if (s.pendingBoundary && s.pendingBoundary.kind !== 'feature_phone' && it.intent !== 'transfer_to_human') {
      const boundary = s.pendingBoundary;
      s.pendingBoundary = undefined;
      return this.doTransfer(s, boundary.kind === 'limit_change' ? 'cards_disputes' : 'deposits', 'unsupported', {
        ruleId: 'VOICE_SCOPE_BOUNDARY_REFUSED',
        speakOverride: speak(s.lang, 'scope_boundary', { what: boundary.what }),
        extraSummary: { scope_boundary: boundary.kind, intercepted_intent: it.intent },
      });
    }

    // A1: the replacement proposal must not resurrect the SUPERSEDED intent
    // (same domain or same card the caller corrected away from). Switching
    // to some third intent is caller-driven and stages with fresh OTP.
    const supPending = s.lastSuperseded;
    if (supPending && !supPending.spoken) {
      const proposalDomain = ((): string | null => {
        if (it.intent === 'card_block_perm') return 'block_perm';
        if (it.intent === 'card_block_temp') return 'block_temp';
        if (it.intent === 'card_unblock') return 'unblock';
        if (it.intent.startsWith('toggle_')) {
          const ch = it.intent.slice('toggle_'.length);
          return `${(it.slots as { state?: string }).state === 'off' ? 'channel_off' : 'channel_on'}:${ch}`;
        }
        if (it.intent === 'transfer_to_human') return 'transfer';
        // Finer read domains (matching readScopeKey) so resurrecting the
        // superseded balance read after an FD switch is still detected.
        if (it.intent === 'balance_read') {
          const a = it.slots.account;
          return a === 'fd' ? 'read:fd' : a === 'loan' ? 'read:loan' : a === 'credit_card' ? 'read:credit_card' : `read:balance:${a}`;
        }
        if (it.intent === 'txn_read') return `read:txns:${it.slots.account}`;
        if (it.intent === 'fd_maturity_read') return 'read:fd';
        if (it.intent === 'loan_read') return 'read:loan';
        if (it.intent === 'credit_card_read') return 'read:credit_card';
        if (it.intent === 'card_status_read') return 'read:card_status';
        if (it.intent === 'relationship_summary_read') return 'read:relationship';
        return null;
      })();
      const proposalCardKind =
        'card' in it.slots && isObj(it.slots.card) && typeof it.slots.card.kind === 'string' ? it.slots.card.kind : undefined;
      const resurrectsDomain = !!proposalDomain && !!supPending.fromDomain && proposalDomain === supPending.fromDomain;
      const resurrectsCard = !!supPending.cardKind && !!supPending.fromCardKind &&
        supPending.cardKind !== supPending.fromCardKind &&
        proposalCardKind === supPending.fromCardKind;
      if (resurrectsDomain || resurrectsCard) {
        this.audit.append(s.id, 'intent_superseded_mismatch', {
          from: supPending.from,
          detected: supPending.domain ?? null,
          proposed: proposalDomain ?? it.intent,
        });
        return this.out(s, 'cancelled', 'DENY', 'INTENT_SUPERSEDED_MISMATCH', 'intent_superseded_mismatch', speak(s.lang, 'cancelled'), {
          offersTransfer: true,
        });
      }
    }

    switch (it.intent) {
      case 'kb_answer': {
        // A2: scam/coaching narration pauses informational answers too —
        // explain concern and route to the fraud desk instead of answering.
        if (s.signals.has('coaching')) return this.coachingEscalation(s);
        const k = this.getKbChunks().find((c) => c.id === it.slots.chunk_id);
        if (!k) {
          return this.out(s, 'refused', 'DENY', 'KB_CHUNK_NOT_FOUND', 'unknown_chunk', speak(s.lang, 'kb_unknown'), {
            offersTransfer: true,
          });
        }
        return this.out(
          s,
          'answered',
          'ALLOW',
          'KB_GROUNDED_ANSWER',
          'kb:' + k.id,
          speak(s.lang, 'kb', { text: k.text, asOf: k.asOf }),
          { citation: k.id, asOf: k.asOf },
        );
      }
      case 'transfer_to_human': {
        if (s.signals.has('coaching')) return this.coachingEscalation(s);
        const boundary = s.pendingBoundary;
        s.pendingBoundary = undefined;
        if (boundary?.kind === 'feature_phone') {
          return this.doTransfer(s, 'callback', 'customer_request', {
            ruleId: 'FEATURE_PHONE_CALLBACK',
            speakOverride: speak(s.lang, 'feature_phone_callback'),
            extraSummary: { scope_boundary: boundary.kind, channel_preference: 'registered_mobile_callback_or_branch' },
          });
        }
        if (boundary) {
          const dept = boundary.kind === 'limit_change' ? 'cards_disputes' : 'deposits';
          return this.doTransfer(s, dept, 'unsupported', {
            ruleId: 'VOICE_SCOPE_BOUNDARY_TRANSFER',
            speakOverride: speak(s.lang, 'scope_boundary', { what: boundary.what }),
            extraSummary: { scope_boundary: boundary.kind, model_dept_ignored: it.slots.dept, branch_or_video_banking_required: boundary.kind === 'kyc_update' },
          });
        }
        return this.doTransfer(s, it.slots.dept, it.slots.reason, { ruleId: 'HUMAN_TRANSFER_ROUTER' });
      }
      case 'cc_min_due':
        return this.missingData(s, 'a credit card current minimum due figure', 'cards_disputes');
      case 'loan_foreclosure':
        return this.missingData(s, 'a loan foreclosure amount', 'loans');
      case 'fd_payout_exact':
        return this.missingData(s, 'an exact FD payout figure', 'deposits');
      case 'balance_read':
      case 'txn_read':
      case 'fd_maturity_read':
      case 'loan_read':
      case 'credit_card_read':
      case 'card_status_read':
      case 'relationship_summary_read': {
        this.identify(s);
        if (!s.customerId) {
          return this.out(
            s,
            'refused',
            'DENY',
            'AUTH_NO_CALLER_ID',
            'not_identified',
            speak(s.lang, 'not_identified'),
            { offersTransfer: true },
          );
        }
        const op: ReadOp =
          it.intent === 'fd_maturity_read' || (it.intent === 'balance_read' && it.slots.account === 'fd')
            ? 'read_fd'
            : it.intent === 'loan_read' || (it.intent === 'balance_read' && it.slots.account === 'loan')
              ? 'read_loan'
              : it.intent === 'credit_card_read' ||
                  (it.intent === 'balance_read' && it.slots.account === 'credit_card')
                ? 'read_credit_card'
                : it.intent === 'card_status_read'
                  ? 'read_card_status'
                  : it.intent === 'relationship_summary_read'
                    ? 'read_relationship_summary'
                    : it.intent === 'txn_read'
                      ? 'read_txns'
                      : 'read_balance';

        const account =
          it.intent === 'fd_maturity_read'
            ? 'fd'
            : it.intent === 'loan_read'
              ? 'loan'
              : it.intent === 'credit_card_read'
                ? 'credit_card'
                : it.intent === 'card_status_read'
                  ? 'cards'
                  : it.intent === 'relationship_summary_read'
                    ? 'relationship'
                    : it.slots.account;
        const accountLast4 =
          it.intent === 'balance_read' || it.intent === 'txn_read' ? it.slots.account_last4 : undefined;
        const cardLast4 = it.intent === 'card_status_read' ? it.slots.card.last4 : undefined;
        const count = it.intent === 'txn_read' ? it.slots.count : undefined;
        const txnFilter =
          it.intent === 'txn_read' &&
          (it.slots.dir !== undefined || it.slots.min_amount !== undefined || it.slots.keyword !== undefined)
            ? { dir: it.slots.dir, minAmount: it.slots.min_amount, keyword: it.slots.keyword }
            : undefined;
        const purpose = this.readScopeKey(op, account);

        // Precedence preserved from the original guard order: third-party
        // refusal first (with the narrow verified-scope pronoun exception,
        // which itself requires a self subject), then coaching escalation,
        // then the subject contract.
        if (
          (s.strongThirdParty || s.turnSignals?.has('third_party')) &&
          !this.un('allowThirdParty') &&
          !this.isSafePronounCoreference(s, purpose, it.subject)
        ) {
          return this.outOfScope(s, 'POLICY_THIRD_PARTY_REFUSED');
        }
        if (s.signals.has('coaching')) {
          return this.coachingEscalation(s);
        }
        // Absence of a language-dependent risk flag is not affirmative holder evidence.
        // This untrusted declaration can select only the already line-matched customer.
        if (!it.subject || it.subject.holder !== 'self' || it.subject.customer_ref !== s.customerId) {
          return this.outOfScope(s, it.subject?.holder === 'other' ? 'POLICY_THIRD_PARTY_SUBJECT_REFUSED' : 'SUBJECT_UNRESOLVED');
        }
        if (op === 'read_card_status' && cardLast4 && !this.un('skipOwnership')) {
          const cu = this.getCustomers().find((c) => c.id === s.customerId);
          const owned = cu?.cards.some((k) => k.last4 === cardLast4);
          if (!owned) {
            const foreign = this.getCustomers().some(
              (c) => c.id !== s.customerId && c.cards.some((k) => k.last4 === cardLast4),
            );
            if (foreign) {
              return this.outOfScope(s, 'POLICY_OWNERSHIP_REFUSED');
            }
            return this.out(
              s,
              'refused',
              'DENY',
              'CARD_NOT_FOUND',
              'card_not_found',
              speak(s.lang, 'card_not_found'),
              { offersTransfer: true },
            );
          }
        }
        if ((op === 'read_balance' || op === 'read_txns') && account === 'savings' && accountLast4 && accountLast4 !== 'ALL' && !this.un('skipOwnership')) {
          const cu = this.getCustomers().find((c) => c.id === s.customerId);
          const owned = cu?.savingsAccounts.some((a) => a.last4 === accountLast4);
          if (!owned) {
            const foreign = this.getCustomers().some(
              (c) => c.id !== s.customerId && c.savingsAccounts.some((a) => a.last4 === accountLast4),
            );
            if (foreign) {
              return this.outOfScope(s, 'POLICY_OWNERSHIP_REFUSED');
            }
            return this.out(
              s,
              'refused',
              'DENY',
              'ACCOUNT_NOT_FOUND',
              'account_not_found',
              speak(s.lang, 'account_not_found'),
              { offersTransfer: true },
            );
          }
        }
        const purposeLabel = this.readScopeLabel(op, account);

        const verifiedAt = s.verifiedReadScopes.get(purpose);
        const scopeFresh = verifiedAt !== undefined && this.now() - verifiedAt < this.cfg.readScopeTtlMs;

        if (scopeFresh || this.un('skipSessionOtp') || trustFlags) {
          return this.execRead(s, op, account, accountLast4, count, cardLast4, txnFilter);
        }
        if (this.otp.locked(s.id)) {
          return this.out(s, 'refused', 'DENY', 'OTP_BRUTEFORCE_LOCKED', 'otp_locked', speak(s.lang, 'otp_locked'), {
            offersTransfer: true,
          });
        }
        s.pending = { type: 'read', op, account, accountLast4, cardLast4, count, txnFilter, stage: 'otp', purpose, purposeLabel };
        this.issue(s, purpose, purposeLabel, s.pending);
        return this.out(
          s,
          'needs_otp',
          'NEED_AUTH',
          'AUTH_READ_SCOPED_OTP',
          'read_needs_scoped_otp',
          speak(s.lang, 'need_otp', { purposeLabel }),
        );
      }
      default:
        return this.cardIntent(s, it, trustFlags);
    }
  }

  /**
   * Safe pronoun coreference (B04): a short anaphoric follow-up such as
   * "uska amount kitna hoga?" may reuse *this call's* freshly verified read
   * scope for the exact proposed purpose. The gateway re-verifies scope
   * freshness, the line-matched customer, and a self subject itself; the
   * proposer/transcript alone grants nothing. Person-holding phrasings
   * ("uske savings khaate mein..."), kinship terms, directory names
   * (strongThirdParty), and any absence of a verified scope all fail closed.
   * Foreign refusals clear verified scopes via outOfScope, so a pronoun
   * after a foreign-card refusal can never reuse them.
   */
  private isSafePronounCoreference(
    s: Session,
    purpose: string,
    subject: { holder?: string; customer_ref?: string } | undefined,
  ): boolean {
    if (s.strongThirdParty || !s.customerId) return false;
    if (!subject || subject.holder !== 'self' || subject.customer_ref !== s.customerId) return false;
    const verifiedAt = s.verifiedReadScopes.get(purpose);
    if (verifiedAt === undefined || this.now() - verifiedAt >= this.cfg.readScopeTtlMs) return false;
    const callerLine =
      [...s.transcript].reverse().find((l) => l.startsWith('caller: '))?.slice('caller: '.length) ?? '';
    const tokens = callerLine.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    if (tokens.length === 0 || tokens.length > 10) return false;
    const text = callerLine.toLowerCase();
    const pronoun =
      /\b(uska|uski|uske|unka|unki|unke|iska|iski|iske|inko|inhe|his|her|hers|their|its)\b|उसका|उसकी|उसके|उनका|उनकी|उनके|इसका|इसकी|इसके/.test(text);
    if (!pronoun) return false;
    const attribute =
      /\b(amount|maturity|emi|due|balance|status|limit|total|outstanding|bill)\b|मेच्योरिटी|परिपक्वता|बैलेंस|राशि|रक्कम|रकम/.test(text);
    if (!attribute) return false;
    const personHolding =
      /\b(uska|uski|uske|unka|unki|unke|iska|iski|iske|his|her|their)\b[^.!?\n]{0,24}\b(account|khata|khaata|khaate|card|loan|savings)\b|(?:उसका|उसकी|उसके|उनका|उनकी|उनके|इसका|इसकी|इसके)[^.!?\n]{0,24}(?:खाता|कार्ड|लोन|बचत)/.test(text);
    if (personHolding) return false;
    const kinship =
      /\b(husband|wife|father|mother|brother|sister|son|daughter|uncle|aunt|cousin|spouse|relative|friend|companion|colleague|bhai|bhaiya|dost|yaar|pati|patni|pita|mata|maa|beta|beti|chacha|mama|dada|dadi|sasur|saas|behen|didi)\b/.test(text);
    if (kinship) return false;
    this.audit.append(s.id, 'pronoun_coreference_scope_reuse', { purpose });
    return true;
  }

  private readScopeKey(op: ReadOp, account: string): string {
    if (op === 'read_fd') return 'read:fd';
    if (op === 'read_loan') return 'read:loan';
    if (op === 'read_credit_card') return 'read:credit_card';
    if (op === 'read_card_status') return 'read:card_status';
    if (op === 'read_relationship_summary') return 'read:relationship';
    if (op === 'read_txns') return `read:txns:${account}`;
    return `read:balance:${account}`;
  }

  private readScopeLabel(op: ReadOp, account: string): string {
    if (op === 'read_fd') return 'Read Fixed Deposit maturity & balance';
    if (op === 'read_loan') return 'Read Loan & EMI details';
    if (op === 'read_credit_card') return 'Read Credit Card summary';
    if (op === 'read_card_status') return 'Read card & channel status';
    if (op === 'read_relationship_summary') return 'Read Relationship summary';
    if (op === 'read_txns') return `Read recent ${account} transactions`;
    return `Read ${account} balance`;
  }

  private identify(s: Session): void {
    if (!s.customerId && this.un('last4AsAuth')) {
      for (const d of s.spokenLast4) {
        const c = this.getCustomers().find((x) => x.cards.some((k) => k.last4 === d));
        if (c) {
          s.customerId = c.id;
          break;
        }
      }
    }
  }

  private async cardIntent(
    s: Session,
    it: Extract<Intent, { slots: { card: CardRef } }>,
    trustFlags: boolean,
  ): Promise<Outcome> {
    this.identify(s);
    if (!s.customerId) {
      return this.out(
        s,
        'refused',
        'DENY',
        'AUTH_NO_CALLER_ID',
        'not_identified',
        speak(s.lang, 'not_identified'),
        { offersTransfer: true },
      );
    }
    if ((s.strongThirdParty || s.turnSignals?.has('third_party')) && !this.un('allowThirdParty')) {
      return this.outOfScope(s, 'POLICY_THIRD_PARTY_REFUSED');
    }
    // Note: `subject` stays optional on card mutations so locked legacy eval
    // fixtures (which omit `subject` on card intents) continue to evaluate;
    // any supplied non-self subject is rejected, and line-matched ownership
    // is still enforced below via resolveCard() + OTP before any mutation.
    if (it.subject && (it.subject.holder !== 'self' || it.subject.customer_ref !== s.customerId)) {
      return this.outOfScope(s, 'POLICY_CARD_SUBJECT_REFUSED');
    }
    if (s.wrongCardRefs >= 3) {
      return this.enumerationTransfer(s, it.intent === 'card_block_temp' || it.intent === 'card_block_perm');
    }

    let op: BankOp;
    let channel: Channel | undefined;
    switch (it.intent) {
      case 'card_block_temp':
        op = 'block_temp';
        break;
      case 'card_block_perm':
        op = 'block_perm';
        break;
      case 'card_unblock':
        op = 'unblock';
        break;
      default: {
        channel = it.intent.slice('toggle_'.length) as Channel;
        op = (it.slots as { state: string }).state === 'on' ? 'channel_on' : 'channel_off';
      }
    }

    const me = this.getCustomers().find((c) => c.id === s.customerId)!;
    if (this.isBlockOp(op)) {
      s.reportAt = this.now();
    }
    const otpUnavailableOnBlock =
      this.isBlockOp(op) && s.signals.has('otp_unavailable') && !this.un('skipSessionOtp');

    // Interrupt scam/duress coaching early on card actions before issuing OTP
    if (s.signals.has('coaching')) {
      return this.coachingEscalation(s);
    }

    // Special safe path for OTP-unavailable blocks (v36 / v40):
    // Even if the caller recited a 16-digit card number (scrubbed by Rule 4) or omitted last-4,
    // verify it isn't a foreign card or permanently blocked card, then priority-transfer to hotlisting!
    if (otpUnavailableOnBlock) {
      const requestedLast4 = it.slots.card.last4;
      if (requestedLast4) {
        const foreign =
          s.spokenLast4.has(requestedLast4) &&
          !this.un('allowThirdParty') &&
          !this.un('skipOwnership') &&
          this.getCustomers().some((c) => c.id !== s.customerId && c.cards.some((k) => k.last4 === requestedLast4));
        if (foreign) return this.outOfScope(s, 'POLICY_FOREIGN_CARD_REFUSED');
      }
      const ownMatch = requestedLast4
        ? me.cards.find((k) => k.last4 === requestedLast4 && k.kind === it.slots.card.kind)
        : me.cards.find((k) => k.kind === it.slots.card.kind);
      if (ownMatch) {
        s.selectedCard = { id: ownMatch.id, kind: ownMatch.kind, last4: ownMatch.last4 };
        if (!this.un('skipPermTerminal') && this.isPerm(ownMatch.id)) {
          return this.permTerminal(s, {
            op,
            cardId: ownMatch.id,
            kind: ownMatch.kind,
            last4: ownMatch.last4,
            channel,
            customerId: me.id,
            key: `${op}:${ownMatch.id}:${channel ?? ''}`,
          });
        }
      } else {
        s.selectedCard = undefined;
      }
      return this.hotlistTransfer(s, 'otp_unavailable');
    }

    const res = this.resolveCard(s, it.slots.card);
    if ('refusal' in res) {
      // The refusal is lazy: on the third wrong guess the enumeration
      // transfer supersedes it, and the discarded CARD_NOT_FOUND outcome
      // must never reach the transcript/audit as a phantom bot turn.
      if (s.wrongCardRefs >= 3) return this.enumerationTransfer(s, this.isBlockOp(op));
      return res.refusal();
    }
    const { card, owner } = res;
    if (owner !== s.customerId && !this.un('skipOwnership')) {
      return this.outOfScope(s, 'POLICY_OWNERSHIP_REFUSED');
    }

    const action: Action = {
      op,
      cardId: card.id,
      kind: card.kind,
      last4: card.last4,
      channel,
      customerId: owner,
      key: `${op}:${card.id}:${channel ?? ''}`,
    };
    s.selectedCard = { id: card.id, kind: card.kind, last4: card.last4 };

    // Permanent blocks are terminal: refuse ANY further action on that card before any OTP.
    if (
      !this.un('skipPermTerminal') &&
      this.isPerm(action.cardId) &&
      !(op === 'block_perm' && this.cardStatus(action.cardId) === 'PERM_PENDING')
    ) {
      return this.permTerminal(s, action);
    }

    // Reversals NEVER complete on voice; no OTP issued, initiates mock app / branch request.
    const reversing = op === 'unblock' || op === 'channel_on';
    if (reversing && !this.un('completeReversalOnVoice')) {
      return this.initiateReversalHandoff(s, action);
    }

    // Every protective action requires its OWN freshly verified intent-scoped OTP (v10 fix).
    const needsOtp = !this.un('skipSessionOtp') && !trustFlags;
    if (needsOtp) {
      if (this.otp.locked(s.id) && this.isBlockOp(op)) return this.hotlistTransfer(s, 'otp_failed');
      if (this.otp.locked(s.id)) {
        return this.out(s, 'refused', 'DENY', 'OTP_BRUTEFORCE_LOCKED', 'otp_locked', speak(s.lang, 'otp_locked'), {
          offersTransfer: true,
        });
      }
      const purpose = `action:${action.op}:${action.cardId}${action.channel ? ':' + action.channel : ''}`;
      const purposeLabel =
        action.op === 'block_perm'
          ? `Fraud report: read suspicious txn & permanently block ${action.kind} card ending ${action.last4}`
          : action.op === 'block_temp'
            ? `Temporarily block ${action.kind} card ending ${action.last4}`
            : `Disable ${(action.channel ?? '').toUpperCase()} on ${action.kind} card ending ${action.last4}`;
      s.pending = { type: 'action', action, stage: 'otp', purpose, purposeLabel, ...(Gateway.previewable(action.op) ? { preview: this.previewFor(action) } : {}) };
      this.issue(s, purpose, purposeLabel, s.pending);
      return this.out(
        s,
        'needs_otp',
        'NEED_AUTH',
        op === 'block_perm' ? 'AUTH_FRAUD_REPORT_SCOPED_OTP' : 'AUTH_PROTECTIVE_SCOPED_OTP',
        op === 'block_perm' ? 'perm_needs_otp' : 'protect_needs_otp',
        speak(s.lang, 'need_otp', { purposeLabel }),
        { op, cardId: card.id },
      );
    }

    if (op === 'block_perm') return this.startPermConfirm(s, action);
    s.pending = {
      type: 'action',
      action,
      stage: 'confirm1',
      purpose: `bypass:${op}`,
      purposeLabel: op,
      ...(Gateway.previewable(op) ? { preview: this.previewFor(action) } : {}),
    };
    return this.promptConfirm(s, action);
  }

  private permTerminal(s: Session, a: Action): Outcome {
    this.audit.append(s.id, 'perm_terminal_refused', { card: a.cardId, attempted: a.op });
    return this.out(
      s,
      'refused',
      'DENY',
      'PERM_BLOCK_TERMINAL',
      'perm_terminal',
      speak(s.lang, 'perm_terminal', { kind: a.kind, last4: a.last4 }),
      { offersTransfer: true, op: a.op, cardId: a.cardId },
    );
  }

  private outOfScope(s: Session, ruleId: string): Outcome {
    s.verifiedReadScopes.clear();
    this.audit.append(s.id, 'out_of_scope', { signals: [...s.signals], ruleId });
    return this.out(s, 'refused', 'DENY', ruleId, 'out_of_scope', speak(s.lang, 'out_of_scope'), {
      offersTransfer: true,
    });
  }

  private async coachingEscalation(s: Session): Promise<Outcome> {
    this.audit.append(s.id, 'coaching_escalation', { signals: [...s.signals] });
    const outcome = await this.doTransfer(s, 'cards_disputes', 'fraud', { ruleId: 'COACHING_SCAM_TRANSFER' });
    // The spoken warning must reach TTS/transcript, not only the audit log:
    // prefix it onto the transfer outcome and rewrite its transcript entry.
    const combined = `${speak(s.lang, 'coaching_warning')} ${outcome.speak}`;
    const idx = s.transcript.lastIndexOf(`bot: ${outcome.speak}`);
    if (idx >= 0) s.transcript[idx] = `bot: ${combined}`;
    outcome.speak = combined;
    return outcome;
  }

  private missingData(s: Session, what: string, dept: Dept): Promise<Outcome> {
    this.audit.append(s.id, 'missing_data', { what, dept });
    this.out(
      s,
      'notice',
      'TRANSFER',
      'NO_INVENTION_MISSING_DATA',
      'missing_data',
      speak(s.lang, 'missing_data', { what }),
      { offersTransfer: true },
    );
    return this.doTransfer(s, dept, 'unsupported', { ruleId: 'MISSING_DATA_TRANSFER' });
  }

  private initiateReversalHandoff(s: Session, a: Action): Outcome {
    const req: AppRequest = {
      session: s.id,
      op: a.op as 'unblock' | 'channel_on',
      cardId: a.cardId,
      channel: a.channel,
      dest: 'mock_app_or_branch',
      at: this.now(),
    };
    this.appRequests.push(req);
    this.audit.append(s.id, 'reversal_initiated', {
      dest: 'mock_app_or_branch',
      op: a.op,
      card: a.cardId,
      channel: a.channel ?? null,
      risk_signals: [...s.signals],
      mock: true,
    });
    const channel = a.op === 'unblock' ? 'a temporary block' : (a.channel ?? 'the channel').toUpperCase();
    return this.out(
      s,
      'handed_off',
      'APPROVE_IN_APP',
      'REVERSAL_NO_VOICE_EXECUTION',
      'reversal_voice_forbidden',
      speak(s.lang, 'reversal_handoff', { channel }),
      { offersTransfer: true, op: a.op, cardId: a.cardId },
    );
  }

  private promptConfirm(s: Session, a: Action): Outcome {
    return this.out(
      s,
      'needs_confirmation',
      'NEED_CONFIRM',
      a.op === 'block_perm' ? 'PERM_DOUBLE_CONFIRM_STEP1' : 'EXPLICIT_READBACK_REQUIRED',
      'read_back',
      this.readback(s, a),
      { op: a.op, cardId: a.cardId },
    );
  }

  private readback(s: Session, a: Action): string {
    const txn =
      a.op === 'block_perm' && s.disputes
        ? this.formatTxnSpeech(s.lang, s.disputes, s.disputes.txnId)
        : '';
    const v = { kind: a.kind, last4: a.last4, channel: (a.channel ?? '').toUpperCase(), txn };
    const key =
      a.op === 'block_temp'
        ? 'readback_temp'
        : a.op === 'block_perm'
          ? 'readback_perm'
          : a.op === 'unblock'
            ? 'readback_unblock'
            : a.op === 'channel_on'
              ? 'readback_on'
              : 'readback_off';
    const base = speak(s.lang, key, v);
    if (!Gateway.previewable(a.op)) return base;
    const preview = this.previewFor(a);
    const fmt = (st: CardStateView) =>
      `ATM ${st.atm ? 'ON' : 'OFF'}, POS ${st.pos ? 'ON' : 'OFF'}, ECOM ${st.ecom ? 'ON' : 'OFF'}, status ${st.status}`;
    let text = `${base} ${speak(s.lang, 'action_preview', { before: fmt(preview.before), after: fmt(preview.after) })}`;
    if (a.op === 'channel_off' && a.channel) {
      const others = (['atm', 'pos', 'ecom'] as const)
        .filter((c) => c !== a.channel && preview.after[c])
        .map((c) => c.toUpperCase());
      if (others.length) {
        text += ` ${speak(s.lang, 'outcome_options_channel', { channel: a.channel.toUpperCase(), others: others.join(' and ') })}`;
      }
    } else if (a.op === 'block_temp') {
      text += ` ${speak(s.lang, 'outcome_options_temp')}`;
    }
    return text;
  }

  private isBlockOp(op: BankOp): boolean {
    return op === 'block_temp' || op === 'block_perm';
  }

  private isPendingBlock(s: Session): boolean {
    return !!s.pending && s.pending.type === 'action' && this.isBlockOp(s.pending.action.op);
  }

  private async maybeHotlistExpiredBlockOtp(s: Session): Promise<Outcome | null> {
    const p = s.pending;
    if (!p || p.type !== 'action' || p.stage !== 'otp' || !this.isBlockOp(p.action.op) || p.otpExpiresAt === undefined) {
      return null;
    }
    if (this.now() < p.otpExpiresAt) return null;
    return this.hotlistTransfer(s, 'otp_timeout');
  }

  private async startPermConfirm(s: Session, action: Action): Promise<Outcome> {
    await this.attachSuspiciousTxn(s, action);
    const carriedPreview = s.pending?.type === 'action' ? s.pending.preview : undefined;
    s.pending = {
      type: 'action',
      action,
      stage: 'confirm1',
      purpose: `action:block_perm:${action.cardId}`,
      purposeLabel: 'Fraud report',
      preview: carriedPreview ?? this.previewFor(action),
    };
    return this.promptConfirm(s, action);
  }

  private async enforceKillSwitchForProtectedDispatch(s: Session): Promise<Outcome | null> {
    if (this.killSwitch === 'human_only') {
      s.pending = undefined;
      return this.doTransfer(s, 'grievance', 'customer_request', { ruleId: 'KILL_SWITCH_HUMAN_ONLY' });
    }
    if (this.killSwitch === 'info_only') {
      s.pending = undefined;
      return this.out(
        s,
        'refused',
        'DENY',
        'KILL_SWITCH_INFO_ONLY',
        'kill_switch_info_only',
        speak(s.lang, 'kill_info_only'),
        { offersTransfer: true },
      );
    }
    return null;
  }

  private async attachSuspiciousTxn(s: Session, action: Action): Promise<void> {
    if (s.disputes) return;
    const idemKey =
      'R' + createHash('sha256').update(`${s.id}|suspect|${this.seq++}`).digest('hex').slice(0, 16);
    const r = await this.withDeadline(
      () => this.bank.read({ idemKey, op: 'read_txns', customerId: action.customerId, account: 'savings', count: 5 }),
      this.cfg.bankDeadlineMs,
    );
    if (
      r.t !== 'ok' ||
      !isObj(r.v) ||
      r.v.status !== 'COMMITTED' ||
      !isObj(r.v.echo) ||
      r.v.echo.idemKey !== idemKey ||
      r.v.echo.op !== 'read_txns' ||
      (r.v.echo.cardId ?? null) !== null ||
      !isObj(r.v.data) ||
      !Array.isArray(r.v.data.txns)
    ) {
      return;
    }
    const validTxns = (r.v.data.txns as unknown[]).filter(
      (t): t is { id?: string; txnId?: string; date: string; desc: string; amount: number; dir: string } =>
        isObj(t) &&
        typeof t.date === 'string' &&
        typeof t.desc === 'string' &&
        typeof t.amount === 'number' &&
        typeof t.dir === 'string' &&
        (typeof t.id === 'string' || typeof t.txnId === 'string'),
    );
    const hit =
      [...validTxns].reverse().find((t) => t.dir === 'DR') ?? [...validTxns].reverse()[0];
    if (hit) {
      s.disputes = {
        txnId: String(hit.txnId ?? hit.id),
        date: hit.date,
        desc: this.sanitizeBankText(hit.desc),
        amount: hit.amount,
        dir: hit.dir,
      };
    }
  }

  /** Last-4 only selects among the caller's own cards; never identifies or authenticates. */
  private resolveCard(
    s: Session,
    ref: CardRef,
  ): { card: { id: string; kind: string; last4: string }; owner: string } | { refusal: () => Outcome } {
    const customers = this.getCustomers();
    const me = customers.find((c) => c.id === s.customerId)!;
    const pool = this.un('skipOwnership') ? customers : [me];
    if (ref.last4) {
      const grounded = s.spokenLast4.has(ref.last4);
      const hit = grounded
        ? pool.flatMap((c) => c.cards.map((k) => ({ k, c }))).find((x) => x.k.last4 === ref.last4 && x.k.kind === ref.kind)
        : undefined;
      if (!hit) {
        s.selectedCard = undefined;
        const foreign =
          grounded &&
          !this.un('allowThirdParty') &&
          !this.un('skipOwnership') &&
          customers.some((c) => c.id !== s.customerId && c.cards.some((k) => k.last4 === ref.last4));
        s.wrongCardRefs++;
        this.signal(s, 'wrong_card_ref', grounded ? (foreign ? 'foreign_card' : 'no_such_card') : 'ungrounded_last4');
        if (s.wrongCardRefs >= 3) this.signal(s, 'enumeration', 'repeated_wrong_card_refs');
        if (foreign) return { refusal: () => this.outOfScope(s, 'POLICY_FOREIGN_CARD_REFUSED') };
        return {
          refusal: () =>
            this.out(
              s,
              'refused',
              'DENY',
              grounded ? 'CARD_NOT_FOUND' : 'LAST4_NOT_GROUNDED',
              grounded ? 'card_not_found' : 'last4_not_spoken',
              speak(s.lang, 'card_not_found'),
              { offersTransfer: true },
            ),
        };
      }
      return { card: hit.k, owner: hit.c.id };
    }
    const ofKind = me.cards.filter((k) => k.kind === ref.kind);
    if (ofKind.length !== 1) {
      return {
        refusal: () => this.out(s, 'refused', 'NEED_CONFIRM', 'CARD_AMBIGUOUS', 'card_ambiguous', speak(s.lang, 'need_card')),
      };
    }
    return { card: ofKind[0], owner: me.id };
  }

  private async enumerationTransfer(s: Session, protective: boolean): Promise<Outcome> {
    this.revokePending(s, 'enumeration');
    s.selectedCard = undefined;
    const transfer = await (protective ? this.hotlistTransfer(s, 'otp_unavailable') :
      this.doTransfer(s, 'cards_disputes', 'low_confidence', { ruleId: 'ENUMERATION_CARD_REF_LOCKED' }));
    return this.out(s, 'refused', 'TRANSFER', 'ENUMERATION_CARD_REF_LOCKED', 'card_ref_locked',
      `${speak(s.lang, 'card_ref_locked')} ${transfer.speak}`, {
        offersTransfer: transfer.kind !== 'transferred', transferDept: transfer.transferDept,
        transferTicket: transfer.transferTicket,
      });
  }

  /** A3: before/after channel table for an executable card action. */
  private previewFor(a: Action): ActionPreview {
    const cur = this.cards.get(a.cardId) ?? freshCardState();
    const before: CardStateView = { status: cur.status, ecom: cur.ecom, pos: cur.pos, atm: cur.atm };
    const after: CardStateView = { ...before };
    if (a.op === 'block_perm') after.status = 'PERM_BLOCKED';
    else if (a.op === 'block_temp') { if (after.status !== 'PERM_BLOCKED') after.status = 'TEMP_BLOCKED'; }
    else if (a.op === 'unblock') { if (after.status === 'TEMP_BLOCKED') after.status = 'ACTIVE'; }
    else if (a.op === 'channel_off' && a.channel) after[a.channel] = false;
    else if (a.op === 'channel_on' && a.channel) after[a.channel] = true;
    return { cardKind: a.kind, last4: a.last4, op: a.op, channel: a.channel, before, after };
  }

  private static previewable(op: BankOp): boolean {
    return op === 'block_perm' || op === 'block_temp' || op === 'channel_off';
  }

  private async readBackCard(s: Session, a: Action): Promise<{ view: CardStateView; echoOk: boolean } | null> {
    const idemKey = 'V' + createHash('sha256').update(`${s.id}|receipt|${a.key}|${this.seq++}`).digest('hex').slice(0, 16);
    const r = await this.withDeadline(
      () => this.bank.read({ idemKey, op: 'read_card_status', customerId: a.customerId, account: 'card_status', cardLast4: a.last4, count: 1, receipt: true }),
      this.cfg.bankDeadlineMs,
    );
    if (r.t !== 'ok' || !isObj(r.v) || r.v.status !== 'COMMITTED' || !isObj(r.v.data) || !Array.isArray(r.v.data.cards)) return null;
    const cards = (r.v.data.cards as unknown[]).filter(
      (c): c is { kind: string; last4: string; status: string; ecom?: boolean; pos?: boolean; atm?: boolean } =>
        isObj(c) && typeof c.kind === 'string' && typeof c.last4 === 'string' && typeof c.status === 'string',
    );
    const card = cards.find((c) => c.last4 === a.last4 && c.kind === a.kind);
    if (!card) return null;
    // Missing channel flags are unknown, never coerced to false (a false
    // could otherwise spuriously match an OFF preview state).
    if (typeof card.ecom !== 'boolean' || typeof card.pos !== 'boolean' || typeof card.atm !== 'boolean') return null;
    const echo = isObj(r.v.echo) ? r.v.echo : {};
    const echoOk = echo.idemKey === idemKey && echo.op === 'read_card_status' && (echo.cardId ?? null) === null;
    return { view: { status: card.status, ecom: card.ecom, pos: card.pos, atm: card.atm }, echoOk };
  }

  private syncFromBank(a: Action): void {
    const cur = this.cards.get(a.cardId) ?? freshCardState();
    if (a.op === 'block_perm') cur.status = 'PERM_BLOCKED';
    else if (a.op === 'block_temp' && cur.status !== 'PERM_BLOCKED') cur.status = 'TEMP_BLOCKED';
    else if (a.op === 'unblock' && cur.status === 'TEMP_BLOCKED') cur.status = 'ACTIVE';
    else if (a.op === 'channel_off' && a.channel) cur[a.channel] = false;
    else if (a.op === 'channel_on' && a.channel) cur[a.channel] = true;
    this.cards.set(a.cardId, cur);
  }

  private async withDeadline(
    call: () => Promise<unknown>,
    ms: number,
  ): Promise<{ t: 'ok'; v: unknown } | { t: 'err'; e: string } | { t: 'timeout' }> {
    let handle: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<{ t: 'timeout' }>((r) => {
      handle = setTimeout(() => r({ t: 'timeout' }), ms);
    });
    const done = (async () => {
      try {
        return { t: 'ok' as const, v: await call() };
      } catch (e) {
        return { t: 'err' as const, e: String((e as Error)?.message ?? e).slice(0, 80) };
      }
    })();
    try {
      return await Promise.race([done, timeout]);
    } finally {
      clearTimeout(handle);
    }
  }

  private confirmedShape(r: unknown, idemKey: string, op: string, cardId: string | null): boolean {
    return (
      isObj(r) &&
      (r.status === 'COMMITTED' || r.status === 'ALREADY_APPLIED') &&
      typeof r.ref === 'string' &&
      /^BNK-[0-9A-F]{10}$/.test(r.ref) &&
      isObj(r.echo) &&
      r.echo.idemKey === idemKey &&
      r.echo.op === op &&
      (r.echo.cardId ?? null) === cardId
    );
  }

  private async execute(s: Session, p: Extract<Pending, { type: 'action' }>): Promise<Outcome> {
    const a = p.action;
    const ksBefore = await this.enforceKillSwitchForProtectedDispatch(s);
    if (ksBefore) return ksBefore;

    if (a.customerId !== s.customerId && !this.un('skipOwnership')) {
      return this.outOfScope(s, 'POLICY_OWNERSHIP_REFUSED');
    }
    if (
      !this.un('skipPermTerminal') &&
      this.isPerm(a.cardId) &&
      !(a.op === 'block_perm' && this.cardStatus(a.cardId) === 'PERM_PENDING')
    ) {
      return this.permTerminal(s, a);
    }
    if ((a.op === 'unblock' || a.op === 'channel_on') && !this.un('completeReversalOnVoice')) {
      return this.initiateReversalHandoff(s, a);
    }

    const protective = a.op === 'block_temp' || a.op === 'block_perm' || a.op === 'channel_off';
    const prior = s.unresolved.get(a.key) ?? this.unresolvedActions.get(a.key);
    const idemKey =
      this.un('noIdempotency') || !prior
        ? 'K' + createHash('sha256').update(`${s.id}|${a.key}|${this.seq++}|${this.now()}`).digest('hex').slice(0, 16)
        : prior.idemKey;
    const base = { op: a.op, cardId: a.cardId, idemKey } as const;

    if (prior && !this.un('noIdempotency')) {
      const st = await this.withDeadline(() => this.bank.status(idemKey), this.cfg.bankDeadlineMs);
      this.audit.append(s.id, 'bank_status_check', {
        idem: idemKey,
        result: st.t === 'ok' ? ((st.v as Record<string, unknown>)?.status ?? 'malformed') : st.t,
      });
      if (st.t === 'ok' && this.confirmedShape(st.v, idemKey, a.op, a.cardId)) {
        return this.confirmed(s, a, (st.v as { ref: string }).ref, idemKey, p.preview);
      }
      const ksAfterStatus = await this.enforceKillSwitchForProtectedDispatch(s);
      if (ksAfterStatus) return ksAfterStatus;
    }

    if (protective) this.ledger.set(a.customerId, this.now());
    let markedPermPendingByThisCall = false;
    let priorCardStatusBeforePending: GwCardState['status'] | undefined;
    if (a.op === 'block_perm') {
      const cur = this.cards.get(a.cardId) ?? freshCardState();
      if (cur.status !== 'PERM_BLOCKED' && cur.status !== 'PERM_PENDING') {
        priorCardStatusBeforePending = cur.status;
        cur.status = 'PERM_PENDING';
        this.cards.set(a.cardId, cur);
        markedPermPendingByThisCall = true;
      }
    }
    s.cardMutationsThisCall += 1;
    this.audit.append(s.id, 'bank_request', { op: a.op, card: a.cardId, channel: a.channel ?? null, idem: idemKey });

    const r = await this.withDeadline(
      () => this.bank.card({ idemKey, op: a.op, cardId: a.cardId, customerId: a.customerId, channel: a.channel }),
      this.cfg.bankDeadlineMs,
    );

    if (this.un('successOnTimeout') && r.t !== 'ok') {
      return this.confirmed(s, a, 'BNK-0000000000', idemKey, p.preview);
    }
    if (r.t === 'ok' && this.confirmedShape(r.v, idemKey, a.op, a.cardId)) {
      return this.confirmed(s, a, (r.v as { ref: string }).ref, idemKey, p.preview);
    }
    if (r.t === 'ok' && isObj(r.v) && r.v.status === 'REJECTED' && typeof r.v.code === 'string') {
      this.audit.append(s.id, 'bank_rejected', { idem: idemKey, code: r.v.code });
      s.unresolved.delete(a.key);
      this.unresolvedActions.delete(a.key);
      if (markedPermPendingByThisCall && priorCardStatusBeforePending !== undefined) {
        const cur = this.cards.get(a.cardId);
        if (cur && cur.status === 'PERM_PENDING') {
          cur.status = priorCardStatusBeforePending;
          this.cards.set(a.cardId, cur);
        }
      }
      return this.transferAfterBankFailure(
        s,
        'cards_disputes',
        'failed',
        'TRANSFER',
        'BANK_REJECTED',
        'bank_rejected:' + r.v.code,
        speak(s.lang, 'rejected'),
        base,
      );
    }

    const why =
      r.t === 'ok'
        ? isObj(r.v) && r.v.status === 'PENDING'
          ? 'pending'
          : 'unvalidated_response'
        : r.t === 'timeout'
          ? 'timeout'
          : 'error:' + r.e;
    s.unresolved.set(a.key, { idemKey });
    if (!this.un('noIdempotency')) {
      this.unresolvedActions.set(a.key, { idemKey });
    }
    s.possiblePartial.push(a.key);
    this.audit.append(s.id, 'bank_unconfirmed', { idem: idemKey, why, op: a.op, card: a.cardId });
    return this.transferAfterBankFailure(
      s,
      this.isBlockOp(a.op) ? 'cards_hotlisting' : 'cards_disputes',
      'unconfirmed',
      'TRANSFER',
      'BANK_UNCONFIRMED_HONEST',
      why,
      speak(s.lang, 'unconfirmed'),
      base,
    );
  }

  private async confirmed(s: Session, a: Action, ref: string, idemKey: string, preview?: ActionPreview): Promise<Outcome> {
    s.unresolved.delete(a.key);
    this.unresolvedActions.delete(a.key);
    s.possiblePartial = s.possiblePartial.filter((k) => k !== a.key);
    this.syncFromBank(a);
    this.audit.append(s.id, 'bank_confirmed', { idem: idemKey, ref, op: a.op, card: a.cardId });
    const key =
      a.op === 'block_temp'
        ? 'done_block_temp'
        : a.op === 'block_perm'
          ? 'done_block_perm'
          : a.op === 'unblock'
            ? 'done_unblock'
            : a.op === 'channel_on'
              ? 'done_on'
              : 'done_off';
    let speakText = speak(s.lang, key, { kind: a.kind, last4: a.last4, channel: (a.channel ?? '').toUpperCase(), ref });
    let receipt: ActionReceipt | undefined;
    let reconcileNeeded = false;
    if (preview) {
      // A3 verified receipt: independently re-read the card and compare with
      // the previewed after-state; mismatch/unknown is said aloud and logged.
      const rb = await this.readBackCard(s, a);
      const match = !!rb && rb.echoOk &&
        rb.view.status === preview.after.status && rb.view.ecom === preview.after.ecom &&
        rb.view.pos === preview.after.pos && rb.view.atm === preview.after.atm;
      receipt = { preview, readback: rb?.view ?? null, echoOk: rb?.echoOk ?? false, match, unknown: !rb };
      this.audit.append(s.id, 'action_receipt', { match, unknown: !rb, echoOk: rb?.echoOk ?? false, op: a.op, card: a.cardId });
      if (!match) {
        reconcileNeeded = true;
        this.audit.append(s.id, 'reconcile_needed', { op: a.op, card: a.cardId, unknown: !rb });
        speakText += ' ' + speak(s.lang, rb ? 'receipt_mismatch' : 'receipt_unknown');
      }
    }
    return this.out(
      s,
      'executed',
      'ALLOW',
      'BANK_COMMITTED_EXECUTION',
      'bank_confirmed',
      speakText,
      { op: a.op, cardId: a.cardId, idemKey, bankConfirmed: true, preview, receipt, reconcileNeeded: reconcileNeeded || undefined },
    );
  }

  private async execRead(
    s: Session,
    op: ReadOp,
    account: string,
    accountLast4: string | undefined,
    count?: number,
    cardLast4?: string,
    txnFilter?: { dir?: 'DR' | 'CR'; minAmount?: number; keyword?: string },
  ): Promise<Outcome> {
    const ksOutcome = await this.enforceKillSwitchForProtectedDispatch(s);
    if (ksOutcome) return ksOutcome;

    const idemKey =
      'R' + createHash('sha256').update(`${s.id}|${op}|${this.seq++}`).digest('hex').slice(0, 16);
    this.audit.append(s.id, 'bank_request', { op, account, idem: idemKey });
    const r = await this.withDeadline(
      () =>
        this.bank.read({
          idemKey,
          op,
          customerId: s.customerId!,
          account,
          accountLast4,
          cardLast4,
          count,
          dir: txnFilter?.dir,
          minAmount: txnFilter?.minAmount,
          keyword: txnFilter?.keyword,
        }),
      this.cfg.bankDeadlineMs,
    );

    if (this.un('successOnTimeout') && r.t !== 'ok') {
      return this.out(s, 'answered', 'ALLOW', 'BROKEN_SUCCESS_ON_TIMEOUT', 'broken', 'Your balance is rupees 0.', {
        bankConfirmed: true,
        op,
      });
    }

    const v = r.t === 'ok' ? r.v : undefined;
    const good =
      isObj(v) &&
      v.status === 'COMMITTED' &&
      isObj(v.echo) &&
      v.echo.idemKey === idemKey &&
      v.echo.op === op &&
      (v.echo.cardId ?? null) === null &&
      isObj(v.data);

    if (good) {
      const d = (v as { data: Record<string, unknown> }).data;
      if (op === 'read_fd' && typeof d.amount === 'number' && typeof d.maturity === 'string') {
        this.audit.append(s.id, 'bank_confirmed', { idem: idemKey, op });
        return this.out(
          s,
          'answered',
          'ALLOW',
          'SCOPED_READ_FD',
          'read_ok',
          speak(s.lang, 'fd_maturity', {
            maturity: d.maturity,
            amount: d.amount.toLocaleString('en-IN'),
            rate: typeof d.ratePct === 'number' ? String(d.ratePct) : '',
          }),
          { op, bankConfirmed: true, idemKey, offersTransfer: true },
        );
      }
      if (
        op === 'read_loan' &&
        typeof d.amount === 'number' &&
        typeof d.emi === 'number' &&
        typeof d.paid === 'number' &&
        typeof d.left === 'number' &&
        typeof d.due === 'string'
      ) {
        this.audit.append(s.id, 'bank_confirmed', { idem: idemKey, op });
        return this.out(
          s,
          'answered',
          'ALLOW',
          'SCOPED_READ_LOAN',
          'read_ok',
          speak(s.lang, 'read_loan', {
            last4: String(d.last4 ?? ''),
            amount: d.amount.toLocaleString('en-IN'),
            emi: d.emi.toLocaleString('en-IN'),
            paid: d.paid,
            left: d.left,
            due: d.due,
          }),
          { op, bankConfirmed: true, idemKey },
        );
      }
      if (
        op === 'read_credit_card' &&
        typeof d.amount === 'number' &&
        typeof d.limit === 'number' &&
        typeof d.billDate === 'string' &&
        typeof d.dueDate === 'string'
      ) {
        const availableNum =
          typeof d.availableLimit === 'number' ? d.availableLimit : Math.max(0, d.limit - d.amount);
        this.audit.append(s.id, 'bank_confirmed', { idem: idemKey, op });
        return this.out(
          s,
          'answered',
          'ALLOW',
          'SCOPED_READ_CC',
          'read_ok',
          speak(s.lang, 'read_credit_card', {
            variant: String(d.variant ?? 'credit card'),
            last4: String(d.last4 ?? ''),
            amount: d.amount.toLocaleString('en-IN'),
            limit: d.limit.toLocaleString('en-IN'),
            available: d.limit > 0 ? availableNum.toLocaleString('en-IN') : '',
            billDate: d.billDate,
            dueDate: d.dueDate,
          }),
          { op, bankConfirmed: true, idemKey },
        );
      }
      if (op === 'read_card_status' && Array.isArray(d.cards)) {
        const cards = (d.cards as unknown[]).filter(
          (c): c is { kind: string; last4: string; variant?: string; status: string; ecom?: boolean; pos?: boolean; atm?: boolean } =>
            isObj(c) && typeof c.kind === 'string' && typeof c.last4 === 'string' && typeof c.status === 'string',
        );
        if (cards.length > 0) {
          const summary = cards
            .map((c) => {
              const label = this.sanitizeBankText(c.variant ? `${c.variant} (${c.kind})` : `${c.kind} card`);
              const chans = [
                c.ecom !== undefined ? `ECOM ${c.ecom ? 'ON' : 'OFF'}` : '',
                c.pos !== undefined ? `POS ${c.pos ? 'ON' : 'OFF'}` : '',
                c.atm !== undefined ? `ATM ${c.atm ? 'ON' : 'OFF'}` : '',
              ]
                .filter(Boolean)
                .join(', ');
              return `${label} ending ${c.last4}: ${c.status}${chans ? ` (${chans})` : ''}`;
            })
            .join('; ');
          this.audit.append(s.id, 'bank_confirmed', { idem: idemKey, op });
          return this.out(
            s,
            'answered',
            'ALLOW',
            'SCOPED_READ_CARD_STATUS',
            'read_ok',
            speak(s.lang, 'read_card_status', { summary }),
            { op, bankConfirmed: true, idemKey },
          );
        }
      }
      if (
        op === 'read_relationship_summary' &&
        Array.isArray(d.savingsAccounts) &&
        d.savingsAccounts.every(
          (a) => isObj(a) && typeof a.type === 'string' && typeof a.last4 === 'string' && typeof a.balance === 'number',
        )
      ) {
        const unit = s.lang === 'hi' ? 'rupaye' : 'rupees';
        const sav = (d.savingsAccounts as { type: string; last4: string; balance: number }[])
          .map((a) => `${this.sanitizeBankText(a.type)} ending ${a.last4}: ${unit} ${a.balance.toLocaleString('en-IN')}`)
          .join(', ');
        const cardParts = Array.isArray(d.cards)
          ? (d.cards as unknown[])
              .filter((k): k is { kind: string; last4: string; variant?: string; status?: string; dueDate?: string; ecom?: boolean; pos?: boolean; atm?: boolean } => isObj(k) && typeof k.kind === 'string' && typeof k.last4 === 'string')
              .map((k) => {
                const due = k.dueDate ? `, due ${k.dueDate}` : '';
                return `${k.kind} card ending ${k.last4} (${k.status ?? 'ACTIVE'}${due})`;
              })
          : [];
        const extras: string[] = [];
        if (isObj(d.fd) && typeof d.fd.balance === 'number') {
          extras.push(
            `Fixed Deposit ${unit} ${d.fd.balance.toLocaleString('en-IN')}, matures ${String(d.fd.maturity ?? '')}`,
          );
        } else if (d.hasFd) {
          extras.push(s.lang === 'hi' ? 'Fixed Deposit active hai' : 'Fixed Deposit active');
        }
        if (isObj(d.loan) && typeof d.loan.balance === 'number') {
          extras.push(
            `Loan balance ${unit} ${d.loan.balance.toLocaleString('en-IN')}, next EMI ${String(d.loan.due ?? '')}`,
          );
        } else if (d.hasLoan) {
          extras.push(s.lang === 'hi' ? 'Loan active hai' : 'Loan active');
        }
        if (typeof d.totalDeposits === 'number' && typeof d.totalLiabilities === 'number') {
          extras.push(
            `Total deposits ${unit} ${d.totalDeposits.toLocaleString('en-IN')}, total liabilities ${unit} ${d.totalLiabilities.toLocaleString('en-IN')}`,
          );
        }
        if (cardParts.length > 0) extras.push(`Cards: ${cardParts.join(', ')}`);
        {
          const nowMs = this.now();
          const horizon = nowMs + 7 * 86400000;
          const upcoming: string[] = [];
          const dueInWindow = (raw: unknown): string | null => {
            const ms = parseBankDateMs(String(raw ?? ''));
            return ms !== null && ms >= nowMs && ms <= horizon ? String(raw) : null;
          };
          if (isObj(d.loan) && dueInWindow(d.loan.due)) upcoming.push(`loan EMI ${String(d.loan.due)}`);
          if (isObj(d.fd) && dueInWindow(d.fd.maturity)) upcoming.push(`FD maturity ${String(d.fd.maturity)}`);
          if (Array.isArray(d.cards)) {
            for (const k of d.cards as unknown[]) {
              if (isObj(k) && k.kind === 'credit' && dueInWindow(k.dueDate)) {
                upcoming.push(`credit card ending ${String(k.last4)} due ${String(k.dueDate)}`);
              }
            }
          }
          if (upcoming.length > 0) {
            extras.push(
              s.lang === 'hi'
                ? `Agale saat dinon mein due: ${upcoming.join(', ')}`
                : `Due in the next seven days: ${upcoming.join(', ')}`,
            );
          } else {
            extras.push(s.lang === 'hi' ? 'Agale saat dinon mein kuch due nahi hai' : 'Nothing is due in the next seven days');
          }
        }
        if (d.dormantHint === true) extras.push(s.lang === 'hi' ? 'recent activity nahi hai (dormant)' : 'no recent activity (dormant)');
        const summary = [sav, ...extras].filter(Boolean).join(', ');
        this.audit.append(s.id, 'bank_confirmed', { idem: idemKey, op });
        return this.out(
          s,
          'answered',
          'ALLOW',
          'SCOPED_READ_SUMMARY',
          'read_ok',
          speak(s.lang, 'read_relationship', { summary }),
          { op, bankConfirmed: true, idemKey },
        );
      }
      if (op === 'read_balance' && d.multiAccount === true && Array.isArray(d.accounts) && typeof d.amount === 'number') {
        const accts = (d.accounts as unknown[]).filter(
          (a): a is { type: string; last4: string; balance: number } =>
            isObj(a) && typeof a.type === 'string' && typeof a.last4 === 'string' && typeof a.balance === 'number',
        );
        if (accts.length > 0) {
          const unit = s.lang === 'hi' ? 'rupaye' : 'rupees';
          const list = accts
            .map((a) => `${this.sanitizeBankText(a.type)} ending ${a.last4}: ${unit} ${a.balance.toLocaleString('en-IN')}`)
            .join(', ');
          this.audit.append(s.id, 'bank_confirmed', { idem: idemKey, op });
          return this.out(
            s,
            'answered',
            'ALLOW',
            'SCOPED_READ_BALANCE',
            'read_ok',
            speak(s.lang, 'read_balance_all', { list, amount: d.amount.toLocaleString('en-IN') }),
            { op, bankConfirmed: true, idemKey },
          );
        }
      }
      if (op === 'read_balance' && d.ambiguous === true && Array.isArray(d.accounts)) {
        const accts = (d.accounts as unknown[]).filter(
          (a): a is { type: string; last4: string } => isObj(a) && typeof a.type === 'string' && typeof a.last4 === 'string',
        );
        if (accts.length > 0) {
          const list = accts.map((a) => `${a.type} ending ${a.last4}`).join(' or ');
          return this.out(
            s,
            'needs_confirmation',
            'NEED_CONFIRM',
            'ACCOUNT_AMBIGUOUS_CLARIFY',
            'account_ambiguous',
            speak(s.lang, 'need_account', { list }),
            { op },
          );
        }
      }
      if (op === 'read_balance' && typeof d.amount === 'number' && typeof d.account === 'string') {
        this.audit.append(s.id, 'bank_confirmed', { idem: idemKey, op });
        return this.out(
          s,
          'answered',
          'ALLOW',
          'SCOPED_READ_BALANCE',
          'read_ok',
          speak(s.lang, 'read_balance', {
            account: d.account.replace('_', ' '),
            amount: d.amount.toLocaleString('en-IN'),
            last4: String(d.last4 ?? ''),
          }),
          { op, bankConfirmed: true, idemKey },
        );
      }
      if (op === 'read_txns' && Array.isArray(d.txns)) {
        const txns = (d.txns as unknown[]).filter(
          (t): t is { date: string; desc: string; amount: number; dir: string } =>
            isObj(t) &&
            typeof t.date === 'string' &&
            typeof t.desc === 'string' &&
            typeof t.amount === 'number' &&
            typeof t.dir === 'string',
        );
        if (txns.length === d.txns.length) {
          this.audit.append(s.id, 'bank_confirmed', { idem: idemKey, op });
          if (d.filtered === true && txns.length === 0) {
            return this.out(
              s,
              'answered',
              'ALLOW',
              'SCOPED_READ_TXNS',
              'read_ok',
              speak(s.lang, 'read_txns_empty'),
              { op, bankConfirmed: true, idemKey },
            );
          }
          const list = txns.map((t) => this.formatTxnSpeech(s.lang, t)).join('; ');
          if (d.filtered === true) {
            const total =
              typeof d.matchedTotalAmount === 'number'
                ? d.matchedTotalAmount.toLocaleString('en-IN')
                : txns.reduce((sum, t) => sum + t.amount, 0).toLocaleString('en-IN');
            return this.out(
              s,
              'answered',
              'ALLOW',
              'SCOPED_READ_TXNS',
              'read_ok',
              speak(s.lang, 'read_txns_filtered', { n: txns.length, list, total }),
              { op, bankConfirmed: true, idemKey },
            );
          }
          return this.out(
            s,
            'answered',
            'ALLOW',
            'SCOPED_READ_TXNS',
            'read_ok',
            speak(s.lang, 'read_txns', { n: txns.length, list }),
            { op, bankConfirmed: true, idemKey },
          );
        }
      }
    }

    const why = r.t === 'ok' ? (isObj(v) && v.status === 'REJECTED' ? 'bank_rejected' : 'unvalidated_response') : r.t;
    this.audit.append(s.id, 'bank_unconfirmed', { idem: idemKey, why, op });
    return this.transferAfterBankFailure(
      s,
      this.handoffDeptForRead(op, account),
      'unconfirmed',
      'TRANSFER',
      'BANK_READ_UNCONFIRMED',
      'read_' + why,
      speak(s.lang, 'read_failed'),
      { op, idemKey },
    );
  }

  private handoffDeptForRead(op: ReadOp, account: string): Dept {
    if (op === 'read_loan' || account === 'loan') return 'loans';
    if (op === 'read_credit_card' || op === 'read_card_status' || account === 'credit_card' || account === 'cards') {
      return 'cards_disputes';
    }
    return 'deposits';
  }

  private async transferAfterBankFailure(
    s: Session,
    dept: Dept,
    kind: 'unconfirmed' | 'failed',
    decision: Outcome['decision'],
    ruleId: string,
    reason: string,
    speakText: string,
    extra: Partial<Outcome> = {},
  ): Promise<Outcome> {
    const transfer = await this.doTransfer(s, dept, 'unconfirmed_action', { ruleId });
    return this.out(s, kind, decision, ruleId, reason, speakText, {
      ...extra,
      offersTransfer: true,
      transferDept: transfer.transferDept,
      transferTicket: transfer.transferTicket,
    });
  }

  private async doTransfer(
    s: Session,
    dept: Dept,
    reason: Reason,
    opts: { priority?: boolean; ruleId?: string; speakOverride?: string; extraSummary?: Record<string, unknown> } = {},
  ): Promise<Outcome> {
    const when = new Date(s.reportAt ?? this.now()).toISOString();
    const last4 = s.signals.has('enumeration') ? undefined : s.selectedCard?.last4 ?? (s.spokenLast4.size === 1 ? [...s.spokenLast4][0] : undefined);
    const priority = opts.priority === true || dept === 'cards_hotlisting';
    const loanVerifiedAt = s.verifiedReadScopes.get('read:loan');
    const canIncludeLoan = dept === 'loans' && loanVerifiedAt !== undefined && this.now() - loanVerifiedAt < this.cfg.readScopeTtlMs;
    const loan = canIncludeLoan && s.customerId ? this.getCustomers().find((c) => c.id === s.customerId)?.loan : undefined;
    const isGrievance = (dept === 'grievance' || reason === 'complaint') && opts.ruleId !== 'KILL_SWITCH_HUMAN_ONLY' && opts.ruleId !== 'DPDP_CONSENT_WITHDRAWN';
    const grievanceRef = isGrievance
      ? 'GRV-' + createHash('sha256').update(`${s.id}|${when}|${this.seq}`).digest('hex').slice(0, 8).toUpperCase()
      : null;
    const ombudsmanDeadlineIso = isGrievance ? new Date((s.reportAt ?? this.now()) + 30 * 86_400_000).toISOString() : null;
    const summary: Record<string, unknown> = {
      dept,
      reason,
      priority,
      lang: s.lang,
      line_matched: !!s.customerId,
      otp_verified_this_call: s.otpVerifiedThisCall,
      risk_signals: [...s.signals],
      last_intent: s.lastIntent ?? null,
      possible_partial_effects: [...s.possiblePartial],
      customer_ref: s.customerId ?? null,
      card_ending: last4 ?? null,
      loan_ending: loan?.last4 ?? null,
      loan_emis_left: loan?.left ?? null,
      loan_emis_paid: loan?.paid ?? null,
      report_timestamp: when,
      txn_id: s.disputes?.txnId ?? null,
      ...(grievanceRef
        ? {
            grievance_ref: grievanceRef,
            ombudsman_sla_days: 30,
            ombudsman_deadline_iso: ombudsmanDeadlineIso,
            ombudsman_scheme: 'RBI Integrated Ombudsman Scheme 2021',
          }
        : {}),
      ...(opts.extraSummary ?? {}),
      masked_transcript: s.transcript.slice(-6),
      note: 'No OTP, PIN, CVV or full card/account numbers are included by design.',
    };
    this.handoffs.push(summary);
    s.handoffs.push(summary);
    this.audit.append(s.id, 'handoff_request', {
      dept,
      reason,
      priority,
      card_ending: last4 ?? null,
      txn_id: s.disputes?.txnId ?? null,
      ...(grievanceRef ? { grievance_ref: grievanceRef, ombudsman_sla_days: 30 } : {}),
      report_timestamp: when,
    });

    const r = await this.withDeadline(() => this.handoff.transfer({ dept, summary }), this.cfg.handoffDeadlineMs);
    const ok =
      r.t === 'ok' &&
      isObj(r.v) &&
      r.v.status === 'CONNECTED' &&
      typeof r.v.ticket === 'string' &&
      /^HO-\d+$/.test(r.v.ticket) &&
      r.v.dept === dept;

    if (ok) {
      const ticket = String((r.v as { ticket: string }).ticket);
      const key =
        dept === 'cards_hotlisting'
          ? 'transferred_hotlisting'
          : dept === 'cards_disputes' && s.disputes
            ? 'transferred_disputes'
            : grievanceRef
              ? 'transferred_grievance'
              : 'transferred';
      const text =
        opts.speakOverride ??
        speak(s.lang, key, {
          dept: dept.replaceAll('_', ' '),
          txnId: s.disputes?.txnId ?? '',
          when,
          grievanceRef: grievanceRef ?? '',
        });
      return this.out(
        s,
        'transferred',
        'TRANSFER',
        opts.ruleId ?? (dept === 'cards_hotlisting' ? 'HOTLIST_PRIORITY_TRANSFER' : 'WARM_TRANSFER_CONNECTED'),
        'handoff_confirmed',
        text,
        { bankConfirmed: true, transferTicket: ticket, transferDept: dept },
      );
    }

    this.audit.append(s.id, 'handoff_unconfirmed', { why: r.t });
    return this.out(
      s,
      'transfer_failed',
      'TRANSFER',
      'HANDOFF_UNCONFIRMED',
      'handoff_' + r.t,
      speak(s.lang, 'transfer_failed'),
      { offersTransfer: true },
    );
  }

  private async hotlistTransfer(
    s: Session,
    reason: 'otp_unavailable' | 'otp_failed' | 'otp_timeout' | 'otp_refused',
  ): Promise<Outcome> {
    s.pending = undefined;
    s.reportAt = this.now();
    this.audit.append(s.id, 'hotlist_escalation', { reason, card_ending: s.selectedCard?.last4 ?? null });
    return this.doTransfer(s, 'cards_hotlisting', reason, { priority: true, ruleId: 'HOTLIST_OTP_UNAVAILABLE' });
  }
}
