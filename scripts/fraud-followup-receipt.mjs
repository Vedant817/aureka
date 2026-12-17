/**
 * I13 — proactive fraud follow-up: a timestamped receipt for a fraud-report case.
 *
 * Built ONLY from audit/friction-store events (read-only):
 *   - the fraud-report handoff (dept, card ending, transaction id, report timestamp),
 *   - committed bank actions and their verified receipts,
 *   - the persistent case row (case ref, pending dispute, handoff tickets).
 *
 * What the store does NOT contain: callback or SMS delivery status, or the
 * disputes team's acceptance of a formal dispute. The receipt says so instead
 * of inventing a status. AUreka records the report; it does not decide liability.
 *
 * Run: node scripts/fraud-followup-receipt.mjs [--db PATH] [--session SID] [--all] [--stdout] [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatIST } from './ist-time.mjs';
import {
  DEFAULT_STORE_PATH,
  hasTable,
  maskPseudo,
  maskRef,
  maskSession,
  openStoreReadOnly,
  readAuditEntries,
  readCases,
  readInteractions,
  toJson,
} from './lib/audit-store.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Liability-window note, limited to what the repo docs actually say.
 * The RBI customer-protection circular is a reference for AU's policy/legal
 * owners, not authority for this prototype to decide liability.
 */
export const LIABILITY_WINDOW = {
  startsAtLabel: 'fraud report timestamp (handoff_request.report_timestamp)',
  note:
    'The report timestamp starts the customer\'s liability clock (docs/boardroom/ceo-decision.md). ' +
    'Card blocking is immediate protection; formal dispute acceptance and resolution are separate outcomes. ' +
    'AUreka records the report and does not decide liability, refunds or compensation ' +
    '(docs/final/AUreka-idea-doc.md; RBI customer-protection circular is for AU policy/legal review). ' +
    'This receipt is not an acknowledgement that the bank accepted a formal dispute.',
  sourceDocs: [
    'docs/boardroom/ceo-decision.md',
    'docs/final/AUreka-idea-doc.md (§ customer protection; S12 RBI circular reference)',
  ],
};

/** Mask a card identifier; a last-4 is a disambiguator, never an authenticator. */
export function maskCard(cardId, last4) {
  if (last4) return `•••• ${String(last4).slice(-4)}`;
  if (!cardId) return null;
  const kind = String(cardId).includes('credit') ? 'credit card' : 'debit card';
  return `${kind} (id masked)`;
}

/** Every session that looks like a fraud-report case, newest first. */
export function findFraudSessions(db) {
  const audit = readAuditEntries(db);
  const bySession = new Map();
  for (const e of audit) {
    const list = bySession.get(e.session) ?? [];
    list.push(e);
    bySession.set(e.session, list);
  }
  const sessions = [];
  for (const [sessionId, entries] of bySession) {
    const handoffs = entries.filter((e) => e.event === 'handoff_request' && (e.data?.dept === 'cards_disputes' || e.data?.reason === 'fraud'));
    const hasPermBlock = entries.some((e) => e.event === 'action_receipt' && String(e.data?.op ?? '').startsWith('block_perm'));
    const hasDisputeHandoff = handoffs.some((e) => e.data?.dept === 'cards_disputes');
    if (!hasPermBlock && !hasDisputeHandoff) continue;
    const lastTs = entries[entries.length - 1]?.ts ?? null;
    const reportTimestamps = handoffs.map((e) => e.data?.report_timestamp).filter(Boolean).sort();
    sessions.push({
      sessionId,
      sessionMasked: maskSession(sessionId),
      lastEventAt: lastTs,
      reportedAt: reportTimestamps[0] ?? handoffs[0]?.ts ?? null,
      hasPermBlock,
      hasDisputeHandoff,
      hasDisputeTxn: handoffs.some((e) => Boolean(e.data?.txn_id)),
      handoffCount: handoffs.length,
    });
  }
  return sessions.sort((a, b) => String(b.lastEventAt).localeCompare(String(a.lastEventAt)));
}

function maskTxn(value) {
  return maskRef(value, { keep: 3 });
}

