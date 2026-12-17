/**
 * I18 — post-call customer receipt (WhatsApp/SMS) in English and Hindi.
 *
 * Turns a completed-call record into a plain-language receipt: what was done,
 * reference numbers, and how to reverse it in the app or at a branch.
 * Reference numbers are MASKED. OTP/code digits are never included: secret
 * keys are dropped and free text is scrubbed before rendering (asserted in
 * scripts/test/call-receipt.test.mjs).
 *
 * Run: node scripts/call-receipt.mjs [--db PATH] [--session SID] [--lang en|hi|both] [--stdout] [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatIST } from './ist-time.mjs';
import {
  DEFAULT_STORE_PATH,
  maskPseudo,
  maskRef,
  maskSession,
  openStoreReadOnly,
  readAuditEntries,
  readCases,
  readInteractions,
  hasTable,
  scrubSecrets,
  toJson,
} from './lib/audit-store.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const ACTION_TEXT = {
  block_temp: {
    en: (a) => `Temporarily blocked your ${a.cardKind} ending ${a.cardLast4 ?? '----'}.`,
    hi: (a) => `आपका ${a.cardKindHi} (अंतिम ${a.cardLast4 ?? '----'}) अस्थायी रूप से ब्लॉक किया।`,
  },
  block_perm: {
    en: (a) => `Permanently blocked your ${a.cardKind} ending ${a.cardLast4 ?? '----'}.`,
    hi: (a) => `आपका ${a.cardKindHi} (अंतिम ${a.cardLast4 ?? '----'}) स्थायी रूप से ब्लॉक किया।`,
  },
  toggle_ecom_off: {
    en: (a) => `Turned off online (e-commerce) payments on your card ending ${a.cardLast4 ?? '----'}.`,
    hi: (a) => `कार्ड (अंतिम ${a.cardLast4 ?? '----'}) पर ऑनलाइन (ई-कॉमर्स) भुगतान बंद किया।`,
  },
  toggle_pos_off: {
    en: (a) => `Turned off card-present (POS) payments on your card ending ${a.cardLast4 ?? '----'}.`,
    hi: (a) => `कार्ड (अंतिम ${a.cardLast4 ?? '----'}) पर दुकान (POS) भुगतान बंद किया।`,
  },
  toggle_atm_off: {
    en: (a) => `Turned off ATM withdrawals on your card ending ${a.cardLast4 ?? '----'}.`,
    hi: (a) => `कार्ड (अंतिम ${a.cardLast4 ?? '----'}) पर ATM निकासी बंद की।`,
  },
  reversal_initiated: {
    en: (a) => `Recorded your ${a.op} request for the app or branch (voice cannot complete a reversal).`,
    hi: (a) => `आपका ${a.op} अनुरोध ऐप या शाखा के लिए दर्ज किया (वॉइस से बदलाव पूरा नहीं होता)।`,
  },
};

const ACTION_TEXT_FALLBACK = {
  en: (a) => (a.label ? `${a.label}.` : `Completed ${a.op} on your account.`),
  hi: (a) => (a.label ? `${a.label} (पूरा)।` : `आपके खाते पर ${a.op} पूरा किया।`),
};

function cardKindFromId(cardId) {
  if (!cardId) return 'card';
  return String(cardId).includes('credit') ? 'credit card' : 'debit card';
}
function cardKindHi(cardId) {
  if (!cardId) return 'कार्ड';
  return String(cardId).includes('credit') ? 'क्रेडिट कार्ड' : 'डेबिट कार्ड';
}

/** Reversal guidance per operation. Voice only initiates; completion is app/branch. */
export function reversalGuidance(op) {
  const o = String(op ?? '');
  if (o === 'block_perm') {
    return {
      channel: 'app_or_branch',
      en: 'A permanent block cannot be undone by voice or in the app. Request a replacement card in the AU app (Cards → Replace card) or at any AU branch with your ID.',
      hi: 'स्थायी ब्लॉक को वॉइस या ऐप से हटाया नहीं जा सकता। AU ऐप (कार्ड → कार्ड बदलें) से या पहचान पत्र के साथ किसी AU शाखा से नया कार्ड मांगें।',
    };
  }
  if (o.startsWith('block')) {
    return {
      channel: 'app_or_branch',
      en: 'To unblock: AU app → Cards → Manage card → Unblock. Or visit any AU branch with your ID. Voice can only start this; it cannot complete a reversal.',
      hi: 'अनब्लॉक करने के लिए: AU ऐप → कार्ड → कार्ड प्रबंधन → अनब्लॉक। या पहचान पत्र के साथ किसी AU शाखा में जाएँ। वॉइस केवल शुरू कर सकता है, बदलाव पूरा नहीं।',
    };
  }
  if (o.startsWith('toggle') || o.includes('_off')) {
    return {
      channel: 'app_or_branch',
      en: 'To turn the channel back on: AU app → Cards → Controls. Or visit an AU branch with your ID. Voice only initiates; it cannot complete a reversal.',
      hi: 'चैनल दोबारा चालू करने के लिए: AU ऐप → कार्ड → कंट्रोल। या पहचान पत्र के साथ AU शाखा में जाएँ। वॉइस केवल शुरू कर सकता है, बदलाव पूरा नहीं।',
    };
  }
  return {
    channel: 'app_or_branch',
    en: 'For any change, use the AU app or visit an AU branch with your ID. Voice cannot complete a reversal.',
    hi: 'किसी भी बदलाव के लिए AU ऐप इस्तेमाल करें या पहचान पत्र के साथ AU शाखा में जाएँ। वॉइस से बदलाव पूरा नहीं होता।',
  };
}

