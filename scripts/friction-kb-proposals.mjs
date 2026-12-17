/**
 * I15 — friction-to-KB feedback loop.
 *
 * Clusters KB misses / abandoned verifications by language + reason and writes
 * a HUMAN-APPROVAL proposal report. Nothing is applied automatically: every
 * proposal starts as PENDING_HUMAN_APPROVAL with `applied: false`.
 *
 * Reads the audit/friction store READ-ONLY. Run:
 *   node scripts/friction-kb-proposals.mjs [--db PATH] [--out-dir DIR] [--stdout] [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatIST } from './ist-time.mjs';
import {
  DEFAULT_STORE_PATH,
  maskSession,
  openStoreReadOnly,
  readAuditEntries,
  readInteractions,
  requireStoreTables,
  sessionLanguages,
  toJson,
} from './lib/audit-store.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Collect friction records from interactions and audit events. */
export function collectFrictionRecords(db) {
  const interactions = readInteractions(db);
  const langs = sessionLanguages(db);
  const records = [];
  const push = (r) => records.push({ at: r.at ?? null, ...r });

  for (const i of interactions) {
    const base = { lang: i.lang, source: 'interaction', sessionMasked: maskSession(i.sessionId), at: i.startedAt };
    if (i.unresolvedIntent) push({ ...base, reason: `unresolved:${i.unresolvedIntent}`, detail: 'intent left unresolved' });
    if (i.repeatClarificationCount > 0) push({ ...base, reason: 'repeat_clarification', detail: `${i.repeatClarificationCount} repeated clarification(s)` });
    if (['needs_otp', 'active'].includes(i.outcomeStatus)) push({ ...base, reason: `verification_incomplete:${i.unresolvedIntent ?? i.outcomeStatus}`, detail: `outcome ${i.outcomeStatus}` });
    if (i.transferDept && i.transferReason) push({ ...base, reason: `transfer:${i.transferDept}:${i.transferReason}`, detail: 'human handoff' });
  }

  for (const e of readAuditEntries(db)) {
    const lang = langs.get(e.session) ?? 'unknown';
    const base = { lang, source: 'audit', sessionMasked: maskSession(e.session), at: e.ts };
    switch (e.event) {
      case 'kb_clarification':
        push({ ...base, reason: `kb_clarification:${e.data?.product ?? 'unknown'}`, detail: 'KB answer needed a clarification' });
        break;
      case 'clarification_requested':
        push({ ...base, reason: `clarification:${e.data?.reason ?? 'unspecified'}`, detail: `clarification #${e.data?.clarificationCount ?? '?'}` });
        break;
      case 'missing_data':
        push({ ...base, reason: `missing_data:${e.data?.dept ?? 'unknown'}:${e.data?.what ?? 'unknown'}`, detail: 'approved data missing' });
        break;
      case 'out_of_scope':
        push({ ...base, reason: `out_of_scope:${e.data?.ruleId ?? ((e.data?.signals ?? []).join('+') || 'unspecified')}`, detail: 'refused as out of scope' });
        break;
      case 'risk_signal':
        push({ ...base, reason: `risk_signal:${e.data?.signal ?? 'unknown'}`, detail: `source ${e.data?.src ?? 'unknown'}` });
        break;
      default:
        break;
    }
  }
  return records;
}

/** Cluster by language + reason. Sessions are kept as a set so counts are honest. */
export function clusterFriction(records) {
  const map = new Map();
  for (const r of records) {
    const key = `${r.lang}|${r.reason}`;
    const c = map.get(key) ?? { language: r.lang, reason: r.reason, count: 0, sessions: new Set(), firstSeen: null, lastSeen: null, sources: new Set(), details: new Set() };
    c.count++;
    if (r.sessionMasked) c.sessions.add(r.sessionMasked);
    if (r.at) {
      if (!c.firstSeen || r.at < c.firstSeen) c.firstSeen = r.at;
      if (!c.lastSeen || r.at > c.lastSeen) c.lastSeen = r.at;
    }
    c.sources.add(r.source);
    if (r.detail) c.details.add(r.detail);
    map.set(key, c);
  }
  return [...map.values()]
    .map((c) => ({
      language: c.language,
      reason: c.reason,
      count: c.count,
      sessions: c.sessions.size,
      sessionSamples: [...c.sessions].slice(0, 3),
      firstSeen: c.firstSeen,
      lastSeen: c.lastSeen,
      sources: [...c.sources].sort(),
      details: [...c.details].sort(),
    }))
    .sort((a, b) => b.count - a.count || a.language.localeCompare(b.language) || a.reason.localeCompare(b.reason));
}

const APPROVAL = { status: 'PENDING_HUMAN_APPROVAL', approvedBy: null, approvedAt: null, applied: false };

