/**
 * I09: compliance evidence pack verifier (read-only).
 *
 * Verifies docs/prototype/COMPLIANCE-EVIDENCE-PACK.md against the repo:
 * each control's referenced artifact files must exist, SHA-256 is recomputed
 * for the key evidence artifacts, and the pack must list every control id.
 * Prints a JSON summary to stdout. Writes nothing.
 *
 * Usage:
 *   node scripts/compliance-pack.mjs [--root <dir>]
 * Exit code 0 when every artifact exists and the pack lists all controls,
 * 1 otherwise (the JSON summary is still printed).
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const PACK_PATH = 'docs/prototype/COMPLIANCE-EVIDENCE-PACK.md';
export const STATUSES = ['implemented-prototype', 'partial', 'external-gap'];

/** Mirrors the table in docs/prototype/COMPLIANCE-EVIDENCE-PACK.md. */
export const CONTROLS = [
  {
    id: 'policy-gateway',
    control: 'Deterministic policy gateway is the only authorizer; the model emits typed proposals only (no bank credentials in the model layer)',
    artifacts: ['packages/gateway/src/gateway.ts', 'docs/prototype/SECURITY.md'],
    verification: 'Source read 2026-12-17 (SECURITY.md FREE-AI Rec 14 row; gateway.ts). SHA-256 recomputed by this script at audit time.',
    status: 'implemented-prototype',
  },
  {
    id: 'human-oversight-kill-switch',
    control: 'Human-in-command: confirmation ladder, double-confirm for permanent block, kill switch (normal/info_only/human_only), scam-pause forces handoff; coaching signals can only remove permission',
    artifacts: ['packages/gateway/src/lexicon.ts', 'apps/server/src/app.ts', 'docs/prototype/SECURITY.md'],
    verification: 'Source read 2026-12-17 (SECURITY.md Rec 16/MRM rows; lexicon.ts downgrade-only signals; app.ts kill-switch route).',
    status: 'implemented-prototype',
  },
  {
    id: 'auth-scoped-otp',
    control: 'Voice never authenticates alone: caller-ID match (MOCK) + intent-scoped OTP entered on the keypad only; last-4 is a disambiguator, not a factor; per-call token binds routes/WS; operator tokens with roles compared timing-safely',
    artifacts: ['packages/gateway/src/otp.ts', 'apps/server/src/app.ts'],
    verification: 'Source read 2026-12-17 (otp.ts scopes; app.ts authenticateOperator/per-call token routes).',
    status: 'implemented-prototype',
  },
  {
    id: 'injection-controls',
    control: 'Prompt-injection/adversarial controls: untrusted-proposal schema checks, operator-gated injection toggle blocked by the gateway, supersede cannot resurrect a corrected intent',
    artifacts: ['packages/gateway/src/gateway.ts', 'docs/prototype/SECURITY.md'],
    verification: 'Source read 2026-12-17 (SECURITY.md MRM injection row citing gateway tests). Adversarial coverage is prototype-scale, not a certified red team.',
    status: 'implemented-prototype',
  },
  {
    id: 'ai-disclosure-consent',
    control: 'AI/recording disclosure in the greeting plus server privacy notice and purpose-limited consent recording endpoints (GET /api/privacy/notice, POST /api/privacy/consent)',
    artifacts: ['apps/server/src/app.ts', 'docs/DPIA-NOTE.md'],
    verification: 'Source read 2026-12-24 (app.ts privacy endpoints write pseudonymised dpdp_consent_recorded audit events; the pre-call web ConsentNotice card was removed from the stage UI). Partial: not a certified DPDP consent manager, recorded choice does not gate call start, subject identity unverified on that channel.',
    status: 'partial',
  },
  {
    id: 'incident-packaging',
    control: 'Incident packaging aid builds a masked audit timeline with CERT-In/Annex-VI-style fields from the hash-chained log',
    artifacts: ['scripts/incident-package.mjs', 'docs/prototype/SECURITY.md'],
    verification: 'Source read 2026-12-17 (incident-package.mjs header + buildIncidentPackage). Partial: packaging aid only — explicitly not a filing; official submission clocks/runbook are deployment/legal.',
    status: 'partial',
  },
  {
    id: 'audit-chain-anchor',
    control: 'Hash-chained per-interaction audit log with a local HMAC anchor; chain verification via verify-chain',
    artifacts: ['packages/audit/src/auditLog.ts', 'packages/audit/src/sqliteStore.ts'],
    verification: 'Source read 2026-12-17 (auditLog.ts chain; sqliteStore.ts store/verify). The anchor is a local HMAC file, not independent timestamping (see external-worm-rfc3161).',
    status: 'implemented-prototype',
  },
  {
    id: 'signed-checkpoint-export',
    control: 'Signed checkpoint export: anchor head + per-entry HMAC proofs + one export signature, with a countersign interface for a future external WORM/RFC-3161 service',
    artifacts: ['packages/audit/src/checkpointExport.ts'],
    verification: 'Source read 2026-12-17 (checkpointExport.ts build/verifySignedCheckpointExport, buildCountersignRequest, attachCountersignature). Partial: interface only — no external service is called (LocalFileCountersigner is a local stand-in).',
    status: 'partial',
  },
  {
    id: 'data-minimisation',
    control: 'Data minimisation: Rule-4 scrubber keeps keypad digits and secrets out of transcripts/model context/audit payloads; model sees scrubbed text; handoffs masked with last-4 only; no voiceprints stored',
    artifacts: ['packages/gateway/src/lexicon.ts', 'docs/DPIA-NOTE.md'],
    verification: 'Source read 2026-12-17 (lexicon.ts scrubber; DPIA-NOTE minimisation section). Partial: cloud ASR can hear a spontaneously spoken secret before scrubbing acts (documented residual risk).',
    status: 'partial',
  },
  {
    id: 'retention-erasure',
    control: 'Retention/erasure rule (S13): transcripts and pseudonymous analytics erased on validated request (DELETE /api/privacy/customer/:customerId) or 90-day TTL expiry; masked security events, hash chain and HMAC anchor retained for chain integrity',
    artifacts: ['packages/audit/src/sqliteStore.ts', 'apps/server/src/app.ts', 'docs/DPIA-NOTE.md'],
    verification: 'Source read 2026-12-17 (sqliteStore eraseCustomerData/purgeExpired; app.ts erasure endpoint requires operator role or OTP-verified session + call token; DPIA-NOTE retention table). Partial: chain retention is a documented design choice, not DPDP sign-off.',
    status: 'partial',
  },
  {
    id: 'encrypted-backup',
    control: 'AES-256-GCM encrypted backup/export of the plain-SQLite stores (key from env only, never on the command line; header carries source SHA-256)',
    artifacts: ['scripts/encrypted-backup.mjs', 'docs/DPIA-NOTE.md'],
    verification: 'Source read 2026-12-17 (encrypted-backup.mjs encryptBuffer/decryptBuffer, header checksum verified on decrypt). Backup/export only — the live DB remains plain SQLite (see live-db-encryption).',
    status: 'implemented-prototype',
  },
  {
    id: 'secret-leakage-gates',
    control: 'Pre-commit secret scan and leakage checks; dependency audit note maintained',
    artifacts: ['scripts/scan-secrets.mjs', 'scripts/check-leakage.mjs'],
    verification: 'Source read 2026-12-17 (scripts exist; root package.json scan:secrets / check:leakage scripts).',
    status: 'implemented-prototype',
  },
  {
    id: 'live-db-encryption',
    control: 'Live database encryption at rest (SQLCipher / KMS / hosted encrypted DB)',
    artifacts: ['docs/prototype/SECURITY.md', 'docs/DPIA-NOTE.md'],
    verification: 'Confirmed absent by source read 2026-12-17 (SECURITY.md Known gaps; DPIA-NOTE "does not encrypt the live local SQLite files at rest"). External/deployment-stage gap.',
    status: 'external-gap',
  },
  {
    id: 'india-region-log-pinning',
    control: 'India-region log pinning with CERT-In 180-day log retention',
    artifacts: ['docs/DPIA-NOTE.md', 'docs/prototype/SECURITY.md'],
    verification: 'Confirmed absent by source read 2026-12-17 (DPIA-NOTE "does not pin logs to an India region"; SECURITY.md CERT-In row gap). External/deployment-stage gap.',
    status: 'external-gap',
  },
  {
    id: 'external-worm-rfc3161',
    control: 'External WORM / RFC-3161 countersigning of the audit anchor head by an independent timestamp authority',
    artifacts: ['packages/audit/src/checkpointExport.ts', 'docs/prototype/SECURITY.md'],
    verification: 'Confirmed absent by source read 2026-12-17 (checkpointExport.ts honest-limit header: "no external anchoring exists today"; SECURITY.md Rec 23/24 row). External/deployment-stage gap.',
    status: 'external-gap',
  },
  {
    id: 'vendor-dpas',
    control: 'Vendor data-processing agreements and outsourcing audit/exit clauses for speech/LLM providers',
    artifacts: ['docs/DPIA-NOTE.md', 'docs/prototype/SECURITY.md'],
    verification: 'Confirmed absent by source read 2026-12-17 (DPIA-NOTE: a real deployment needs "a vendor DPA"; SECURITY.md Outsourcing row: vendor clauses are contractual, out of prototype scope). External/legal gap.',
    status: 'external-gap',
  },
];

