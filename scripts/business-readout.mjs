/**
 * I12 — measured business-impact readout from the audit/friction store.
 *
 * Computes the pilot KPIs that the stored fields actually support:
 * containment (no human transfer), repeat-call rate, transfer reasons,
 * clarification turns, and the derivable latency percentile. Cost per
 * resolved call is NOT stored anywhere in this database; the script says so
 * and only offers a clearly-labelled assumption range from
 * docs/final/BUSINESS-CASE.md.
 *
 * Reads READ-ONLY. The default store is the repo demo/seed database
 * (apps/server/data/aureka.db); use --db or AUREKA_DB_PATH for another copy.
 *
 * Run: node scripts/business-readout.mjs [--db PATH] [--out-dir DIR] [--stdout] [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatIST } from './ist-time.mjs';
import {
  DEFAULT_STORE_PATH,
  openStoreReadOnly,
  readAuditEntries,
  readInteractions,
  requireStoreTables,
  toJson,
} from './lib/audit-store.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 90-day pilot success criteria, copied from docs/final/BUSINESS-CASE.md §90-day pilot design. */
export const PILOT_KPI_TARGETS = [
  { id: 'containment', label: 'Correct-outcome containment vs baseline', target: '>= +3 percentage points', source: 'docs/final/BUSINESS-CASE.md §90-day pilot design' },
  { id: 'unauthorized_actions', label: 'Unauthorized executed actions', target: 'zero', source: 'docs/final/BUSINESS-CASE.md §90-day pilot design' },
  { id: 'repeat_contact', label: 'Repeat-contact rate', target: '-10% relative', source: 'docs/final/BUSINESS-CASE.md §90-day pilot design' },
  { id: 'handoff_minutes', label: 'Handoff setup minutes (median)', target: '-20% median', source: 'docs/final/BUSINESS-CASE.md §90-day pilot design' },
  { id: 'scam_precision', label: 'Scam-pause precision on human-confirmed labels', target: '>= 85%', source: 'docs/final/BUSINESS-CASE.md §90-day pilot design' },
  { id: 'latency', label: 'p95 turn latency', target: 'within existing voice-AI budget', source: 'docs/final/BUSINESS-CASE.md §90-day pilot design' },
];

/** Assumption ranges for the layer/handoff cost memo; NOT measurements. See BUSINESS-CASE.md. */
export const COST_ASSUMPTIONS = {
  layerCostPerContactINR: [0.5, 1.5, 4],
  handoffSetupMinutesSaved: [1, 2, 4],
  humanMinuteCostINR: [8, 15, 25],
  source: 'docs/final/BUSINESS-CASE.md (assumption ranges; the pilot replaces them)',
};

export const REPEAT_WINDOW_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

