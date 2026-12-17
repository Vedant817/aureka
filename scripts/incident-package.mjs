/**
 * S07: breach/incident packaging aid (CERT-In 6-hour + FREE-AI Annex-VI style).
 *
 * Generates incident-package.json + incident-package.md from the masked,
 * hash-chained audit log: a security-event timeline, masked affected scope,
 * and chain-verification status.
 *
 * HONEST LABELLING: this is a PROTOTYPE PACKAGING AID, NOT A FILING. It does
 * not submit anything to CERT-In, the Data Protection Board, or RBI anywhere.
 * A real incident still needs AU's official reporting channels and clocks.
 *
 * Usage:
 *   node scripts/incident-package.mjs [--out <dir>] [--since <iso>] [--until <iso>]
 *                                     [--events a,b,c] [--limit N]
 * DB/anchor paths come from AUREKA_DB_PATH / AUREKA_ANCHOR_PATH (defaults
 * data/aureka.db / data/audit-anchor.ndjson), same as verify-chain.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const SECURITY_EVENTS = new Set([
  'secret_spoken',
  'coaching_escalation',
  'reconcile_needed',
  'intent_superseded_mismatch',
  'perm_terminal_refused',
  'dpdp_consent_withdrawn',
  'dpdp_consent_recorded',
  'dpdp_customer_erased',
  'kill_switch_changed',
  'bank_rejected',
  'bank_unconfirmed',
  'risk_signal',
  'out_of_scope',
  'handoff_unconfirmed',
  'hotlist_escalation',
  'demo_wrong_proposal_injected',
  'intent_rejected',
  'kb_numeric_guard_blocked',
]);

const SECRET_KEY = /^(customerid|mobile|phone|callerline|line|otp|pin|cvv|password|secret|token|code)$/i;

export function publicCallRef(session) {
  const s = String(session ?? '');
  if (s === 'SYSTEM') return 'SYSTEM';
  return `Call-${createHash('sha256').update(s).digest('hex').slice(0, 12)}`;
}

/** Deep-mask raw identifiers/secrets; pseudonyms (PSE-*) and masked data pass through. */
export function maskAuditData(value, depth = 0) {
  if (depth > 8 || value === null || value === undefined) return value ?? null;
  if (Array.isArray(value)) return value.map((v) => maskAuditData(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SECRET_KEY.test(k) ? '[MASKED]' : maskAuditData(v, depth + 1);
    }
    return out;
  }
  return value;
}

export function isSecurityTimelineEntry(entry, filters = {}) {
  if (filters.events && filters.events.size > 0) {
    if (!filters.events.has(entry.event)) return false;
  } else if (!SECURITY_EVENTS.has(entry.event)) {
    return false;
  }
  if (filters.since && entry.ts < filters.since) return false;
  if (filters.until && entry.ts > filters.until) return false;
  return true;
}

export function buildIncidentPackage({ entries, verify, generatedAt = new Date().toISOString(), filters = {} }) {
  const limit = filters.limit && filters.limit > 0 ? filters.limit : 500;
  const timelineAll = entries
    .filter((e) => isSecurityTimelineEntry(e, filters))
    .sort((a, b) => a.seq - b.seq);
  const timeline = timelineAll.slice(-limit).map((e) => ({
    seq: e.seq,
    ts: e.ts,
    event: e.event,
    callRef: publicCallRef(e.session),
    hashPrefix: String(e.hash ?? '').slice(0, 12),
    data: maskAuditData(e.data ?? {}),
  }));

  const callRefs = [...new Set(timeline.map((t) => t.callRef))].sort();
  const eventCounts = {};
  for (const t of timeline) eventCounts[t.event] = (eventCounts[t.event] ?? 0) + 1;
  const pseudoIds = [...new Set(
    timeline
      .map((t) => t.data?.customerPseudoId)
      .filter((v) => typeof v === 'string' && v.length > 0),
  )].sort();

  const head = entries[entries.length - 1] ?? null;
  const incidentId = `INC-${generatedAt.replace(/[^0-9]/g, '').slice(0, 8)}-${head?.seq ?? 'none'}`;

  return {
    kind: 'prototype-incident-package',
    filing: false,
    disclaimer:
      'PROTOTYPE PACKAGING AID — NOT A FILING. Generated locally from the AUreka prototype audit log. ' +
      'No report has been submitted to CERT-In, the Data Protection Board, or RBI. Use official channels and clocks for any real incident.',
    incidentId,
    generatedAt,
    filters: {
      since: filters.since ?? null,
      until: filters.until ?? null,
      events: filters.events ? [...filters.events].sort() : 'security-default',
      limit,
    },
    chainVerification: verify ?? null,
    affectedScope: {
      timelineEntryCount: timeline.length,
      totalAuditEntries: entries.length,
      truncated: timelineAll.length > timeline.length,
      callRefs,
      customerPseudoIds: pseudoIds,
      eventCounts,
      firstTs: timeline[0]?.ts ?? null,
      lastTs: timeline[timeline.length - 1]?.ts ?? null,
    },
    timeline,
  };
}