/** Normalise and scrub an incoming record. Secret keys never survive. */
export function normalizeRecord(raw = {}) {
  const clean = scrubSecrets(raw);
  const actions = Array.isArray(clean.actions)
    ? clean.actions.map((a) => ({
        op: String(a.op ?? 'unknown'),
        label: a.label ? String(a.label) : null,
        cardLast4: a.cardLast4 ?? null,
        cardKind: cardKindFromId(a.cardId),
        cardKindHi: cardKindHi(a.cardId),
        refMasked: maskRef(a.ref ?? a.bankRef ?? null),
      }))
    : [];
  return {
    callRef: maskSession(clean.callRef ?? clean.sessionId ?? null),
    caseRef: maskRef(clean.caseRef ?? null),
    customerRef: clean.customerRef ? maskPseudo(clean.customerRef) : null,
    at: clean.at ?? clean.endedAt ?? clean.startedAt ?? null,
    language: clean.language ?? null,
    actions,
    transfer: clean.transfer
      ? {
          dept: clean.transfer.dept ?? null,
          ticketMasked: maskRef(clean.transfer.ticket ?? null),
          status: clean.transfer.status ?? 'REQUESTED',
        }
      : null,
    pending: Array.isArray(clean.pending)
      ? clean.pending.map((p) => ({ type: p.type ?? 'pending', refMasked: maskRef(p.ref ?? p.txnId ?? null), at: p.at ?? null }))
      : [],
    outcome: clean.outcome ? String(clean.outcome) : null,
  };
}

function actionLine(action, lang) {
  const text = ACTION_TEXT[action.op]?.[lang] ?? ACTION_TEXT_FALLBACK[lang];
  return text(action);
}

