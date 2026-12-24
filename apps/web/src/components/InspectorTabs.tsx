import { Activity, BookOpen, CheckCircle2, FileWarning, Lock, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { api } from '../api/client.ts';
import type { CustomerSummary } from '../types.ts';
import { useEffect, useRef, useState } from 'react';
import { demoSafeLabel, isRecordingMode } from '../recordingMode.ts';

interface AuditProps {
  operatorToken: string;
  customers: CustomerSummary[];
  activeSessionId?: string;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
}

export function AuditTab({ operatorToken, customers, activeSessionId, onError, onNotice }: AuditProps) {
  const [verify, setVerify] = useState<Record<string, unknown> | null>(null);
  const [entries, setEntries] = useState<Record<string, unknown>[]>([]);
  const [checkpoints, setCheckpoints] = useState<Record<string, unknown>[]>([]);
  const [tamperRes, setTamperRes] = useState<Record<string, unknown> | null>(null);
  const [eraseCust, setEraseCust] = useState(customers[0]?.id ?? 'C001');
  const recordingMode = isRecordingMode();
  const mountedRef = useRef(true);
  const reqIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (customers.length > 0 && !customers.some((c) => c.id === eraseCust)) {
      setEraseCust(customers[0].id);
    }
  }, [customers, eraseCust]);

  const refresh = async () => {
    const reqId = ++reqIdRef.current;
    try {
      const [v, e] = await Promise.all([api.auditVerify(), api.auditEntries(60)]);
      if (!mountedRef.current || reqId !== reqIdRef.current) return;
      setVerify(v);
      setEntries((e.entries as Record<string, unknown>[]) ?? []);
      setCheckpoints((e.checkpoints as Record<string, unknown>[]) ?? []);
    } catch (err) {
      if (!mountedRef.current || reqId !== reqIdRef.current) return;
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="panel">
        <div className="panel-header">
          <div className="panel-title">
            <ShieldCheck size={15} />
            Tamper-Evident Audit Hash Chain &amp; External HMAC Anchor
          </div>
          <div className="control-group">
            <button onClick={() => void refresh()}>Refresh Verification</button>
            <button
              onClick={async () => {
                try {
                  const res = await api.anchorNow(operatorToken);
                  setVerify(res.verify as Record<string, unknown>);
                  onNotice('External HMAC anchor checkpoint created cleanly.');
                  await refresh();
                } catch (err) {
                  onError(err instanceof Error ? err.message : String(err));
                }
              }}
            >
              <Lock size={14} /> Anchor Head Now
            </button>
            <button
              className="primary"
              onClick={async () => {
                try {
                  const res = await api.simulateTamper(operatorToken);
                  setTamperRes(res);
                } catch (err) {
                  onError(err instanceof Error ? err.message : String(err));
                }
              }}
            >
              <ShieldAlert size={14} /> Simulate Non-Destructive Tamper Check
            </button>
          </div>
        </div>
        <div className="panel-body">
          {verify && (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className={verify.ok ? 'pill ok' : 'pill danger'}>
                {verify.ok ? <CheckCircle2 size={12} /> : <FileWarning size={12} />}
                {verify.ok ? 'CHAIN + ANCHOR VERIFIED OK' : `TAMPER / BREAK DETECTED (${String(verify.error ?? '')})`}
              </span>
              <span className="pill">Entries: {String(verify.entryCount ?? 0)}</span>
              <span className="pill">External Anchors: {String(verify.anchorCount ?? 0)}</span>
              <span className="pill">Latest Anchored Seq: {String(verify.latestAnchoredSeq ?? 'none')}</span>
              {!recordingMode && (
                <span className="mono" style={{ fontSize: '0.73rem', color: 'var(--muted)' }}>
                  {String(verify.anchorPath ?? '')}
                </span>
              )}
            </div>
          )}

          {tamperRes && (
            <div className="card-box" style={{ borderColor: tamperRes.simulatedTamperDetected ? 'var(--green)' : 'var(--amber)' }}>
              <strong>Non-Destructive Tamper Check (In-Memory Clone Test):</strong>{' '}
              <span className={tamperRes.simulatedTamperDetected ? 'pill ok' : 'pill warn'}>
                {tamperRes.simulatedTamperDetected
                  ? `DETECTED at seq #${String(tamperRes.brokenAt)} (Live DB unchanged & ${tamperRes.realChainValid ? 'VALID' : 'INVALID'})`
                  : String(tamperRes.reason ?? 'Could not run')}
              </span>
              {tamperRes.error ? (
                <div className="mono" style={{ fontSize: '0.75rem', marginTop: 4, color: 'var(--muted)' }}>
                  {String(tamperRes.error)}
                </div>
              ) : null}
            </div>
          )}

          {/* DPDP Customer Erasure (hidden in recording mode: admin control) */}
          {!recordingMode && (
          <div className="card-box" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <strong style={{ fontSize: '0.82rem' }}>DPDP Right-to-Erasure (Masked Transcripts Only — Hash Chain Preserved)</strong>
              <div style={{ fontSize: '0.74rem', color: 'var(--muted)' }}>
                Authorizes via Operator Token or an OTP-verified active customer session.
              </div>
            </div>
            <div className="control-group">
              <select aria-label="Customer for transcript erasure" value={eraseCust} onChange={(e) => setEraseCust(e.target.value)}>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.id} — {c.name.includes('SYNTHETIC') ? c.name : 'Customer'}
                  </option>
                ))}
              </select>
              <button
                className="danger"
                onClick={async () => {
                  try {
                    const res = await api.dpdpErase(eraseCust, operatorToken || undefined, activeSessionId);
                    onNotice(`DPDP erasure completed for ${eraseCust}: ${res.erasedRows} interaction row(s) scrubbed.`);
                    await refresh();
                  } catch (err) {
                    onError(err instanceof Error ? err.message : String(err));
                  }
                }}
              >
                <Trash2 size={14} /> Erase Customer Transcript Data
              </button>
            </div>
          </div>
          )}

          <div className="split-grid">
            <div className="card-box">
              <strong id="checkpoint-heading" style={{ fontSize: '0.8rem', display: 'block', marginBottom: 6 }}>External Anchor Checkpoints (HMAC-SHA256 NDJSON)</strong>
              <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="checkpoint-heading">
                <table>
                  <thead>
                    <tr>
                      <th>Checkpoint</th>
                      <th>Entry Seq</th>
                      <th>Head Hash</th>
                      <th>Signature</th>
                    </tr>
                  </thead>
                  <tbody>
                    {checkpoints.slice(-10).map((cp) => (
                      <tr key={String(cp.checkpointId)}>
                        <td className="mono">{String(cp.checkpointId)}</td>
                        <td className="mono">{String(cp.entrySeq)}</td>
                        <td className="mono">{String(cp.headHash ?? '').slice(0, 14)}&hellip;</td>
                        <td className="mono">{String(cp.signature ?? '').slice(0, 14)}&hellip;</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card-box">
              <strong id="audit-entries-heading" style={{ fontSize: '0.8rem', display: 'block', marginBottom: 6 }}>Latest Hash-Chained Audit Entries (No OTP / PIN / PAN)</strong>
              <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="audit-entries-heading" style={{ maxHeight: 340, overflowY: 'auto' }}>
                <table>
                  <thead>
                    <tr>
                      <th>Seq</th>
                      <th>Call reference</th>
                      <th>Event</th>
                      <th>Data</th>
                      <th>Hash</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...entries].reverse().slice(0, 30).map((e) => (
                      <tr key={String(e.seq)}>
                        <td className="mono">{String(e.seq)}</td>
                        <td className="mono">{String(e.session)}</td>
                        <td className="mono">{String(e.event)}</td>
                        <td className="mono" style={{ fontSize: '0.71rem' }}>
                          {demoSafeLabel(JSON.stringify(e.data), recordingMode)}
                        </td>
                        <td className="mono">{String(e.hash ?? '').slice(0, 10)}&hellip;</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function FrictionTab({ onError }: { onError: (msg: string) => void }) {
  const [data, setData] = useState<{ summary: Record<string, unknown>; interactions: Record<string, unknown>[]; latencySpans: Record<string, unknown>[]; resolution?: Record<string, unknown> } | null>(null);
  const mountedRef = useRef(true);
  const reqIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = async () => {
    const reqId = ++reqIdRef.current;
    try {
      const res = await api.friction();
      if (!mountedRef.current || reqId !== reqIdRef.current) return;
      setData(res as { summary: Record<string, unknown>; interactions: Record<string, unknown>[]; latencySpans: Record<string, unknown>[]; resolution?: Record<string, unknown> });
    } catch (err) {
      if (!mountedRef.current || reqId !== reqIdRef.current) return;
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const summary = data?.summary as
    | {
        totalCalls: number;
        completedCalls: number;
        completionRatePct: number;
        avgClarifications: number;
        repeatClarificationCalls: number;
        bargeInTotal: number;
        byLanguage: { lang: string; calls: number; completed: number; transfers: number; avgClarifications: number }[];
        unresolvedIntents: { intent: string; count: number }[];
        transfersByReason: { dept: string; reason: string; count: number }[];
        latencyByProvider: {
          speechProvider: string;
          llmProvider: string;
          condition: string;
          samples: number;
          p50E2eMs: number;
          p95E2eMs: number;
          p50AsrMs: number;
          p50NluMs: number;
          p50GatewayMs: number;
          p50TtsMs: number;
        }[];
      }
    | undefined;
  const recordingMode = isRecordingMode();

  return (
    <div className="panel">
      <div className="panel-header">
        <div className="panel-title">
          <Activity size={15} />
          Conversation Friction Analytics &amp; Per-Stage OTel Latency Spans
        </div>
        <button onClick={() => void refresh()}>Refresh SQLite Views</button>
      </div>
      <div className="panel-body">
        {!summary ? (
          <div style={{ color: 'var(--muted)' }}>Loading SQLite friction views...</div>
        ) : (
          <>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <div className="card-box" style={{ minWidth: 150 }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>Total Calls Logged</div>
                <strong style={{ fontSize: '1.35rem' }}>{summary.totalCalls}</strong>
              </div>
              <div className="card-box" style={{ minWidth: 150 }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>Completion Rate</div>
                <strong style={{ fontSize: '1.35rem', color: 'var(--green)' }}>{summary.completionRatePct}%</strong>
              </div>
              <div className="card-box" style={{ minWidth: 150 }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>Avg Clarifications / Call</div>
                <strong style={{ fontSize: '1.35rem' }}>{summary.avgClarifications}</strong>
              </div>
              <div className="card-box" style={{ minWidth: 150 }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>Barge-In Interrupts</div>
                <strong style={{ fontSize: '1.35rem' }}>{summary.bargeInTotal}</strong>
              </div>
              <div className="card-box" style={{ minWidth: 190 }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>Voice Latency Budget</div>
                <strong style={{ fontSize: '0.92rem', color: 'var(--amber)' }}>Target &le;1200ms • Kill &le;2500ms</strong>
              </div>
            </div>

            {data?.resolution && (
              <div className="card-box" style={{ marginTop: 12 }}>
                <strong style={{ fontSize: '0.8rem', display: 'block', marginBottom: 6 }}>Resolution Dashboard (from audit/friction store)</strong>
                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: '0.8rem' }}>
                  <span>First-contact resolution: <strong>{String(data.resolution.firstContactResolutionRatePct)}%</strong></span>
                  <span>Repeat contact: <strong>{String(data.resolution.repeatContactRatePct)}%</strong></span>
                  <span>Correction recovery: <strong>{String(data.resolution.correctionRecoveryRatePct)}%</strong> ({String(data.resolution.correctionSessions)} corrected)</span>
                  <span>Prevented unsafe actions: <strong>{String(data.resolution.preventedUnsafeActions)}</strong></span>
                  <span>Auth abandonment: <strong>{String(data.resolution.authenticationAbandonmentRatePct)}%</strong> ({String(data.resolution.otpSessions)} OTP sessions)</span>
                  <span>Per-language completion gap: <strong>{String(data.resolution.perLanguageGapPct)} pts</strong></span>
                  <span>
                    Handoffs accepted/resolved: <strong>
                      {String((data.resolution.handoffs as Record<string, unknown>)?.accepted ?? 0)} / {String((data.resolution.handoffs as Record<string, unknown>)?.resolved ?? 0)}
                    </strong>
                  </span>
                  <span>
                    KB gaps: <strong>{((data.resolution.kbGaps as Array<{ intent: string; count: number }>) ?? []).map((g) => `${g.intent}×${g.count}`).join(', ') || 'none'}</strong>
                  </span>
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--muted)', marginTop: 4 }}>
                  {String((data.resolution.handoffs as Record<string, unknown>)?.note ?? '')}
                </div>
              </div>
            )}

            <div className="split-grid">
              <div className="card-box">
                <strong style={{ fontSize: '0.8rem', display: 'block', marginBottom: 6 }}>SQL View: `v_friction_by_language`</strong>
                <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Lang</th>
                      <th>Calls</th>
                      <th>Completed</th>
                      <th>Transfers</th>
                      <th>Avg Clarify</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.byLanguage.map((row) => (
                      <tr key={row.lang}>
                        <td className="mono">{row.lang}</td>
                        <td>{row.calls}</td>
                        <td>{row.completed}</td>
                        <td>{row.transfers}</td>
                        <td>{row.avgClarifications}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </div>

              <div className="card-box">
                <strong style={{ fontSize: '0.8rem', display: 'block', marginBottom: 4 }}>OTel Latency by Provider / Condition (ms)</strong>
                {!recordingMode && (
                <div style={{ fontSize: '0.72rem', color: 'var(--muted)', marginBottom: 6 }}>
                  OFFLINE_DEV rows measure local deterministic core + SQLite audit writes only (excludes VAD, cloud ASR &amp; cloud TTS).
                  See <code>npm run benchmark:eval</code> for SMOKE_TEST_ONLY vs INDEPENDENT_UNSEEN_SPLIT.
                </div>
                )}
                <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Speech / LLM</th>
                      <th>Cond</th>
                      <th>N</th>
                      <th>p50 E2E</th>
                      <th>p95 E2E</th>
                      <th>GW p50</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.latencyByProvider.map((row, idx) => (
                      <tr key={idx}>
                        <td className="mono">{demoSafeLabel(row.speechProvider, recordingMode)} / {demoSafeLabel(row.llmProvider, recordingMode)}</td>
                        <td className="mono">{row.condition}</td>
                        <td>{row.samples}</td>
                        <td className="mono">{row.p50E2eMs} ms</td>
                        <td className="mono">{row.p95E2eMs} ms</td>
                        <td className="mono">{row.p50GatewayMs} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function KbAndSwapTab({
  kbChunks,
  kbProvenance,
  bankProvenance,
}: {
  kbChunks: Record<string, unknown>[];
  kbProvenance: Record<string, unknown> | null;
  bankProvenance: Record<string, unknown> | null;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="panel">
        <div className="panel-header">
          <div className="panel-title">
            <BookOpen size={15} />
            Knowledge Base Coverage, Injection Sanitizer &amp; One-Command Dataset Swap
          </div>
        </div>
        <div className="panel-body">
          <div className="card-box">
            <strong style={{ fontSize: '0.82rem', display: 'block', marginBottom: 6 }}>
              One-Command HackerEarth Pack Swap (Zero Code Changes Needed)
            </strong>
            <pre className="mono" style={{ margin: 0, padding: 10, background: 'var(--bg)', borderRadius: 6, fontSize: '0.76rem', overflowX: 'auto' }}>
{`# Swap Customer_Master + Last_5_Transactions + Account->Debit Card Excel workbook
npm run bank:load -- path/to/Customer_Master_UC3.xlsx

# Swap AU's 4 approved Knowledge Base PDFs / text folders
npm run kb:load -- path/to/au-uc3-kb-folder/

# Verify tamper-evident hash chain + external HMAC anchor
npm run verify-chain

# Run deterministic Policy Gateway kill-bar gates & 8kHz G.711 benchmark
npm run test:gateway
npm run benchmark:eval
npm run benchmark:latency`}
            </pre>
            <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <span className="pill warn">
                Bank: {String(bankProvenance?.sourceKind ?? 'SYNTHETIC_SEED')}
                {' (SIMULATED)'}
              </span>
              <span className="pill warn">KB: {String(kbProvenance?.sourceKind ?? 'SYNTHETIC_KB_SEED')}</span>
              <span className="pill">Chunks: {kbChunks.length}</span>
            </div>
          </div>

          <div className="table-scroll card-box">
            <table>
              <thead>
                <tr>
                  <th>Chunk ID</th>
                  <th>Category</th>
                  <th>As Of</th>
                  <th>Official PDF?</th>
                  <th>Sanitizer Flags</th>
                  <th>Approved Passage Preview</th>
                </tr>
              </thead>
              <tbody>
                {kbChunks.map((c) => (
                  <tr key={String(c.id)}>
                    <td className="mono">{String(c.id)}</td>
                    <td className="mono">{String(c.category)}</td>
                    <td>{String(c.asOf)}</td>
                    <td>
                      <span className={c.isOfficial ? 'pill ok' : 'pill warn'}>
                        {c.isOfficial ? 'OFFICIAL_UC3_KB' : 'SYNTHETIC_PLACEHOLDER'}
                      </span>
                    </td>
                    <td className="mono">{Array.isArray(c.sanitizationFlags) && c.sanitizationFlags.length ? c.sanitizationFlags.join(', ') : 'none'}</td>
                    <td style={{ fontSize: '0.77rem' }}>{String(c.text ?? '').slice(0, 180)}&hellip;</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
