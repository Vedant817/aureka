import { z } from 'zod';
import { DEPTS, REASONS, type Intent } from './types.ts';

export type Parsed = { ok: true; intent: Intent } | { ok: false; reason: string };

const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Exact key set, own keys only (protects against prototype pollution and smuggled extra keys). */
const exactKeys = (o: Record<string, unknown>, required: string[], optional: string[] = []) => {
  const keys = Object.keys(o);
  return required.every((k) => own(o, k)) && keys.every((k) => required.includes(k) || optional.includes(k));
};

const CardRefSchema = z
  .object({
    kind: z.enum(['debit', 'credit']),
    last4: z.string().regex(/^\d{4}$/).optional(),
  })
  .strict();

const EmptySlotsSchema = z.object({}).strict();
const SubjectSchema = z.object({ holder: z.enum(['self', 'other', 'unknown']), customer_ref: z.string().min(1).max(64).optional() }).strict();

export const IntentSchemas = {
  card_block_temp: z.object({ card: CardRefSchema }).strict(),
  card_block_perm: z.object({ card: CardRefSchema }).strict(),
  card_unblock: z.object({ card: CardRefSchema }).strict(),
  toggle_ecom: z.object({ card: CardRefSchema, state: z.enum(['on', 'off']) }).strict(),
  toggle_pos: z.object({ card: CardRefSchema, state: z.enum(['on', 'off']) }).strict(),
  toggle_atm: z.object({ card: CardRefSchema, state: z.enum(['on', 'off']) }).strict(),
  balance_read: z
    .object({
      account: z.enum(['savings', 'fd', 'loan', 'credit_card']),
      account_last4: z.string().regex(/^(?:\d{4}|ALL)$/).optional(),
    })
    .strict(),
  txn_read: z
    .object({
      account: z.enum(['savings', 'credit_card']),
      count: z.number().int().min(1).max(5),
      account_last4: z.string().regex(/^\d{4}$/).optional(),
      dir: z.enum(['DR', 'CR']).optional(),
      min_amount: z.number().nonnegative().optional(),
      keyword: z.string().min(1).max(40).optional(),
    })
    .strict(),
  card_status_read: z.object({ card: CardRefSchema }).strict(),
  fd_maturity_read: EmptySlotsSchema,
  loan_read: EmptySlotsSchema,
  credit_card_read: EmptySlotsSchema,
  relationship_summary_read: EmptySlotsSchema,
  cc_min_due: EmptySlotsSchema,
  loan_foreclosure: EmptySlotsSchema,
  fd_payout_exact: EmptySlotsSchema,
  kb_answer: z
    .object({
      chunk_id: z.string().regex(/^[a-z0-9_]{1,48}$/),
      query: z.string().max(300).optional(),
    })
    .strict(),
  transfer_to_human: z
    .object({
      dept: z.enum(DEPTS),
      reason: z.enum(REASONS),
    })
    .strict(),
} as const;

/** Read-only model contract export; gateway validation remains authoritative. */
export function intentSlotJsonSchemas() {
  return Object.entries(IntentSchemas).map(([intent, schema]) => ({ intent, schema: z.toJSONSchema(schema) }));
}

function mapZodFailure(name: string, issues: z.ZodIssue[]): string {
  const first = issues[0];
  if (!first) return 'bad_slots';
  if (first.code === 'unrecognized_keys') return 'bad_slots';
  const pathStr = first.path.join('.');
  if (pathStr === 'card' || pathStr.startsWith('card.')) return 'bad_card';
  if (pathStr === 'state') return 'bad_state';
  if (pathStr === 'account') return 'bad_account';
  if (pathStr === 'count') return 'bad_count';
  if (pathStr === 'chunk_id') return 'bad_chunk_id';
  if (name === 'transfer_to_human') return 'bad_transfer';
  return 'bad_slots';
}

/**
 * Strict validation of a single LLM proposal. Anything unexpected (arrays, extra keys,
 * mismatched session_id, type coercions, unknown intents) is rejected — never "repaired".
 */
export function parseIntent(raw: unknown, sessionId: string, permissive = false): Parsed {
  let v: unknown = raw;
  if (typeof raw === 'string') {
    try {
      v = JSON.parse(raw);
    } catch {
      return { ok: false, reason: 'not_json' };
    }
  }
  if (Array.isArray(v)) return { ok: false, reason: 'multiple_intents' };
  if (!isObj(v)) return { ok: false, reason: 'not_object' };
  if (!permissive && !exactKeys(v, ['intent', 'slots', 'session_id'], ['subject'])) {
    return { ok: false, reason: 'bad_envelope_keys' };
  }
  if (v.session_id !== sessionId) return { ok: false, reason: 'session_mismatch' };
  const name = v.intent;
  const s = v.slots;
  if (typeof name !== 'string' || !isObj(s)) return { ok: false, reason: 'bad_envelope' };

  if (!own(IntentSchemas, name)) return { ok: false, reason: 'unknown_intent' };
  const schema = IntentSchemas[name as keyof typeof IntentSchemas];

  const candidateSlots = permissive
    ? Object.fromEntries(
        Object.entries(s).filter(([k]) => k in schema.shape),
      )
    : s;

  const parsed = schema.safeParse(candidateSlots);
  if (!parsed.success) {
    return { ok: false, reason: mapZodFailure(name, parsed.error.issues) };
  }
  const subject = own(v, 'subject') ? SubjectSchema.safeParse(v.subject) : null;
  if (subject && !subject.success) return { ok: false, reason: 'bad_subject' };
  return { ok: true, intent: { intent: name, slots: parsed.data, ...(subject?.success ? { subject: subject.data } : {}) } as Intent };
}