/** Turn a cluster into a reviewable proposal. Never applies anything. */
export function proposeFix(cluster, index = 0) {
  const [kind, ...rest] = cluster.reason.split(':');
  const detail = rest.join(':');
  const lang = cluster.language;
  const base = {
    id: `FKB-${String(index + 1).padStart(3, '0')}`,
    language: lang,
    cluster: { reason: cluster.reason, count: cluster.count, sessions: cluster.sessions },
    approval: { ...APPROVAL },
  };
  if (kind === 'kb_clarification') {
    return {
      ...base,
      changeType: 'KB_AND_LEXICON',
      title: `Add/verify ${detail.toUpperCase()} tenure entry and ${lang} tenure synonyms`,
      proposal: `Add or verify an approved ${detail.toUpperCase()} entry covering common tenure slabs (with effective date and source passage), and add ${lang} tenure synonyms so the clarification is asked only when genuinely ambiguous.`,
      rationale: `${cluster.count} KB clarification(s) in ${lang}; the answer exists but the tenure slot was not understood.`,
      risk: 'medium',
      validationPlan: ['Re-run the locked held-out set (read-only)', 'Check every rate answer cites an approved passage', 'Add the failing utterances as regression cases'],
    };
  }
  if (kind === 'clarification' && detail === 'card_kind_ambiguous') {
    return {
      ...base,
      changeType: 'LEXICON',
      title: `Add ${lang} card-kind synonyms (debit/credit)`,
      proposal: `Extend the ${lang} lexicon with debit/credit card synonyms and keep disambiguation when both kinds exist. Never authenticate on last-4.`,
      rationale: `${cluster.count} clarification(s) for card kind in ${lang}.`,
      risk: 'low',
      validationPlan: ['Held-out card-disambiguation cases', 'Confirm no OTP is issued before the card is selected'],
    };
  }
  if (kind === 'missing_data') {
    return {
      ...base,
      changeType: 'NO_CHANGE_KEEP_TRANSFER',
      title: `Keep transfer for missing ${detail}`,
      proposal: `Do not invent a value for ${detail}. Keep the transfer to the owning team; add a KB article only if an approved source is provided. Record this as a known data gap.`,
      rationale: `${cluster.count} call(s) hit missing approved data in ${lang}.`,
      risk: 'high',
      validationPlan: ['Verify a masked context packet reaches the team', 'Re-check that no number is spoken without a source'],
    };
  }
  if (kind === 'out_of_scope') {
    return {
      ...base,
      changeType: 'LEXICON',
      title: `Explain scope refusal in ${lang} for ${detail}`,
      proposal: `Add a clear ${lang} explanation for the ${detail} refusal and offer a human. Do not widen permissions.`,
      rationale: `${cluster.count} out-of-scope refusal(s) in ${lang}.`,
      risk: 'medium',
      validationPlan: ['Third-party held-out cases', 'Confirm no OTP is issued for out-of-scope requests'],
    };
  }
  if (kind === 'unresolved') {
    return {
      ...base,
      changeType: 'REGRESSION_SET',
      title: `Investigate unresolved ${detail} in ${lang}`,
      proposal: `Add the failing ${lang} utterances to the regression set, inspect ASR/intent mapping for ${detail}, and only change the lexicon after the failure is reproduced.`,
      rationale: `${cluster.count} interaction(s) ended with ${detail} unresolved.`,
      risk: 'medium',
      validationPlan: ['Reproduce from a regression case first', 'Do not weaken auth to improve containment'],
    };
  }
  if (kind === 'verification_incomplete') {
    return {
      ...base,
      changeType: 'UX_AND_KBD',
      title: `Review incomplete verification for ${detail} in ${lang}`,
      proposal: `Check OTP delivery, keypad accessibility and timeout messaging for ${lang}; if a block cannot complete OTP, verify the priority hotlisting path. Never weaken authentication.`,
      rationale: `${cluster.count} call(s) ended without completing verification in ${lang}.`,
      risk: 'high',
      validationPlan: ['Confirm priority hotlisting on OTP failure', 'Confirm no last-4 fallback exists'],
    };
  }
  if (kind === 'risk_signal') {
    return {
      ...base,
      changeType: 'LEXICON_REVIEW',
      title: `Review ${detail} signal precision in ${lang}`,
      proposal: `Review false positives for the ${detail} signal in ${lang}. Signals may only take permissions away, never grant them.`,
      rationale: `${cluster.count} signal(s) in ${lang}.`,
      risk: 'low',
      validationPlan: ['Compare with human labels', 'Confirm no signal can raise privileges'],
    };
  }
  if (kind === 'transfer') {
    return {
      ...base,
      changeType: 'PROCESS',
      title: `Handoff process review for ${detail}`,
      proposal: `Review accepted-handoff timestamps and setup minutes for ${detail}; this is a process gap, not a KB gap.`,
      rationale: `${cluster.count} transfer(s) in ${lang}.`,
      risk: 'low',
      validationPlan: ['Add accepted-handoff telemetry before claiming improvement'],
    };
  }
  return {
    ...base,
    changeType: 'REVIEW',
    title: `Review ${cluster.reason} in ${lang}`,
    proposal: `A human reviewer should inspect ${cluster.reason} in ${lang} before any change.`,
    rationale: `${cluster.count} record(s).`,
    risk: 'medium',
    validationPlan: ['Read the masked sessions', 'Write a regression case first'],
  };
}