function pct(arr, p) {
  if (arr.length === 0) return null;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function round(n, digits = 1) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function share(count, total) {
  return total > 0 ? round((count / total) * 100) : 0;
}

function groupCounts(rows, keyFn) {
  const map = new Map();
  for (const row of rows) {
    const key = keyFn(row);
    if (key === null || key === undefined || key === '') continue;
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  return [...map.entries()].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

/** Repeat contacts: a call is a repeat when the same pseudonym called within `windowDays` before it. */
export function repeatContactStats(interactions, windowDays = REPEAT_WINDOW_DAYS) {
  const windowMs = windowDays * DAY_MS;
  const byCustomer = new Map();
  for (const i of interactions) {
    if (!i.customerPseudoId || !i.startedAt) continue;
    const list = byCustomer.get(i.customerPseudoId) ?? [];
    list.push(i);
    byCustomer.set(i.customerPseudoId, list);
  }
  let repeatCalls = 0;
  let repeatCustomers = 0;
  let within24h = 0;
  for (const list of byCustomer.values()) {
    const sorted = [...list].sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt));
    let customerHasRepeat = false;
    for (let idx = 1; idx < sorted.length; idx++) {
      const delta = new Date(sorted[idx].startedAt) - new Date(sorted[idx - 1].startedAt);
      if (delta <= windowMs) {
        repeatCalls++;
        customerHasRepeat = true;
        if (delta <= DAY_MS) within24h++;
      }
    }
    if (customerHasRepeat) repeatCustomers++;
  }
  return {
    windowDays,
    callsWithKnownCustomer: interactions.filter((i) => i.customerPseudoId && i.startedAt).length,
    repeatCalls,
    repeatCustomers,
    repeatRatePct: share(repeatCalls, interactions.length),
    repeatWithin24h: within24h,
  };
}

/** Read the store and compute every derivable KPI plus explicit non-derivable ones. */
export function computeBusinessReadout(db, { dbLabel = 'apps/server/data/aureka.db', generatedAt = new Date() } = {}) {
  requireStoreTables(db);
  const interactions = readInteractions(db);
  const audit = readAuditEntries(db);
  const latency = db.prepare('SELECT e2e_ms FROM latency_spans ORDER BY id ASC').all().map((r) => Number(r.e2e_ms));
  const total = interactions.length;

  const transferred = interactions.filter((i) => i.transferDept !== null || ['transferred', 'handed_off'].includes(i.outcomeStatus));
  const contained = interactions.filter(
    (i) => i.transferDept === null && !['transferred', 'handed_off', 'active', 'needs_otp'].includes(i.outcomeStatus),
  );
  const activeOrIncomplete = interactions.filter((i) => ['active', 'needs_otp'].includes(i.outcomeStatus));

  const completions = groupCounts(interactions, (i) => i.outcomeStatus);
  const byLanguage = groupCounts(interactions, (i) => i.lang).map(({ key: lang, count }) => {
    const rows = interactions.filter((i) => i.lang === lang);
    const containedLang = rows.filter((i) => i.transferDept === null && !['transferred', 'handed_off', 'active', 'needs_otp'].includes(i.outcomeStatus)).length;
    return {
      lang,
      calls: count,
      contained: containedLang,
      containmentRatePct: share(containedLang, count),
      transfers: rows.filter((i) => i.transferDept !== null || ['transferred', 'handed_off'].includes(i.outcomeStatus)).length,
      avgClarifications: round(rows.reduce((s, i) => s + i.clarificationCount, 0) / count, 2),
      avgTurns: round(rows.reduce((s, i) => s + i.turns, 0) / count, 2),
    };
  });

  const handoffs = audit.filter((e) => e.event === 'handoff_request');
  const transferReasons = groupCounts(
    interactions.filter((i) => i.transferDept !== null),
    (i) => `${i.transferDept} | ${i.transferReason ?? 'unspecified'}`,
  ).map(({ key, count }) => {
    const [dept, reason] = key.split(' | ');
    return { dept, reason, count, sharePct: share(count, transferred.length) };
  });
  const handoffReasons = groupCounts(handoffs, (e) => `${e.data?.dept ?? 'unknown'} | ${e.data?.reason ?? 'unspecified'}`).map(({ key, count }) => {
    const [dept, reason] = key.split(' | ');
    return { dept, reason, count };
  });

  const clarificationTotal = interactions.reduce((s, i) => s + i.clarificationCount, 0);
  const clarificationAudit = groupCounts(audit.filter((e) => e.event === 'clarification_requested'), (e) => e.data?.reason ?? 'unspecified');
  const kbClarifications = groupCounts(audit.filter((e) => e.event === 'kb_clarification'), (e) => e.data?.product ?? 'unspecified');
  const unresolvedIntents = groupCounts(interactions, (i) => i.unresolvedIntent);

  const repeat = repeatContactStats(interactions);
  const costMemo = blendedCostMemo(contained.length, transferred.length, total);

  const pilotTargets = PILOT_KPI_TARGETS.map((t) => ({
    ...t,
    demoValue:
      t.id === 'containment'
        ? `${share(contained.length, total)}% contained (no baseline in the demo store)`
        : t.id === 'repeat_contact'
          ? `${repeat.repeatRatePct}% repeat within ${repeat.windowDays}d (no baseline in the demo store)`
          : t.id === 'latency'
            ? `p95 e2e ${pct(latency, 95) === null ? 'n/a' : Math.round(pct(latency, 95))} ms across ${latency.length} spans (offline dev path)`
            : t.id === 'unauthorized_actions'
              ? `${audit.filter((e) => e.event === 'action_receipt' && e.data?.match === true).length} verified action receipts; zero unauthorized is not provable from this store alone`
              : 'NOT DERIVABLE from stored fields',
    status:
      t.id === 'latency'
        ? latency.length > 0 ? 'PARTIAL (demo path only)' : 'NOT DERIVABLE'
        : t.id === 'handoff_minutes' || t.id === 'scam_precision'
          ? 'NOT DERIVABLE (missing accepted-handoff timestamps / human-confirmed labels)'
          : 'NEEDS PILOT BASELINE',
  }));

  const limits = [
    'Containment here means "no human transfer and a terminal AUreka outcome"; it is not proof the outcome was correct. Correct-outcome labels need human review.',
    `Repeat-contact rate is computed from the same pseudonymous customer id within ${repeat.windowDays} days; erased calls lose the pseudonym and drop out.`,
    'The demo store comes from repeated rehearsal runs by a handful of synthetic callers, so its repeat rate reflects rehearsal repetition, not real customer behaviour.',
    'Cost per resolved call is NOT stored: no cost, price, minute or INR fields exist in interactions, audit_entries or latency_spans.',
    'The provider usage ledger (data/provider-usage.db) records characters/units but no INR tariff, so it cannot price a call either.',
    'Scam-pause precision and handoff setup minutes need human-confirmed labels and accepted-handoff timestamps that the store does not record.',
    'Latency spans come from the offline/dev demo path; they are not a live-speech p95 measurement.',
    'This is the demo/seed store, not a pilot cohort, so the pilot targets can only be shown as "needs baseline".',
  ];

  return {
    meta: {
      item: 'I12',
      title: 'Measured business-impact readout',
      generatedAt: generatedAt.toISOString(),
      generatedAtIST: formatIST(generatedAt),
      store: dbLabel,
      access: 'READ_ONLY',
      storeClassification: 'DEMO_SEED_STORE_NOT_A_PILOT_COHORT',
      rowCounts: {
        interactions: total,
        auditEntries: audit.length,
        latencySpans: latency.length,
        handoffRequests: handoffs.length,
      },
    },
    metrics: {
      calls: total,
      distinctCustomers: new Set(interactions.map((i) => i.customerPseudoId).filter(Boolean)).size,
      erasedCalls: interactions.filter((i) => i.erasedAt !== null).length,
      activeOrIncompleteCalls: activeOrIncomplete.length,
      containment: {
        definition: 'No transfer_dept and outcome_status not in transferred/handed_off/active/needs_otp',
        containedCalls: contained.length,
        containmentRatePct: share(contained.length, total),
        transferredCalls: transferred.length,
        transferRatePct: share(transferred.length, total),
      },
      resolution: {
        completedCalls: interactions.filter((i) => i.completed).length,
        completionRatePct: share(interactions.filter((i) => i.completed).length, total),
        outcomeBreakdown: completions.map(({ key, count }) => ({ outcome: key, count, sharePct: share(count, total) })),
      },
      repeatContacts: repeat,
      transferReasons,
      handoffReasons,
      clarificationTurns: {
        totalFromInteractions: clarificationTotal,
        avgPerCall: total > 0 ? round(clarificationTotal / total, 2) : 0,
        callsWithRepeatClarification: interactions.filter((i) => i.repeatClarificationCount > 0).length,
        repeatClarificationTotal: interactions.reduce((s, i) => s + i.repeatClarificationCount, 0),
        auditReasons: clarificationAudit,
        kbClarificationProducts: kbClarifications,
      },
      unresolvedIntents,
      costPerResolvedCall: costMemo,
      latency: {
        samples: latency.length,
        p50E2eMs: pct(latency, 50) === null ? null : Math.round(pct(latency, 50)),
        p95E2eMs: pct(latency, 95) === null ? null : Math.round(pct(latency, 95)),
        note: latency.length > 0 ? 'Offline/dev demo path; not a live-speech measurement.' : 'No latency spans in this store.',
      },
      byLanguage,
    },
    pilotTargets,
    limits,
  };
}

/** Assumption-based memo only. Never presented as a measurement. */
export function blendedCostMemo(resolvedCalls, transferredCalls, totalCalls) {
  const [layerLo, layerMid, layerHi] = COST_ASSUMPTIONS.layerCostPerContactINR;
  const [minLo, minMid, minHi] = COST_ASSUMPTIONS.handoffSetupMinutesSaved;
  const [rateLo, rateMid, rateHi] = COST_ASSUMPTIONS.humanMinuteCostINR;
  const handoff = [minLo * rateLo, minMid * rateMid, minHi * rateHi];
  const transferredTotal = [layerLo + handoff[0], layerMid + handoff[1], layerHi + handoff[2]];
  const denom = totalCalls > 0 ? totalCalls : 1;
  const otherCalls = Math.max(0, totalCalls - resolvedCalls - transferredCalls);
  const blended = [0, 1, 2].map(
    (idx) =>
      (resolvedCalls * [layerLo, layerMid, layerHi][idx] +
        transferredCalls * transferredTotal[idx] +
        otherCalls * [layerLo, layerMid, layerHi][idx]) /
      denom,
  );
  return {
    status: 'NOT_DERIVABLE_FROM_STORE',
    measuredINR: null,
    reason: 'No cost, price, minute or INR field exists in the audit/friction store (or in the provider usage ledger).',
    missingFields: [
      'interactions: no cost/price/minute column',
      'audit_entries: no cost/price column',
      'latency_spans: durations only, no tariff',
      'data/provider-usage.db: characters/units only, no INR price',
    ],
    assumptionMemoINR: {
      classification: 'ESTIMATE_FROM_ASSUMPTIONS_NOT_A_MEASUREMENT',
      source: COST_ASSUMPTIONS.source,
      perResolvedCall: [layerLo, layerMid, layerHi],
      perTransferredCall: transferredTotal,
      blendedPerCall: blended.map((n) => round(n, 2)),
      inputs: COST_ASSUMPTIONS,
    },
    countedCalls: { resolved: resolvedCalls, transferred: transferredCalls, total: totalCalls },
  };
}

const fmt = (n) => (n === null || n === undefined ? 'n/a' : Number(n).toLocaleString('en-IN'));
const row = (cells) => `| ${cells.join(' | ')} |`;

/** Markdown rendering of the readout. */
export function renderMarkdown(r) {
  const m = r.metrics;
  const lines = [];
  lines.push('# AUreka business-impact readout (I12)');
  lines.push('');
  lines.push(`Generated: **${r.meta.generatedAtIST}** · Store: \`${r.meta.store}\` · Access: **${r.meta.access}** · Classification: **${r.meta.storeClassification}**`);
  lines.push('');
  lines.push('Every number below is either **MEASURED** from stored fields or explicitly marked **NOT DERIVABLE** / **ESTIMATE**. There are no invented figures.');
  lines.push('');
  lines.push('## Store coverage');
  lines.push('');
  lines.push(row(['Table', 'Rows']));
  lines.push(row(['---', '---']));
  for (const [k, v] of Object.entries(r.meta.rowCounts)) lines.push(row([k, fmt(v)]));
  lines.push('');
  lines.push('## Headline KPIs');
  lines.push('');
  lines.push(row(['KPI', 'Value', 'Status']));
  lines.push(row(['---', '---', '---']));
  lines.push(row(['Calls', fmt(m.calls), 'MEASURED']));
  lines.push(row(['Distinct (pseudonymous) customers', fmt(m.distinctCustomers), 'MEASURED']));
  lines.push(row(['Containment (no transfer + terminal outcome)', `${m.containment.containedCalls} (${m.containment.containmentRatePct}%)`, 'MEASURED (definition below)']));
  lines.push(row(['Transferred / handed off', `${m.containment.transferredCalls} (${m.containment.transferRatePct}%)`, 'MEASURED']));
  lines.push(row(['Completion (interactions.completed)', `${m.resolution.completedCalls} (${m.resolution.completionRatePct}%)`, 'MEASURED']));
  lines.push(row([`Repeat contacts (${m.repeatContacts.windowDays}d)`, `${m.repeatContacts.repeatCalls} (${m.repeatContacts.repeatRatePct}%)`, 'MEASURED']));
  lines.push(row(['Repeat contacts (24h)', fmt(m.repeatContacts.repeatWithin24h), 'MEASURED']));
  lines.push(row(['Clarification turns (total / avg per call)', `${fmt(m.clarificationTurns.totalFromInteractions)} / ${m.clarificationTurns.avgPerCall}`, 'MEASURED']));
  lines.push(row(['Calls with repeated clarification', fmt(m.clarificationTurns.callsWithRepeatClarification), 'MEASURED']));
  lines.push(row(['p95 turn latency (e2e)', `${fmt(m.latency.p95E2eMs)} ms (${m.latency.samples} spans)`, 'PARTIAL — offline/dev path']));
  lines.push(row(['Cost per resolved call', 'not stored', '**NOT DERIVABLE** (assumption memo below)']));
  lines.push('');
  lines.push('Containment definition: ' + m.containment.definition + '. It means the call stayed in AUreka; it is **not** a correctness label.');
  lines.push('');
  lines.push('## Transfer reasons');
  lines.push('');
  lines.push(row(['Dept', 'Reason', 'Calls', 'Share of transfers']));
  lines.push(row(['---', '---', '---', '---']));
  for (const t of m.transferReasons) lines.push(row([t.dept, t.reason, fmt(t.count), `${t.sharePct}%`]));
  if (m.transferReasons.length === 0) lines.push(row(['(none)', '', '0', '0%']));
  const withDept = m.transferReasons.reduce((s, t) => s + t.count, 0);
  const withoutDept = m.containment.transferredCalls - withDept;
  if (withoutDept > 0) lines.push('', `Note: ${withoutDept} transferred call(s) have no \`transfer_dept\` recorded.`);
  lines.push('');
  lines.push('Audit `handoff_request` reasons (includes priority flag in the raw store):');
  lines.push('');
  lines.push(row(['Dept', 'Reason', 'Events']));
  lines.push(row(['---', '---', '---']));
  for (const t of m.handoffReasons) lines.push(row([t.dept, t.reason, fmt(t.count)]));
  lines.push('');
  lines.push('## Clarification and unresolved intents');
  lines.push('');
  lines.push(row(['Audit clarification reason', 'Count']));
  lines.push(row(['---', '---']));
  for (const c of m.clarificationTurns.auditReasons) lines.push(row([c.key, fmt(c.count)]));
  for (const c of m.clarificationTurns.kbClarificationProducts) lines.push(row([`kb_clarification: ${c.key}`, fmt(c.count)]));
  lines.push('');
  lines.push(row(['Unresolved intent', 'Calls']));
  lines.push(row(['---', '---']));
  for (const u of m.unresolvedIntents) lines.push(row([u.key, fmt(u.count)]));
  if (m.unresolvedIntents.length === 0) lines.push(row(['(none)', '0']));
  lines.push('');
  lines.push('## By language');
  lines.push('');
  lines.push(row(['Lang', 'Calls', 'Contained', 'Containment %', 'Transfers', 'Avg clarifications', 'Avg turns']));
  lines.push(row(['---', '---', '---', '---', '---', '---', '---']));
  for (const l of m.byLanguage) lines.push(row([l.lang, fmt(l.calls), fmt(l.contained), `${l.containmentRatePct}%`, fmt(l.transfers), l.avgClarifications, l.avgTurns]));
  lines.push('');
  lines.push('## Cost per resolved call');
  lines.push('');
  lines.push(`**Status: ${m.costPerResolvedCall.status}.** ${m.costPerResolvedCall.reason}`);
  lines.push('');
  lines.push('Missing fields:');
  for (const f of m.costPerResolvedCall.missingFields) lines.push(`- ${f}`);
  lines.push('');
  const memo = m.costPerResolvedCall.assumptionMemoINR;
  lines.push(`Assumption memo (**${memo.classification}**, source: ${memo.source}):`);
  lines.push('');
  lines.push(row(['Basis', 'Low (₹)', 'Mid (₹)', 'High (₹)']));
  lines.push(row(['---', '---', '---', '---']));
  lines.push(row(['Per contained/resolved call (layer cost only)', ...memo.perResolvedCall.map(fmt)]));
  lines.push(row(['Per transferred call (layer + handoff setup)', ...memo.perTransferredCall.map(fmt)]));
  lines.push(row(['Blended per call', ...memo.blendedPerCall.map(fmt)]));
  lines.push('');
  lines.push('## 90-day pilot KPI targets');
  lines.push('');
  lines.push('Targets are copied from `docs/final/BUSINESS-CASE.md` §90-day pilot design. The demo store is not a pilot cohort and has no matched baseline, so no target can be marked met.');
  lines.push('');
  lines.push(row(['KPI', 'Pilot target', 'Demo-store value', 'Status']));
  lines.push(row(['---', '---', '---', '---']));
  for (const t of r.pilotTargets) lines.push(row([t.label, t.target, t.demoValue, t.status]));
  lines.push('');
  lines.push('## Honest limits');
  lines.push('');
  for (const l of r.limits) lines.push(`- ${l}`);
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
    console.log('Usage: node scripts/business-readout.mjs [--db PATH] [--out-dir DIR] [--stdout] [--json]');
    return 0;
  }
  const db = openStoreReadOnly(opts.db);
  try {
    const readout = computeBusinessReadout(db, {
      dbLabel: path.relative(ROOT, path.resolve(opts.db)).replaceAll('\\', '/'),
    });
    const markdown = renderMarkdown(readout);
    if (opts.write) {
      fs.mkdirSync(opts.outDir, { recursive: true });
      fs.writeFileSync(path.join(opts.outDir, 'business-readout.json'), toJson(readout));
      fs.writeFileSync(path.join(opts.outDir, 'business-readout.md'), markdown);
    }
    if (opts.json) console.log(toJson(readout));
    else {
      console.log(markdown);
      if (opts.write) console.log(`\nWrote ${path.join(opts.outDir, 'business-readout.json')} and business-readout.md`);
    }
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