export function renderIncidentMarkdown(pkg) {
  const s = pkg.affectedScope;
  const lines = [
    `# Incident package ${pkg.incidentId} (prototype packaging aid — not a filing)`,
    '',
    `> ${pkg.disclaimer}`,
    '',
    `Generated: ${pkg.generatedAt}`,
    '',
    '## CERT-In 6-hour oriented fields',
    '',
    `- First/last timeline event (IST source timestamps as stored): ${s.firstTs ?? 'none'} → ${s.lastTs ?? 'none'}`,
    '- Clock note: CERT-In six-hour reporting and DPDP Board intimation clocks are deployment/legal clocks; this package does not start or satisfy them.',
    '- Systems in scope: AUreka prototype only (simulated bank, synthetic data). No production system is represented.',
    `- Timeline entries packaged: ${s.timelineEntryCount} of ${s.totalAuditEntries} total audit entries${s.truncated ? ' (truncated by --limit; timelineCount in JSON is authoritative)' : ''}.`,
    '',
    '## FREE-AI Annex-VI style incident fields',
    '',
    `- Incident ID (local): ${pkg.incidentId}`,
    `- Nature: masked security-relevant audit events (see timeline). Counts by event: ${JSON.stringify(s.eventCounts)}`,
    `- Affected call references (hashed, masked): ${s.callRefs.join(', ') || 'none'}`,
    `- Affected pseudonymous customers: ${s.customerPseudoIds.join(', ') || 'none recorded in timeline'}`,
    '- Containment/impact assessment: NOT determined by this tool — requires human review of the timeline below.',
    '',
    '## Chain verification status',
    '',
    '```json',
    JSON.stringify(pkg.chainVerification, null, 2),
    '```',
    '',
    '## Timeline (masked)',
    '',
    '| Seq | Timestamp | Event | Call ref | Entry hash prefix |',
    '|---|---|---|---|---|',
    ...pkg.timeline.map((t) => `| ${t.seq} | ${t.ts} | ${t.event} | ${t.callRef} | ${t.hashPrefix}… |`),
    '',
    'Full masked event data is in incident-package.json.',
  ];
  return lines.join('\n') + '\n';
}

function parseArgs(argv) {
  const out = { filters: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') out.outDir = argv[++i];
    else if (a === '--since') out.filters.since = argv[++i];
    else if (a === '--until') out.filters.until = argv[++i];
    else if (a === '--limit') out.filters.limit = Number(argv[++i]);
    else if (a === '--events') out.filters.events = new Set(String(argv[++i] ?? '').split(',').map((s) => s.trim()).filter(Boolean));
    else throw new Error(`Unknown argument: ${a}`);
    if ((a === '--out' || a === '--since' || a === '--until' || a === '--limit' || a === '--events') && !argv[i]) {
      throw new Error(`${a} requires a value.`);
    }
  }
  if (out.filters.since && Number.isNaN(Date.parse(out.filters.since))) throw new Error('--since must be an ISO timestamp.');
  if (out.filters.until && Number.isNaN(Date.parse(out.filters.until))) throw new Error('--until must be an ISO timestamp.');
  if (out.filters.limit !== undefined && (!Number.isInteger(out.filters.limit) || out.filters.limit <= 0)) {
    throw new Error('--limit must be a positive integer.');
  }
  return out;
}

async function main() {
  try {
    const { outDir, filters } = parseArgs(process.argv.slice(2));
    const dbPath = process.env.AUREKA_DB_PATH || path.resolve('data/aureka.db');
    const anchorPath = process.env.AUREKA_ANCHOR_PATH || path.resolve('data/audit-anchor.ndjson');
    if (!fs.existsSync(dbPath)) {
      console.error(JSON.stringify({ ok: false, error: `Audit database not found: ${dbPath}` }));
      process.exit(2);
    }
    const { SqliteAuditAndFrictionStore } = await import('@aureka/audit');
    const store = new SqliteAuditAndFrictionStore(dbPath, anchorPath);
    let pkg;
    try {
      pkg = buildIncidentPackage({
        entries: store.listAuditEntries(),
        verify: store.verifyChain(),
        filters,
      });
    } finally {
      store.close();
    }
    const stamp = pkg.generatedAt.replace(/[:.]/g, '-');
    const dir = outDir ? path.resolve(outDir) : path.resolve('data/incident-packages', stamp);
    fs.mkdirSync(dir, { recursive: true });
    const jsonPath = path.join(dir, 'incident-package.json');
    const mdPath = path.join(dir, 'incident-package.md');
    fs.writeFileSync(jsonPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
    fs.writeFileSync(mdPath, renderIncidentMarkdown(pkg), 'utf8');
    console.log(JSON.stringify({
      ok: true,
      kind: pkg.kind,
      filing: pkg.filing,
      incidentId: pkg.incidentId,
      jsonPath,
      mdPath,
      timelineEntryCount: pkg.affectedScope.timelineEntryCount,
      chainOk: pkg.chainVerification?.ok ?? null,
    }));
  } catch (err) {
    console.error(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
    process.exit(2);
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) await main();