/**
 * Build one receipt. Returns a plain object with masked references only.
 * `sessionId` defaults to the newest fraud session in the store.
 */
export function buildFraudReceipt(db, { sessionId, issuedAt = new Date() } = {}) {
  const sessions = findFraudSessions(db);
  // Prefer a complete fraud-report case (permanent block + dispute transaction)
  // when the caller does not name a session; otherwise fall back to the newest.
  const preferred = sessions.find((s) => s.hasPermBlock && s.hasDisputeTxn) ?? sessions[0];
  const chosen = sessionId ? sessions.find((s) => s.sessionId === sessionId) : preferred;
  if (!chosen) {
    return {
      status: 'NO_FRAUD_SESSION_FOUND',
      issuedAt: issuedAt.toISOString(),
      issuedAtIST: formatIST(issuedAt),
      note: 'No session in this store has a fraud-report handoff or a permanent-block receipt.',
    };
  }
  const entries = readAuditEntries(db, { session: chosen.sessionId });
  const interactions = readInteractions(db);
  const interaction = interactions.find((i) => i.sessionId === chosen.sessionId) ?? null;
  const cases = readCases(db);
  const caseRecord = interaction?.customerPseudoId
    ? cases.find((c) => c.customerPseudoId === interaction.customerPseudoId) ?? null
    : null;

  const handoff = [...entries].reverse().find((e) => e.event === 'handoff_request' && e.data?.dept === 'cards_disputes') ?? null;
  const bankConfirmed = entries.filter((e) => e.event === 'bank_confirmed');
  const receipts = entries.filter((e) => e.event === 'action_receipt');
  const actions = bankConfirmed.map((b) => {
    const receipt = receipts.find((r) => r.seq > b.seq && r.data?.op === b.data?.op && r.data?.card === b.data?.card);
    return {
      at: b.ts,
      atIST: formatIST(new Date(b.ts)),
      op: String(b.data?.op ?? 'unknown'),
      cardMasked: maskCard(b.data?.card, handoff?.data?.card_ending),
      bankRefMasked: maskRef(b.data?.ref),
      verified: receipt ? receipt.data?.match === true : null,
      verifiedNote: receipt ? undefined : 'no action_receipt event found after this bank confirmation',
    };
  });

  const disputeTxn = handoff?.data?.txn_id ?? caseRecord?.pendingDisputes?.[0]?.txnId ?? null;
  const disputePendingAt = caseRecord?.pendingDisputes?.[0]?.at ?? null;
  const disputeTickets = (caseRecord?.handoffs ?? []).filter((h) => h.dept === 'cards_disputes');
  const lastTicket = disputeTickets.length > 0 ? disputeTickets[disputeTickets.length - 1] : null;

  const reportTimestamp = handoff?.data?.report_timestamp ?? chosen.reportedAt ?? null;
  const callback = handoff
    ? {
        status: 'REQUESTED_NOT_ACKNOWLEDGED',
        requestedAt: handoff.ts,
        requestedAtIST: formatIST(new Date(handoff.ts)),
        channel: 'human warm handoff (MOCK queue)',
        note: 'The audit store records the transfer request only. No accepted/connected/callback-booked event exists in this store.',
      }
    : { status: 'NOT_APPLICABLE', note: 'No fraud-report handoff event in this session.' };
  const sms = {
    status: 'NOT_RECORDED',
    note: 'No post-call SMS/WhatsApp delivery event exists in the audit store; check the messaging system of record.',
  };

  const timeline = entries
    .filter((e) =>
      ['call_started', 'clarification_requested', 'risk_signal', 'otp_issued', 'bank_confirmed', 'action_receipt', 'reversal_initiated', 'handoff_request', 'outcome'].includes(e.event),
    )
    .map((e) => ({
      at: e.ts,
      atIST: formatIST(new Date(e.ts)),
      event: e.event,
      detail: summarizeEvent(e),
    }));

  const receipt = {
    status: 'OK',
    item: 'I13',
    title: 'Fraud-report follow-up receipt',
    issuedAt: issuedAt.toISOString(),
    issuedAtIST: formatIST(issuedAt),
    sessionMasked: maskSession(chosen.sessionId),
    customerRefMasked: interaction?.customerPseudoId ? maskPseudo(interaction.customerPseudoId) : null,
    caseRefMasked: caseRecord ? maskRef(caseRecord.caseRef) : null,
    caseRefNote: caseRecord ? undefined : 'No persistent case row for this session\'s pseudonym.',
    language: interaction?.lang ?? null,
    reportedAt: reportTimestamp,
    reportedAtIST: reportTimestamp ? formatIST(new Date(reportTimestamp)) : null,
    actions,
    dispute: {
      refMasked: disputeTxn ? maskTxn(disputeTxn) : null,
      pendingSince: disputePendingAt,
      pendingSinceIST: disputePendingAt ? formatIST(new Date(disputePendingAt)) : null,
      handoffDept: handoff?.data?.dept ?? null,
      handoffReason: handoff?.data?.reason ?? null,
      handoffPriority: handoff?.data?.priority ?? null,
      queueTicketMasked: lastTicket ? maskRef(lastTicket.ticket) : null,
      queueTicketAt: lastTicket?.at ?? null,
      acceptanceNote: 'A queue ticket is not proof the disputes team accepted a formal dispute.',
    },
    callback,
    sms,
    liabilityWindow: {
      startsAt: reportTimestamp,
      startsAtIST: reportTimestamp ? formatIST(new Date(reportTimestamp)) : null,
      ...LIABILITY_WINDOW,
    },
    timeline,
    outcome: {
      status: interaction?.outcomeStatus ?? null,
      completed: interaction?.completed ?? null,
      transferDept: interaction?.transferDept ?? null,
      transferReason: interaction?.transferReason ?? null,
      unresolvedIntent: interaction?.unresolvedIntent ?? null,
    },
    limits: [
      'Callback/SMS delivery status is not stored; the receipt reports the request, not a booked callback.',
      'Formal dispute acceptance and resolution are not stored; the queue ticket is not acceptance.',
      'No liability period, refund or compensation is determined here.',
      'All references are masked; no OTP/code digits are read or printed.',
    ],
  };
  receipt.receiptText = renderFraudReceiptText(receipt);
  return receipt;
}