/** Render one receipt in `en` or `hi`. Always masked, never secret-bearing. */
export function renderReceipt(raw, lang = 'en') {
  const r = normalizeRecord(raw);
  const isHi = lang === 'hi';
  const lines = [];
  if (isHi) {
    lines.push('AUreka कॉल रसीद');
    lines.push(`तारीख: ${r.at ? formatIST(new Date(r.at)) : 'दर्ज नहीं'}`);
    lines.push(`केस: ${r.caseRef ?? 'दर्ज नहीं'} · कॉल: ${r.callRef ?? 'दर्ज नहीं'}`);
    lines.push('');
    lines.push('हमने क्या किया:');
    if (r.actions.length === 0) lines.push('  - इस कॉल में कोई बैंक-पुष्ट कार्रवाई दर्ज नहीं।');
    for (const a of r.actions) lines.push(`  - ${actionLine(a, 'hi')}`);
  } else {
    lines.push('AUreka call receipt');
    lines.push(`Date: ${r.at ? formatIST(new Date(r.at)) : 'not recorded'}`);
    lines.push(`Case: ${r.caseRef ?? 'not recorded'} · Call: ${r.callRef ?? 'not recorded'}`);
    lines.push('');
    lines.push('What we did:');
    if (r.actions.length === 0) lines.push('  - No bank-confirmed action was recorded on this call.');
    for (const a of r.actions) lines.push(`  - ${actionLine(a, 'en')}`);
  }
  if (r.transfer) {
    lines.push(
      isHi
        ? `  - आपका अनुरोध ${r.transfer.dept ?? 'टीम'} को भेजा (टिकट ${r.transfer.ticketMasked ?? 'दर्ज नहीं'}; स्थिति ${r.transfer.status})।`
        : `  - Sent your request to ${r.transfer.dept ?? 'the team'} (ticket ${r.transfer.ticketMasked ?? 'not recorded'}; status ${r.transfer.status}).`,
    );
  }
  lines.push('');
  lines.push(isHi ? 'संदर्भ संख्या:' : 'Reference numbers:');
  const refs = [];
  if (r.caseRef) refs.push(`${isHi ? 'केस' : 'Case'} ${r.caseRef}`);
  for (const a of r.actions) if (a.refMasked) refs.push(`${a.op} ${a.refMasked}`);
  for (const p of r.pending) if (p.refMasked) refs.push(`${p.type} ${p.refMasked}`);
  if (r.transfer?.ticketMasked) refs.push(`${isHi ? 'टिकट' : 'Ticket'} ${r.transfer.ticketMasked}`);
  if (refs.length === 0) lines.push(isHi ? '  - कोई संदर्भ दर्ज नहीं' : '  - none recorded');
  for (const ref of refs) lines.push(`  - ${ref}`);
  lines.push('');
  lines.push(isHi ? 'बदलाव कैसे करें (reverse):' : 'How to reverse this:');
  const ops = [...new Set(r.actions.map((a) => a.op))];
  if (ops.length === 0) {
    const g = reversalGuidance('unknown');
    lines.push(`  - ${isHi ? g.hi : g.en}`);
  } else {
    for (const op of ops) {
      const g = reversalGuidance(op);
      lines.push(`  - ${isHi ? g.hi : g.en}`);
    }
  }
  lines.push('');
  lines.push(
    isHi
      ? 'यह रसीद कोई OTP/कोड नंबर नहीं दिखाती। पैसा ट्रांसफर नहीं किया गया। सवाल हों तो AU ऐप या शाखा से संपर्क करें।'
      : 'This receipt never contains OTP/code digits. No money was moved. For questions, use the AU app or visit a branch.',
  );
  return lines.join('\n');
}

export function renderBoth(raw) {
  return { en: renderReceipt(raw, 'en'), hi: renderReceipt(raw, 'hi') };
}

/**
 * Pick the latest completed interaction. Prefer one with a blocked/toggled card
 * so the sample receipt shows real reference numbers and reversal guidance;
 * fall back to the latest terminal interaction otherwise.
 */
export function findLatestCompletedSession(db) {
  const interactions = readInteractions(db);
  const actionable = new Set(
    readAuditEntries(db)
      .filter((e) => e.event === 'bank_confirmed' && /^(block|toggle)/.test(String(e.data?.op ?? '')))
      .map((e) => e.session),
  );
  const terminal = interactions.filter((i) => i.completed || ['answered', 'executed', 'refused', 'transferred'].includes(i.outcomeStatus));
  const preferred = terminal.filter((i) => actionable.has(i.sessionId));
  const pool = preferred.length > 0 ? preferred : terminal.length > 0 ? terminal : interactions;
  return pool[pool.length - 1]?.sessionId ?? null;
}

