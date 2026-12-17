import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AuditLog, canon } from './auditLog.ts';
import { verifyChainAgainstAnchor } from './externalAnchor.ts';
import type { AnchorCheckpoint, AuditEntry } from './types.ts';

/**
 * Signed checkpoint export (S03).
 *
 * Exports the audit-chain head, every anchor checkpoint, and a per-entry
 * HMAC proof for each entry, all under one export signature. The record is
 * deliberately shaped so an EXTERNAL service (independent WORM store or an
 * RFC-3161 timestamp authority) could countersign `exportHash` later:
 * `buildCountersignRequest` produces exactly that request payload and
 * `attachCountersignature` records a receipt against it.
 *
 * Honest limit: no external anchoring exists today. The anchor is still a
 * local HMAC file; this export only makes the head portable so a real
 * countersignature can be attached without changing the chain format.
 */
export interface CheckpointEntryProof {
  seq: number;
  hash: string;
  proof: string;
}

export interface ExternalCountersignature {
  provider: string;
  receiptRef: string;
  receiptHash: string;
  countersignedAt: string;
}

export interface SignedCheckpointExport {
  format: 'aureka-signed-checkpoint';
  formatVersion: 1;
  exportedAt: string;
  entryCount: number;
  anchorCount: number;
  headSeq: number | null;
  headHash: string | null;
  headAnchorHash: string | null;
  /** SHA-256 over the canonical signed core; the value an external service would countersign. */
  exportHash: string;
  signature: string;
  entries: AuditEntry[];
  checkpoints: AnchorCheckpoint[];
  entryProofs: CheckpointEntryProof[];
  countersignature: ExternalCountersignature | null;
}

export interface CountersignRequest {
  format: 'aureka-checkpoint-countersign-request';
  exportHash: string;
  headSeq: number | null;
  headHash: string | null;
  entryCount: number;
  anchorCount: number;
  exportedAt: string;
}

/**
 * Interface a real WORM / RFC-3161 integration would implement. Nothing in
 * this repo calls an external service; `LocalFileCountersigner` below only
 * proves the plumbing with a local receipt file.
 */
export interface ExternalAnchorCountersigner {
  readonly name: string;
  countersign(request: CountersignRequest): Promise<ExternalCountersignature>;
}

