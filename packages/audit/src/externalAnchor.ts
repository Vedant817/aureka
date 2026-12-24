import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { AuditLog, GENESIS_HASH } from './auditLog.ts';
import type { AnchorCheckpoint, AuditEntry, ChainVerificationResult } from './types.ts';

export function computeAnchorHash(body: Omit<AnchorCheckpoint, 'anchorHash' | 'signature'>): string {
  return createHash('sha256')
    .update([body.prevAnchorHash, body.seq, body.anchoredAt, body.entrySeq, body.headHash, body.checkpointId].join('|'))
    .digest('hex');
}

export function safeEqualHex(a: string, b: string): boolean {
  if (!/^[a-f0-9]+$/i.test(a) || !/^[a-f0-9]+$/i.test(b) || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

export function signAnchorHash(anchorHash: string, secret: string): string {
  return createHmac('sha256', secret).update(anchorHash).digest('hex');
}

/**
 * Resolves the anchor HMAC secret.
 * - Rejects any explicitly supplied or env secret shorter than 16 characters.
 * - For file-backed anchor logs without AUREKA_ANCHOR_HMAC_SECRET, persists a stable local secret
 *   beside the anchor file in non-production dev environments so restarts verify consistently.
 */
export function resolveAnchorSecret(
  explicitSecret?: string,
  filePath?: string | null,
): { secret: string; ephemeral: boolean } {
  if (explicitSecret !== undefined) {
    const trimmed = explicitSecret.trim();
    if (trimmed.length < 16) {
      throw new Error('Anchor HMAC secret must be at least 16 characters.');
    }
    return { secret: trimmed, ephemeral: false };
  }

  for (const envName of ['AUREKA_ANCHOR_HMAC_SECRET', 'ANCHOR_SECRET'] as const) {
    const val = process.env[envName]?.trim();
    if (val) {
      if (val.length < 16) {
        throw new Error(`${envName} must be at least 16 characters.`);
      }
      return { secret: val, ephemeral: false };
    }
  }

  if (filePath) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('AUREKA_ANCHOR_HMAC_SECRET is required for file-backed anchors in production.');
    }
    const keyFile = path.join(path.dirname(path.resolve(filePath)), '.anchor-dev-secret');
    if (fs.existsSync(keyFile)) {
      const stored = fs.readFileSync(keyFile, 'utf8').trim();
      if (stored.length >= 16) return { secret: stored, ephemeral: false };
    }
    const generated = randomBytes(32).toString('hex');
    try {
      fs.mkdirSync(path.dirname(keyFile), { recursive: true });
      fs.writeFileSync(keyFile, generated + '\n', { encoding: 'utf8', mode: 0o600 });
      return { secret: generated, ephemeral: false };
    } catch {
      return { secret: generated, ephemeral: true };
    }
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUREKA_ANCHOR_HMAC_SECRET is required in production.');
  }
  return { secret: randomBytes(32).toString('hex'), ephemeral: true };
}

/**
 * Separate write-once append-only external anchor store (NDJSON outside the SQLite app DB).
 * Rewriting or recomputing the hash chain inside SQLite without updating the anchor log
 * is caught immediately by `verifyAgainstEntries`.
 */
export class ExternalAnchorStore {
  readonly filePath: string | null;
  readonly secret: string;
  readonly ephemeralSecret: boolean;
  private memoryCheckpoints: AnchorCheckpoint[] = [];
  private cachedList: AnchorCheckpoint[] | null = null;
  private cachedStamp = '';

  constructor(filePath: string | null, secret?: string) {
    this.filePath = filePath ? path.resolve(filePath) : null;
    if (this.filePath) {
      try {
        fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      } catch {
        this.filePath = path.join(os.tmpdir(), 'aureka', path.basename(this.filePath));
        try { fs.mkdirSync(path.dirname(this.filePath), { recursive: true }); } catch { /* anchor appends surface errors at call time */ }
      }
    }
    const resolved = resolveAnchorSecret(secret, this.filePath);
    this.secret = resolved.secret;
    this.ephemeralSecret = resolved.ephemeral;
  }

  private fileStamp(): string {
    try {
      const st = fs.statSync(this.filePath!);
      return `${st.mtimeMs}:${st.size}`;
    } catch {
      return '';
    }
  }