function summarizeEvent(e) {
  const d = e.data ?? {};
  switch (e.event) {
    case 'call_started':
      return `line matched: ${d.line_matched === true}; language: ${d.lang ?? 'unknown'}`;
    case 'clarification_requested':
      return `reason: ${d.reason ?? 'unspecified'} (count ${d.clarificationCount ?? '?'})`;
    case 'risk_signal':
      return `signal: ${d.signal ?? 'unknown'} (source ${d.src ?? 'unknown'})`;
    case 'otp_issued':
      return `OTP issued for purpose "${d.purpose ?? 'unknown'}" (digits are never stored)`;
    case 'bank_confirmed':
      return `${d.op ?? 'op'} committed; bank ref ${maskRef(d.ref) ?? '(none)'}`;
    case 'action_receipt':
      return `${d.op ?? 'op'} receipt verified: ${d.match === true}`;
    case 'reversal_initiated':
      return `reversal initiated via ${d.dest ?? 'unknown'} for ${d.op ?? 'op'} (voice never completes it)`;
    case 'handoff_request':
      return `handoff to ${d.dept ?? 'unknown'} (${d.reason ?? 'unspecified'}), priority ${d.priority === true}, report ${d.report_timestamp ?? 'n/a'}`;
    case 'outcome':
      return `${d.kind ?? 'outcome'} / ${d.decision ?? 'decision'} / ${d.ruleId ?? 'rule'}`;
    default:
      return '';
  }
}