function hmacHex(secret: string, payload: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  if (!/^[0-9a-f]*$/i.test(a) || a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

/** Per-entry proof commits to the entry hash AND its canonical payload. */
export function entryProof(entry: AuditEntry, secret: string): string {
  return hmacHex(
    secret,
    [entry.prev, entry.seq, entry.ts, entry.session, entry.event, canon(entry.data), entry.hash].join('|'),
  );
}

function signedCore(input: {
  exportedAt: string;
  entryCount: number;
  anchorCount: number;
  headSeq: number | null;
  headHash: string | null;
  headAnchorHash: string | null;
  entryProofs: CheckpointEntryProof[];
}): string {
  return canon({
    exportedAt: input.exportedAt,
    entryCount: input.entryCount,
    anchorCount: input.anchorCount,
    headSeq: input.headSeq,
    headHash: input.headHash,
    headAnchorHash: input.headAnchorHash,
    entryProofs: input.entryProofs,
  });
}

export function computeExportHash(input: {
  exportedAt: string;
  entryCount: number;
  anchorCount: number;
  headSeq: number | null;
  headHash: string | null;
  headAnchorHash: string | null;
  entryProofs: CheckpointEntryProof[];
}): string {
  return createHash('sha256').update(signedCore(input)).digest('hex');
}

export function buildSignedCheckpointExport(input: {
  entries: AuditEntry[];
  checkpoints: AnchorCheckpoint[];
  secret: string;
  exportedAt?: string;
}): SignedCheckpointExport {
  if (!input.secret || input.secret.length < 16) {
    throw new Error('Signed checkpoint export requires a secret of at least 16 characters.');
  }
  const exportedAt = input.exportedAt ?? new Date().toISOString();
  const entries = input.entries.map((e) => ({ ...e, data: JSON.parse(JSON.stringify(e.data)) as Record<string, unknown> }));
  const checkpoints = input.checkpoints.map((c) => ({ ...c }));
  const entryProofs = entries.map((e) => ({ seq: e.seq, hash: e.hash, proof: entryProof(e, input.secret) }));
  const head = entries[entries.length - 1] ?? null;
  const headAnchor = checkpoints[checkpoints.length - 1] ?? null;
  const core = {
    exportedAt,
    entryCount: entries.length,
    anchorCount: checkpoints.length,
    headSeq: head ? head.seq : null,
    headHash: head ? head.hash : null,
    headAnchorHash: headAnchor ? headAnchor.anchorHash : null,
    entryProofs,
  };
  const exportHash = computeExportHash(core);
  return {
    format: 'aureka-signed-checkpoint',
    formatVersion: 1,
    exportedAt,
    entryCount: entries.length,
    anchorCount: checkpoints.length,
    headSeq: core.headSeq,
    headHash: core.headHash,
    headAnchorHash: core.headAnchorHash,
    exportHash,
    signature: hmacHex(input.secret, exportHash),
    entries,
    checkpoints,
    entryProofs,
    countersignature: null,
  };
}

export function verifySignedCheckpointExport(
  raw: unknown,
  secret: string,
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!secret || secret.length < 16) return { ok: false, errors: ['secret too short'] };
  const exp = raw as SignedCheckpointExport | null;
  if (!exp || typeof exp !== 'object') return { ok: false, errors: ['export is not an object'] };
  if (exp.format !== 'aureka-signed-checkpoint' || exp.formatVersion !== 1) errors.push('unsupported export format/version');
  if (!Array.isArray(exp.entries) || !Array.isArray(exp.checkpoints) || !Array.isArray(exp.entryProofs)) {
    return { ok: false, errors: [...errors, 'entries/checkpoints/entryProofs must be arrays'] };
  }
  if (exp.entryCount !== exp.entries.length) errors.push('entryCount mismatch');
  if (exp.anchorCount !== exp.checkpoints.length) errors.push('anchorCount mismatch');
  if (exp.entryProofs.length !== exp.entries.length) errors.push('entryProofs length mismatch');

  const head = exp.entries[exp.entries.length - 1] ?? null;
  if ((head?.seq ?? null) !== exp.headSeq || (head?.hash ?? null) !== exp.headHash) errors.push('head mismatch');
  const headAnchor = exp.checkpoints[exp.checkpoints.length - 1] ?? null;
  if ((headAnchor?.anchorHash ?? null) !== exp.headAnchorHash) errors.push('headAnchorHash mismatch');

  const chain = verifyChainAgainstAnchor(exp.entries, exp.checkpoints, secret);
  if (!chain.ok) errors.push(chain.error ?? 'chain/anchor verification failed');

  const logOnly = AuditLog.verify(exp.entries);
  if (!logOnly.ok) errors.push(`audit hash chain broken at seq=${logOnly.brokenAt}`);

  for (let i = 0; i < exp.entries.length; i++) {
    const proof = exp.entryProofs[i];
    const entry = exp.entries[i];
    if (!proof || proof.seq !== entry.seq || proof.hash !== entry.hash) {
      errors.push(`entryProof[${i}] seq/hash mismatch`);
      continue;
    }
    if (!safeEqualHex(proof.proof, entryProof(entry, secret))) {
      errors.push(`entryProof[${i}] HMAC mismatch`);
    }
  }

  const expectedHash = computeExportHash({
    exportedAt: exp.exportedAt,
    entryCount: exp.entryCount,
    anchorCount: exp.anchorCount,
    headSeq: exp.headSeq,
    headHash: exp.headHash,
    headAnchorHash: exp.headAnchorHash,
    entryProofs: exp.entryProofs,
  });
  if (!safeEqualHex(exp.exportHash, expectedHash)) errors.push('exportHash mismatch');
  if (!safeEqualHex(exp.signature, hmacHex(secret, exp.exportHash))) errors.push('export signature mismatch');

  if (exp.countersignature !== null && exp.countersignature !== undefined) {
    const c = exp.countersignature;
    if (!c.provider || !c.receiptRef || !/^[0-9a-f]{64}$/i.test(c.receiptHash ?? '') || !c.countersignedAt) {
      errors.push('countersignature receipt is malformed');
    }
  }
  return { ok: errors.length === 0, errors };
}

/** The exact payload an external WORM / RFC-3161 service would countersign. */
export function buildCountersignRequest(exp: SignedCheckpointExport): CountersignRequest {
  return {
    format: 'aureka-checkpoint-countersign-request',
    exportHash: exp.exportHash,
    headSeq: exp.headSeq,
    headHash: exp.headHash,
    entryCount: exp.entryCount,
    anchorCount: exp.anchorCount,
    exportedAt: exp.exportedAt,
  };
}

/**
 * Attaches an external receipt. The receipt must commit to this export's
 * hash (`receiptHash` is validated as a SHA-256 hex digest; a real TSA/WORM
 * receipt would additionally be verified against the provider's key, which
 * this prototype does not do).
 */
export function attachCountersignature(
  exp: SignedCheckpointExport,
  receipt: ExternalCountersignature,
): SignedCheckpointExport {
  if (!receipt.provider.trim() || !receipt.receiptRef.trim()) {
    throw new Error('Countersignature requires provider and receiptRef.');
  }
  if (!/^[0-9a-f]{64}$/i.test(receipt.receiptHash)) {
    throw new Error('Countersignature receiptHash must be a SHA-256 hex digest.');
  }
  if (Number.isNaN(Date.parse(receipt.countersignedAt))) {
    throw new Error('Countersignature countersignedAt must be an ISO timestamp.');
  }
  return { ...exp, countersignature: { ...receipt } };
}

/**
 * Local-file stand-in proving the countersign plumbing end-to-end. This is
 * NOT an independent anchor: the "receipt" is a local HMAC over the export
 * hash written next to the export file. Real deployments would POST
 * `buildCountersignRequest(...)` to a WORM/RFC-3161 service instead.
 */
export class LocalFileCountersigner implements ExternalAnchorCountersigner {
  readonly name = 'local-file-countersigner (NOT independent)';
  private readonly receiptPath: string;
  private readonly secret: string;

  constructor(receiptPath: string, secret: string) {
    if (secret.length < 16) throw new Error('LocalFileCountersigner requires a secret of at least 16 characters.');
    this.receiptPath = receiptPath;
    this.secret = secret;
  }

  async countersign(request: CountersignRequest): Promise<ExternalCountersignature> {
    const countersignedAt = new Date().toISOString();
    const receiptHash = hmacHex(this.secret, canon({ ...request, countersignedAt }));
    const receipt: ExternalCountersignature = {
      provider: this.name,
      receiptRef: `local-receipt:${request.exportHash.slice(0, 16)}`,
      receiptHash,
      countersignedAt,
    };
    fs.mkdirSync(path.dirname(path.resolve(this.receiptPath)), { recursive: true });
    fs.writeFileSync(this.receiptPath, JSON.stringify({ request, receipt }, null, 2) + '\n', 'utf8');
    return receipt;
  }
}

export function writeSignedCheckpointExport(filePath: string, exp: SignedCheckpointExport): void {
  fs.writeFileSync(filePath, JSON.stringify(exp, null, 2) + '\n', 'utf8');
}

export function readSignedCheckpointExport(filePath: string): SignedCheckpointExport {
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as SignedCheckpointExport;
}