/** Build a receipt record from a completed-call session in the audit/friction store. */
export function receiptFromSession(db, sessionId) {
  const sid = sessionId ?? findLatestCompletedSession(db);
  if (!sid) return { status: 'NO_SESSION_FOUND' };
  const interaction = readInteractions(db).find((i) => i.sessionId === sid) ?? null;
  const entries = readAuditEntries(db, { session: sid });
  const caseRecord = interaction?.customerPseudoId
    ? readCases(db).find((c) => c.customerPseudoId === interaction.customerPseudoId) ?? null
    : null;
  const handoff = [...entries].reverse().find((e) => e.event === 'handoff_request') ?? null;
  const cardEnding = handoff?.data?.card_ending ?? null;
  // Last-4 is display-only; read it from the bank table when this store has one.
  const last4ByCard = new Map();
  if (hasTable(db, 'bank_cards')) {
    for (const row of db.prepare('SELECT id, last4 FROM bank_cards').all()) last4ByCard.set(String(row.id), String(row.last4));
  }
  const actions = entries
    .filter((e) => e.event === 'bank_confirmed')
    .map((e) => ({
      op: String(e.data?.op ?? 'unknown'),
      cardId: e.data?.card ?? null,
      cardLast4: cardEnding ?? last4ByCard.get(String(e.data?.card ?? '')) ?? null,
      ref: e.data?.ref ?? e.data?.idem ?? null,
    }));
  // Reversals are initiated on voice only: include them as actions with their own guidance.
  for (const e of entries.filter((x) => x.event === 'reversal_initiated')) {
    actions.push({ op: 'reversal_initiated', cardId: e.data?.card ?? null, cardLast4: cardEnding, ref: null, label: `${e.data?.op ?? 'reversal'} via ${e.data?.dest ?? 'app/branch'}` });
  }
  const record = {
    callRef: sid,
    caseRef: caseRecord?.caseRef ?? null,
    customerRef: interaction?.customerPseudoId ?? null,
    at: interaction?.endedAt ?? interaction?.startedAt ?? entries[entries.length - 1]?.ts ?? null,
    language: interaction?.lang ?? null,
    actions,
    transfer: handoff
      ? { dept: handoff.data?.dept ?? null, ticket: caseRecord?.handoffs?.at(-1)?.ticket ?? null, status: 'REQUESTED_NOT_ACKNOWLEDGED' }
      : null,
    pending: (caseRecord?.pendingDisputes ?? []).map((p) => ({ type: 'dispute', txnId: p.txnId, at: p.at })),
    outcome: interaction?.outcomeStatus ?? null,
  };
  // Structured output goes through the same masking/scrubbing as the text:
  // raw case/dispute/session references never leave this function.
  return {
    status: 'OK',
    ...normalizeRecord(record),
    receipt: renderBoth(record),
    limits: [
      'References are masked; OTP/code digits are never read from the store or printed.',
      'Callback/SMS delivery status is not stored; the transfer is shown as requested.',
      'No money was moved. A permanent block is terminal; reversal means replacement, not unblock.',
    ],
  };
}

function parseArgs(argv) {
  const opts = { db: process.env.AUREKA_DB_PATH ?? DEFAULT_STORE_PATH, session: null, lang: 'both', outDir: path.join(ROOT, 'docs/evidence'), write: true, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--db') opts.db = argv[++i];
    else if (a === '--session') opts.session = argv[++i];
    else if (a === '--lang') opts.lang = argv[++i];
    else if (a === '--out-dir') opts.outDir = argv[++i];
    else if (a === '--stdout' || a === '--no-write') opts.write = false;
    else if (a === '--json') opts.json = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!['en', 'hi', 'both'].includes(opts.lang)) throw new Error('--lang must be en, hi or both');
  return opts;
}

export function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    console.log('Usage: node scripts/call-receipt.mjs [--db PATH] [--session SID] [--lang en|hi|both] [--stdout] [--json]');
    return 0;
  }
  const db = openStoreReadOnly(opts.db);
  try {
    const result = receiptFromSession(db, opts.session ?? undefined);
    if (result.status !== 'OK') throw new Error('No completed call session found in the store.');
    const text = opts.lang === 'both' ? `${result.receipt.en}\n\n---\n\n${result.receipt.hi}` : result.receipt[opts.lang];
    if (opts.write) {
      fs.mkdirSync(opts.outDir, { recursive: true });
      fs.writeFileSync(path.join(opts.outDir, 'post-call-receipt-sample.json'), toJson({ ...result, generatedAt: new Date().toISOString(), generatedAtIST: formatIST(new Date()), store: path.relative(ROOT, path.resolve(opts.db)).replaceAll('\\', '/'), access: 'READ_ONLY' }));
      fs.writeFileSync(path.join(opts.outDir, 'post-call-receipt-sample.md'), `# Post-call customer receipt sample (I18)\n\nGenerated: ${formatIST(new Date())} · Store: \`${path.relative(ROOT, path.resolve(opts.db)).replaceAll('\\', '/')}\` · READ_ONLY · masked refs only\n\n## English (WhatsApp/SMS)\n\n\`\`\`text\n${result.receipt.en}\n\`\`\`\n\n## हिन्दी\n\n\`\`\`text\n${result.receipt.hi}\n\`\`\`\n`);
    }
    if (opts.json) console.log(toJson(result));
    else console.log(text);
    return 0;
  } finally {
    db.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}