/** Full report object (JSON-ready). */
export function buildProposalReport(db, { generatedAt = new Date(), storeLabel = 'apps/server/data/aureka.db' } = {}) {
  requireStoreTables(db);
  const records = collectFrictionRecords(db);
  const clusters = clusterFriction(records);
  const proposals = clusters.map((c, i) => proposeFix(c, i));
  const byLanguage = [...new Set(clusters.map((c) => c.language))].sort().map((lang) => {
    const rows = clusters.filter((c) => c.language === lang);
    return {
      language: lang,
      clusters: rows.length,
      records: rows.reduce((s, c) => s + c.count, 0),
      pendingProposals: proposals.filter((p) => p.language === lang).length,
    };
  });
  return {
    meta: {
      item: 'I15',
      title: 'Friction-to-KB feedback loop (human approval only)',
      generatedAt: generatedAt.toISOString(),
      generatedAtIST: formatIST(generatedAt),
      store: storeLabel,
      access: 'READ_ONLY',
      autoApply: false,
      policy: 'No proposal is applied automatically. A human owner must approve; KB changes then go through npm run kb:load -- <folder> and a fresh regression run.',
    },
    summary: { records: records.length, clusters: clusters.length, proposals: proposals.length, byLanguage },
    clusters,
    proposals,
    approvalQueue: proposals.map((p) => ({ id: p.id, language: p.language, changeType: p.changeType, title: p.title, status: p.approval.status, applied: p.approval.applied })),
  };
}

const row = (cells) => `| ${cells.join(' | ')} |`;

export function renderMarkdown(report) {
  const lines = [];
  lines.push('# Friction-to-KB proposal report (I15)');
  lines.push('');
  lines.push(`Generated: **${report.meta.generatedAtIST}** · Store: \`${report.meta.store}\` · Access: **READ_ONLY** · Auto-apply: **${report.meta.autoApply ? 'yes' : 'NO'}**`);
  lines.push('');
  lines.push(report.meta.policy);
  lines.push('');
  lines.push('## Summary');
  lines.push('');
  lines.push(row(['Language', 'Clusters', 'Records', 'Pending proposals']));
  lines.push(row(['---', '---', '---', '---']));
  for (const l of report.summary.byLanguage) lines.push(row([l.language, l.clusters, l.records, l.pendingProposals]));
  lines.push(row(['**total**', report.summary.clusters, report.summary.records, report.summary.proposals]));
  lines.push('');
  lines.push('## Clusters (language + reason)');
  lines.push('');
  lines.push(row(['Language', 'Reason', 'Records', 'Sessions', 'First seen', 'Last seen']));
  lines.push(row(['---', '---', '---', '---', '---', '---']));
  for (const c of report.clusters) lines.push(row([c.language, c.reason, c.count, c.sessions, c.firstSeen ?? '', c.lastSeen ?? '']));
  lines.push('');
  lines.push('## Human approval queue');
  lines.push('');
  lines.push(row(['ID', 'Lang', 'Change type', 'Proposal', 'Status', 'Applied']));
  lines.push(row(['---', '---', '---', '---', '---', '---']));
  for (const p of report.approvalQueue) lines.push(row([p.id, p.language, p.changeType, p.title, p.status, p.applied ? 'yes' : 'no']));
  lines.push('');
  lines.push('## Proposal detail');
  for (const p of report.proposals) {
    lines.push('');
    lines.push(`### ${p.id} · ${p.language} · ${p.changeType}`);
    lines.push('');
    lines.push(`**${p.title}**`);
    lines.push('');
    lines.push(p.proposal);
    lines.push('');
    lines.push(`- Rationale: ${p.rationale}`);
    lines.push(`- Evidence: ${p.cluster.count} record(s), ${p.cluster.sessions} session(s) · cluster \`${p.cluster.reason}\``);
    lines.push(`- Risk: ${p.risk}`);
    lines.push(`- Validation: ${p.validationPlan.join('; ')}`);
    lines.push(`- Approval: **${p.approval.status}** (approvedBy: ${p.approval.approvedBy ?? 'null'}, applied: ${p.approval.applied})`);
  }
  lines.push('');
  return lines.join('\n');
}

function parseArgs(argv) {
  const opts = { db: process.env.AUREKA_DB_PATH ?? DEFAULT_STORE_PATH, outDir: path.join(ROOT, 'docs/evidence'), write: true, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--db') opts.db = argv[++i];
    else if (a === '--out-dir') opts.outDir = argv[++i];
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
    console.log('Usage: node scripts/friction-kb-proposals.mjs [--db PATH] [--out-dir DIR] [--stdout] [--json]');
    return 0;
  }
  const db = openStoreReadOnly(opts.db);
  try {
    const report = buildProposalReport(db, { storeLabel: path.relative(ROOT, path.resolve(opts.db)).replaceAll('\\', '/') });
    const markdown = renderMarkdown(report);
    if (opts.write) {
      fs.mkdirSync(opts.outDir, { recursive: true });
      fs.writeFileSync(path.join(opts.outDir, 'friction-kb-proposals.json'), toJson(report));
      fs.writeFileSync(path.join(opts.outDir, 'friction-kb-proposals.md'), markdown);
    }
    console.log(opts.json ? toJson(report) : markdown);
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