/** Evidence files whose SHA-256 is always recomputed and reported. */
export const KEY_ARTIFACTS = [
  'docs/prototype/SECURITY.md',
  'docs/DPIA-NOTE.md',
  'docs/prototype/COMPLIANCE-EVIDENCE-PACK.md',
  'scripts/encrypted-backup.mjs',
  'scripts/incident-package.mjs',
  'scripts/compliance-pack.mjs',
  'packages/audit/src/checkpointExport.ts',
  'packages/audit/src/sqliteStore.ts',
  'apps/server/src/app.ts',
];

function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

export function verifyCompliancePack({ rootDir, generatedAt = new Date().toISOString() } = {}) {
  const root = rootDir ? path.resolve(rootDir) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const keySet = new Set(KEY_ARTIFACTS);
  const missing = [];

  const describeArtifact = (rel) => {
    const abs = path.join(root, ...rel.split('/'));
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      missing.push(rel);
      return { path: rel, exists: false, bytes: null, sha256: null };
    }
    const buf = fs.readFileSync(abs);
    return {
      path: rel,
      exists: true,
      bytes: buf.length,
      sha256: keySet.has(rel) ? sha256Hex(buf) : null,
    };
  };

  const controls = CONTROLS.map((c) => ({
    id: c.id,
    control: c.control,
    verification: c.verification,
    status: c.status,
    artifacts: c.artifacts.map(describeArtifact),
  }));

  const packAbs = path.join(root, ...PACK_PATH.split('/'));
  const packText = fs.existsSync(packAbs) ? fs.readFileSync(packAbs, 'utf8') : '';
  const packMissingIds = CONTROLS.filter((c) => !packText.includes(c.id)).map((c) => c.id);

  const byStatus = {};
  for (const c of CONTROLS) byStatus[c.status] = (byStatus[c.status] ?? 0) + 1;

  const keyArtifacts = KEY_ARTIFACTS.map((rel) => {
    const found = controls.flatMap((c) => c.artifacts).find((a) => a.path === rel);
    if (found) return found;
    return describeArtifact(rel);
  });

  return {
    kind: 'aureka-compliance-evidence-pack-verification',
    pack: PACK_PATH,
    generatedAt,
    readOnly: true,
    controls,
    keyArtifacts,
    summary: {
      controlCount: CONTROLS.length,
      byStatus,
      allArtifactsPresent: missing.length === 0,
      missingArtifacts: [...new Set(missing)].sort(),
      packListsAllControls: packMissingIds.length === 0,
      packMissingControlIds: packMissingIds,
    },
  };
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--root') {
      out.rootDir = argv[++i];
      if (!out.rootDir) throw new Error('--root requires a directory.');
    } else {
      throw new Error(`Unknown argument: ${argv[i]}`);
    }
  }
  return out;
}

function main() {
  try {
    const { rootDir } = parseArgs(process.argv.slice(2));
    const result = verifyCompliancePack({ rootDir });
    console.log(JSON.stringify(result, null, 2));
    if (!result.summary.allArtifactsPresent || !result.summary.packListsAllControls) {
      process.exitCode = 1;
    }
  } catch (err) {
    console.error(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
    process.exitCode = 2;
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) main();