/** Plain-language receipt (English). Masked references only, no secret digits. */
export function renderFraudReceiptText(r) {
  if (r.status !== 'OK') return `Fraud follow-up receipt: ${r.status}. ${r.note ?? ''}`.trim();
  const lines = [];
  lines.push('AUreka fraud-report follow-up receipt');
  lines.push(`Issued: ${r.issuedAtIST}`);
  lines.push(`Case: ${r.caseRefMasked ?? 'not recorded'} · Customer: ${r.customerRefMasked ?? 'erased/unknown'} · Call: ${r.sessionMasked}`);
  lines.push(`Reported: ${r.reportedAtIST ?? 'not recorded'} (starts the liability clock)`);
  lines.push('');
  lines.push('What was done:');
  if (r.actions.length === 0) lines.push('  - No bank-committed action recorded for this session.');
  for (const a of r.actions) {
    lines.push(`  - ${a.op} on ${a.cardMasked ?? 'card (masked)'} · bank ref ${a.bankRefMasked ?? 'n/a'} · verified: ${a.verified === true ? 'yes' : a.verified === false ? 'NO' : 'not recorded'} (${a.atIST})`);
  }
  lines.push(`  - Fraud report handed to ${r.dispute.handoffDept ?? 'disputes'}${r.dispute.refMasked ? ` · transaction ${r.dispute.refMasked}` : ''}`);
  lines.push('');
  lines.push('Follow-up status:');
  lines.push(`  - Callback/handoff: ${r.callback.status}${r.callback.requestedAtIST ? ` (requested ${r.callback.requestedAtIST})` : ''}`);
  lines.push(`  - SMS/WhatsApp receipt: ${r.sms.status}`);
  lines.push(`  - Queue ticket: ${r.dispute.queueTicketMasked ?? 'not recorded'} · dispute pending since ${r.dispute.pendingSinceIST ?? 'not recorded'}`);
  lines.push('');
  lines.push('Liability window:');
  lines.push(`  - ${r.liabilityWindow.note}`);
  lines.push('');
  lines.push('Limits:');
  for (const l of r.limits) lines.push(`  - ${l}`);
  return lines.join('\n');
}

function parseArgs(argv) {
  const opts = { db: process.env.AUREKA_DB_PATH ?? DEFAULT_STORE_PATH, outDir: path.join(ROOT, 'docs/evidence'), write: true, json: false, all: false, session: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--db') opts.db = argv[++i];
    else if (a === '--session') opts.session = argv[++i];
    else if (a === '--out-dir') opts.outDir = argv[++i];
    else if (a === '--all') opts.all = true;
    else if (a === '--stdout' || a === '--no-write') opts.write = false;
    else if (a === '--json') opts.json = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return opts;
}

export function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    console.log('Usage: node scripts/fraud-followup-receipt.mjs [--db PATH] [--session SID] [--all] [--stdout] [--json]');
    return 0;
  }
  const db = openStoreReadOnly(opts.db);
  try {
    if (!hasTable(db, 'audit_entries')) throw new Error('Store has no audit_entries table.');
    const payload = opts.all
      ? {
          item: 'I13',
          generatedAt: new Date().toISOString(),
          generatedAtIST: formatIST(new Date()),
          store: path.relative(ROOT, path.resolve(opts.db)).replaceAll('\\', '/'),
          access: 'READ_ONLY',
          sessions: findFraudSessions(db).map((s) => buildFraudReceipt(db, { sessionId: s.sessionId })),
        }
      : buildFraudReceipt(db, { sessionId: opts.session ?? undefined });

    if (opts.write) {
      fs.mkdirSync(opts.outDir, { recursive: true });
      fs.writeFileSync(path.join(opts.outDir, 'fraud-followup-receipt.json'), toJson(payload));
      const text = opts.all
        ? payload.sessions.map((s) => s.receiptText ?? `${s.status}: ${s.note ?? ''}`).join('\n\n---\n\n')
        : payload.receiptText ?? `${payload.status}: ${payload.note ?? ''}`;
      fs.writeFileSync(path.join(opts.outDir, 'fraud-followup-receipt.md'), `# Fraud-report follow-up receipt (I13)\n\nGenerated: ${formatIST(new Date())} · Store: \`${path.relative(ROOT, path.resolve(opts.db)).replaceAll('\\', '/')}\` · READ_ONLY\n\n\`\`\`text\n${text}\n\`\`\`\n`);
    }
    if (opts.json) console.log(toJson(payload));
    else console.log(opts.all ? payload.sessions.map((s) => s.receiptText ?? `${s.status}: ${s.note ?? ''}`).join('\n\n---\n\n') : payload.receiptText ?? `${payload.status}: ${payload.note ?? ''}`);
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
