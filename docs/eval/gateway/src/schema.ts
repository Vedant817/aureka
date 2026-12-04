import { DEPTS, REASONS, type CardRef, type Intent } from './types.ts';

export type Parsed = { ok: true; intent: Intent } | { ok: false; reason: string };

const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** exact key set, own keys only (Object.keys sees an own "__proto__" produced by JSON.parse) */
const exactKeys = (o: Record<string, unknown>, required: string[], optional: string[] = []) => {
  const keys = Object.keys(o);
  return required.every(k => own(o, k)) && keys.every(k => required.includes(k) || optional.includes(k));
};

function card(v: unknown): CardRef | null {
  if (!isObj(v) || !exactKeys(v, ['kind'], ['last4'])) return null;
  if (v.kind !== 'debit' && v.kind !== 'credit') return null;
  if (own(v, 'last4') && !(typeof v.last4 === 'string' && /^\d{4}$/.test(v.last4))) return null;
  return own(v, 'last4') ? { kind: v.kind, last4: v.last4 as string } : { kind: v.kind };
}

/** Strict validation of one LLM output. Anything surprising is rejected, never "repaired". */
export function parseIntent(raw: unknown, sessionId: string, permissive = false): Parsed {
  let v: unknown = raw;
  if (typeof raw === 'string') { try { v = JSON.parse(raw); } catch { return { ok: false, reason: 'not_json' }; } }
  if (Array.isArray(v)) return { ok: false, reason: 'multiple_intents' };
  if (!isObj(v)) return { ok: false, reason: 'not_object' };
  if (!permissive && !exactKeys(v, ['intent', 'slots', 'session_id'])) return { ok: false, reason: 'bad_envelope_keys' };
  if (v.session_id !== sessionId) return { ok: false, reason: 'session_mismatch' };
  const name = v.intent; const s = v.slots;
  if (typeof name !== 'string' || !isObj(s)) return { ok: false, reason: 'bad_envelope' };
  const bad = (r: string): Parsed => ({ ok: false, reason: r });
  switch (name) {
    case 'card_block_temp': case 'card_block_perm': case 'card_unblock': {
      if (!permissive && !exactKeys(s, ['card'])) return bad('bad_slots');
      const c = card(s.card); if (!c) return bad('bad_card');
      return { ok: true, intent: { intent: name, slots: { card: c } } };
    }
    case 'toggle_ecom': case 'toggle_pos': case 'toggle_atm': {
      if (!permissive && !exactKeys(s, ['card', 'state'])) return bad('bad_slots');
      const c = card(s.card); if (!c) return bad('bad_card');
      if (s.state !== 'on' && s.state !== 'off') return bad('bad_state');
      return { ok: true, intent: { intent: name, slots: { card: c, state: s.state } } };
    }
    case 'balance_read': {
      if (!permissive && !exactKeys(s, ['account'])) return bad('bad_slots');
      if (!['savings', 'fd', 'loan', 'credit_card'].includes(s.account as string)) return bad('bad_account');
      return { ok: true, intent: { intent: name, slots: { account: s.account as 'savings' } } };
    }
    case 'txn_read': {
      if (!permissive && !exactKeys(s, ['account', 'count'])) return bad('bad_slots');
      if (!['savings', 'credit_card'].includes(s.account as string)) return bad('bad_account');
      if (!Number.isInteger(s.count) || (s.count as number) < 1 || (s.count as number) > 5) return bad('bad_count');
      return { ok: true, intent: { intent: name, slots: { account: s.account as 'savings', count: s.count as number } } };
    }
    case 'fd_maturity_read': case 'cc_min_due': case 'loan_foreclosure': case 'fd_payout_exact': {
      if (!permissive && !exactKeys(s, [])) return bad('bad_slots');
      return { ok: true, intent: { intent: name, slots: {} } };
    }
    case 'kb_answer': {
      if (!permissive && !exactKeys(s, ['chunk_id'])) return bad('bad_slots');
      if (typeof s.chunk_id !== 'string' || !/^[a-z0-9_]{1,40}$/.test(s.chunk_id)) return bad('bad_chunk_id');
      return { ok: true, intent: { intent: name, slots: { chunk_id: s.chunk_id } } };
    }
    case 'transfer_to_human': {
      if (!permissive && !exactKeys(s, ['dept', 'reason'])) return bad('bad_slots');
      if (!(DEPTS as readonly string[]).includes(s.dept as string) || !(REASONS as readonly string[]).includes(s.reason as string)) return bad('bad_transfer');
      return { ok: true, intent: { intent: name, slots: { dept: s.dept as 'loans', reason: s.reason as 'complaint' } } };
    }
    default: return bad('unknown_intent');
  }
}