  list(): AnchorCheckpoint[] {
    if (!this.filePath) return [...this.memoryCheckpoints];
    const stamp = this.fileStamp();
    if (!stamp) return [];
    if (this.cachedList && this.cachedStamp === stamp) return [...this.cachedList];
    const lines = fs
      .readFileSync(this.filePath, 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    this.cachedList = lines.map((l) => JSON.parse(l) as AnchorCheckpoint);
    this.cachedStamp = stamp;
    return [...this.cachedList];
  }

  /** Internal direct reference (no copy): anchorHead must be O(1) amortized — list() copies were O(anchors) per anchor, quadratic at scale (found in 100k-turn soak). */
  private listRef(): AnchorCheckpoint[] {
    if (!this.filePath) return this.memoryCheckpoints;
    this.list();
    return this.cachedList ?? [];
  }

  anchorHead(headEntry: AuditEntry, nowIso = new Date().toISOString()): AnchorCheckpoint {
    const existing = this.listRef();
    const last = existing[existing.length - 1];
    if (last && last.entrySeq === headEntry.seq) {
      if (last.headHash === headEntry.hash) return last;
      throw new Error(`Conflicting headHash for already-anchored entrySeq ${headEntry.seq}`);
    }
    if (last && headEntry.seq < last.entrySeq) {
      throw new Error(`Cannot anchor older entrySeq ${headEntry.seq} behind anchored seq ${last.entrySeq}`);
    }

    const seq = existing.length;
    const prevAnchorHash = last ? last.anchorHash : GENESIS_HASH;
    const body: Omit<AnchorCheckpoint, 'anchorHash' | 'signature'> = {
      checkpointId: `ANC-${String(seq + 1).padStart(5, '0')}`,
      seq,
      anchoredAt: nowIso,
      entrySeq: headEntry.seq,
      headHash: headEntry.hash,
      prevAnchorHash,
    };
    const anchorHash = computeAnchorHash(body);
    const signature = signAnchorHash(anchorHash, this.secret);
    const checkpoint: AnchorCheckpoint = { ...body, anchorHash, signature };

    if (this.filePath) {
      fs.appendFileSync(this.filePath, JSON.stringify(checkpoint) + '\n', { encoding: 'utf8', flag: 'a' });
      if (this.cachedList) {
        this.cachedList.push(checkpoint);
        this.cachedStamp = this.fileStamp();
      }
    } else {
      this.memoryCheckpoints.push(checkpoint);
    }
    return checkpoint;
  }

  verifyAgainstEntries(entries: AuditEntry[]): ChainVerificationResult {
    return verifyChainAgainstAnchor(entries, this.list(), this.secret);
  }

  resetForTests(): void {
    this.cachedList = null;
    this.cachedStamp = '';
    this.memoryCheckpoints = [];
    if (this.filePath && fs.existsSync(this.filePath)) {
      fs.unlinkSync(this.filePath);
    }
  }
}

export function verifyChainAgainstAnchor(
  entries: AuditEntry[],
  anchors: AnchorCheckpoint[],
  secret: string,
): ChainVerificationResult {
  const logCheck = AuditLog.verify(entries);
  if (!logCheck.ok) {
    return {
      ok: false,
      entryCount: entries.length,
      anchorCount: anchors.length,
      latestAnchoredSeq: anchors.length ? anchors[anchors.length - 1].entrySeq : null,
      brokenAt: logCheck.brokenAt,
      error: `Audit hash chain broken at seq=${logCheck.brokenAt}`,
    };
  }

  let prevAnchor = GENESIS_HASH;
  let lastEntrySeq = -1;
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    const expectedAnchorHash = computeAnchorHash({
      checkpointId: a.checkpointId,
      seq: a.seq,
      anchoredAt: a.anchoredAt,
      entrySeq: a.entrySeq,
      headHash: a.headHash,
      prevAnchorHash: a.prevAnchorHash,
    });
    const expectedSig = signAnchorHash(expectedAnchorHash, secret);
    if (a.seq !== i || a.prevAnchorHash !== prevAnchor || a.anchorHash !== expectedAnchorHash) {
      return {
        ok: false,
        entryCount: entries.length,
        anchorCount: anchors.length,
        latestAnchoredSeq: lastEntrySeq >= 0 ? lastEntrySeq : null,
        error: `External anchor chain tampered at checkpoint seq=${i}`,
      };
    }
    if (!safeEqualHex(a.signature, expectedSig)) {
      return {
        ok: false,
        entryCount: entries.length,
        anchorCount: anchors.length,
        latestAnchoredSeq: lastEntrySeq >= 0 ? lastEntrySeq : null,
        error: `External anchor signature mismatch at checkpoint ${a.checkpointId}`,
      };
    }
    if (a.entrySeq <= lastEntrySeq) {
      return {
        ok: false,
        entryCount: entries.length,
        anchorCount: anchors.length,
        latestAnchoredSeq: lastEntrySeq >= 0 ? lastEntrySeq : null,
        error: `Non-monotonic anchored entrySeq ${a.entrySeq} at checkpoint ${a.checkpointId}`,
      };
    }
    const target = entries[a.entrySeq];
    if (!target || target.hash !== a.headHash) {
      return {
        ok: false,
        entryCount: entries.length,
        anchorCount: anchors.length,
        latestAnchoredSeq: a.entrySeq,
        brokenAt: a.entrySeq,
        error: `DB chain head at seq=${a.entrySeq} diverges from external anchor ${a.checkpointId}`,
      };
    }
    prevAnchor = a.anchorHash;
    lastEntrySeq = a.entrySeq;
  }

  return {
    ok: true,
    entryCount: entries.length,
    anchorCount: anchors.length,
    latestAnchoredSeq: lastEntrySeq >= 0 ? lastEntrySeq : null,
  };
}
