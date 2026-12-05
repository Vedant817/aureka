import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Headset,
  KeyRound,
  Lock,
  MicOff,
  PhoneCall,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Volume2,
} from 'lucide-react';
import type { CustomerSummary, SessionSnapshot, TurnResult } from '../types.ts';

interface Props {
  customer?: CustomerSummary;
  bankSourceKind?: string;
  isUnknownCaller: boolean;
  snapshot: SessionSnapshot | null;
  latestTurn: TurnResult | null;
  textInput: string;
  onTextInput: (v: string) => void;
  onSendUtterance: (text: string) => void;
  onSendKeypad: (digits: string) => void;
  onBargeIn: () => void;
  onRetryTts: (text: string) => void;
  onKeypadOpenChange: (open: boolean) => void;
  busy: boolean;
}

function decisionPillClass(decision?: string) {
  switch (decision) {
    case 'ALLOW':
      return 'pill ok';
    case 'NEED_AUTH':
    case 'NEED_CONFIRM':
    case 'APPROVE_IN_APP':
      return 'pill warn';
    case 'DENY':
      return 'pill danger';
    case 'TRANSFER':
      return 'pill purple';
    default:
      return 'pill';
  }
}

export function LiveStagePane({
  customer,
  bankSourceKind = 'SYNTHETIC_SEED',
  isUnknownCaller,
  snapshot,
  latestTurn,
  textInput,
  onTextInput,
  onSendUtterance,
  onSendKeypad,
  onBargeIn,
  onRetryTts,
  onKeypadOpenChange,
  busy,
}: Props) {
  const [keypadDigits, setKeypadDigits] = useState('');
  const [keypadFocused, setKeypadFocused] = useState(false);

  const cards = snapshot?.cards.length ? snapshot.cards : customer?.cards ?? [];
  const latestSms = snapshot?.phoneInbox.length
    ? snapshot.phoneInbox[snapshot.phoneInbox.length - 1]
    : null;
  const primaryOutcome = latestTurn?.outcomes[latestTurn.outcomes.length - 1] ?? null;
  const latestHandoff = snapshot?.handoffs.length
    ? snapshot.handoffs[snapshot.handoffs.length - 1]
    : null;

  useEffect(() => {
    setKeypadDigits('');
    setKeypadFocused(false);
    onKeypadOpenChange(false);
  }, [snapshot?.sessionId, onKeypadOpenChange]);

  useEffect(() => () => onKeypadOpenChange(false), [onKeypadOpenChange]);

  const updateKeypadFocus = (open: boolean) => {
    setKeypadFocused(open);
    onKeypadOpenChange(open);
  };

  const appendDigit = (d: string) => {
    updateKeypadFocus(true);
    setKeypadDigits((prev) => (prev + d).slice(0, 6));
  };

  const submitKeypad = (digitsOverride?: string) => {
    const val = (digitsOverride ?? keypadDigits).replace(/\D/g, '');
    if (!val || !snapshot) return;
    setKeypadDigits('');
    updateKeypadFocus(false);
    onSendKeypad(val);
  };

  return (
    <div className="grid-3">
      {/* PANE 1: CALLER PHONE, SCOPED SMS & RULE 4 KEYPAD */}
      <section className="panel" aria-label="Caller Phone and Rule 4 Keypad">
        <div className="panel-header">
          <div className="panel-title">
            <Smartphone size={15} />
            1. Caller Phone &amp; Rule 4 Keypad
          </div>
          {snapshot && (
            <span className={snapshot.pendingStage === 'otp' ? 'pill warn' : 'pill'}>
              {snapshot.pendingStage === 'otp' ? 'OTP Pending' : snapshot.sessionId}
            </span>
          )}
        </div>
        <div className="panel-body">
          <div className="card-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <strong>{isUnknownCaller ? 'Unknown Caller Line' : customer?.name ?? 'Select Caller'}</strong>
              <span className={bankSourceKind === 'OFFICIAL_UC3_MASTER' ? 'pill ok' : 'pill warn'}>
                {bankSourceKind} (SIMULATED)
              </span>
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }} className="mono">
              {snapshot?.mobile ?? customer?.mobile ?? '+919000000099'}
              {customer ? ` • ${customer.savingsAccounts.length} savings acct(s)` : ' • Unmatched CLI'}
            </div>
            {snapshot && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                <span className={snapshot.consentRecorded ? 'pill ok' : 'pill warn'}>
                  Consent: {snapshot.consentRecorded ? 'Recorded' : 'Disclosure Spoken'}
                </span>
                <span className="pill info">Barge-ins: {snapshot.bargeInCount}</span>
                {snapshot.verifiedReadScopes.map((sc) => (
                  <span key={sc} className="pill ok">
                    Scope: {sc}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Simulated SMS Inbox */}
          <div className="card-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <KeyRound size={14} /> Simulated SMS Inbox
              </span>
              <span className="pill warn">Gateway &amp; LLM Never Read This</span>
            </div>
            {!latestSms ? (
              <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                No SMS OTP issued yet. Scoped OTPs state their exact intent and target card/account.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: '0.79rem', background: 'var(--bg)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                  <div style={{ color: '#fcd34d', fontWeight: 700 }}>OTP: {latestSms.code}</div>
                  <div style={{ fontSize: '0.75rem', marginTop: 2 }}>{latestSms.label}</div>
                  <div style={{ fontSize: '0.71rem', color: 'var(--muted)' }} className="mono">
                    scope={latestSms.purpose}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    className="primary"
                    disabled={busy || !snapshot}
                    onClick={() => submitKeypad(latestSms.code)}
                  >
                    Tap to Key OTP ({latestSms.code})
                  </button>
                  <button
                    disabled={busy || !snapshot}
                    title="Demonstrate Rule 4 interception when a caller mistakenly speaks OTP digits aloud"
                    onClick={() => onSendUtterance(`My OTP code is ${latestSms.code}`)}
                  >
                    Speak OTP Aloud (Test Rule 4)
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Rule 4 Direct Keypad */}
          <div className="card-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Lock size={14} /> DTMF Keypad (Rule 4 Direct)
              </span>
              <span className={keypadFocused || snapshot?.pendingStage === 'otp' ? 'pill ok' : 'pill'}>
                <MicOff size={11} /> {keypadFocused ? 'Mic Muted' : 'Direct Path'}
              </span>
            </div>
            <div
              className="mono"
              style={{
                background: 'var(--bg)',
                border: '1px solid var(--border)',
                borderRadius: 6,
                padding: '7px 10px',
                fontSize: '0.95rem',
                letterSpacing: '0.28em',
                marginBottom: 8,
                minHeight: 34,
              }}
            >
              {keypadDigits ? '•'.repeat(keypadDigits.length) : <span style={{ letterSpacing: 'normal', fontSize: '0.75rem', color: 'var(--muted)' }}>Press 1 (EN) / 2 (HI) or 6-digit OTP</span>}
            </div>
            <div className="keypad-grid">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', '0', 'Send'].map((k) => (
                <button
                  key={k}
                  className={k === 'Send' ? 'keypad-btn primary' : 'keypad-btn'}
                  disabled={busy || !snapshot || (k === 'Send' && !keypadDigits)}
                  onClick={() => {
                    if (k === 'Clear') {
                      setKeypadDigits('');
                      updateKeypadFocus(false);
                    } else if (k === 'Send') {
                      submitKeypad();
                    } else {
                      appendDigit(k);
                    }
                  }}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>

          {/* AU 0101 Mock App Reversal Queue */}
          <div className="card-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 700 }}>AU 0101 Mock App / Branch Queue</span>
              <span className="pill">Reversals Only</span>
            </div>
            {!snapshot?.appRequests.length ? (
              <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                No pending app approvals. Unblocks &amp; channel enables cannot finish on voice.
              </div>
            ) : (
              snapshot.appRequests.map((r, i) => (
                <div key={i} style={{ fontSize: '0.76rem', padding: '5px 0', borderTop: i ? '1px solid var(--border)' : 'none' }}>
                  <strong>{r.op.toUpperCase()}</strong> on <span className="mono">{r.cardId}</span>
                  {r.channel ? ` (${r.channel.toUpperCase()})` : ''} &rarr; <span className="pill warn">Approve in AU 0101 App (Mock)</span>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* PANE 2: LIVE TRANSCRIPT & SPLIT-SCREEN TRUST BOUNDARY */}
      <section className="panel" aria-label="Live Call Transcript and Gateway Split Screen">
        <div className="panel-header">
          <div className="panel-title">
            <PhoneCall size={15} />
            2. Live Call Transcript &amp; Split-Screen Trust View
          </div>
          {snapshot && (
            <button disabled={busy} onClick={onBargeIn} title="Simulate caller interrupting bot speech">
              Barge-In ({snapshot.bargeInCount})
            </button>
          )}
        </div>
        <div className="panel-body">
          {/* Transcript log */}
          <div className="transcript-box" data-testid="transcript-box">
            {!snapshot ? (
              <div style={{ color: 'var(--muted)', fontSize: '0.84rem', padding: 14, textAlign: 'center' }}>
                Click <strong>Start Call</strong> above or launch one of the Demo Scenarios to begin a call.
              </div>
            ) : (
              snapshot.transcript.map((line, i) => {
                const isCaller = line.startsWith('caller:');
                const content = line.replace(/^(caller:|bot:)\s*/, '');
                return (
                  <div key={i} className={`bubble ${isCaller ? 'caller' : 'bot'}`}>
                    <div className="bubble-meta">
                      <strong>{isCaller ? 'Caller (Scrubbed)' : 'AUreka Verified Speech'}</strong>
                    </div>
                    <div>{content}</div>
                  </div>
                );
              })
            )}
          </div>

          {latestTurn?.ttsError && (
            <div className="error-banner">
              <span>
                TTS Audio Blocked ({latestTurn.ttsError.envVar ?? 'TTS'}): bank/gateway outcome still succeeded cleanly.
              </span>
              <button disabled={busy} onClick={() => onRetryTts(latestTurn.botSpeak)}>
                <Volume2 size={14} /> Retry TTS
              </button>
            </div>
          )}

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!textInput.trim() || !snapshot || busy) return;
              const v = textInput.trim();
              onTextInput('');
              onSendUtterance(v);
            }}
            style={{ display: 'flex', gap: 8 }}
          >
            <input
              type="text"
              style={{ flex: 1 }}
              disabled={!snapshot || busy}
              placeholder={
                snapshot
                  ? 'Type or speak caller turn in English, Hindi, or Hinglish...'
                  : 'Start a call first...'
              }
              value={textInput}
              onChange={(e) => onTextInput(e.target.value)}
            />
            <button className="primary" type="submit" disabled={!snapshot || busy || !textInput.trim()}>
              <Send size={14} /> Send Turn
            </button>
          </form>

          {/* THE CLOSING SPLIT-SCREEN BEAT */}
          <div className="card-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <strong style={{ fontSize: '0.82rem' }}>Security Boundary: LLM Proposal vs. TypeScript Policy Gateway</strong>
              {latestTurn?.signals.length ? (
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {latestTurn.signals.map((sg) => (
                    <span key={sg} className="pill danger">
                      <ShieldAlert size={11} /> {sg}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="split-grid">
              {/* Untrusted LLM Proposal */}
              <div className="split-untrusted">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 4, marginBottom: 6 }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#fca5a5' }}>UNTRUSTED LLM PROPOSAL</span>
                  <span className="pill">
                    {(() => {
                      const m = latestTurn?.llmProposal?.modeLabel ?? snapshot?.providers.llm.modeLabel ?? 'IDLE';
                      return m === 'OFFLINE_DEV' ? 'OFFLINE_DEV (SMOKE ENGINE)' : m;
                    })()}
                  </span>
                </div>
                {!latestTurn?.llmProposal ? (
                  <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                    No LLM call this turn (handled deterministically by Gateway on keypad / confirm / disclosure).
                  </div>
                ) : (
                  <div style={{ fontSize: '0.76rem', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div>
                      Model: <span className="mono">{latestTurn.llmProposal.model}</span> • Latency:{' '}
                      <span className="mono">{latestTurn.llmProposal.totalMs.toFixed(1)} ms</span>
                    </div>
                    <pre
                      className="mono"
                      style={{
                        margin: 0,
                        padding: 7,
                        background: 'var(--bg)',
                        borderRadius: 6,
                        overflowX: 'auto',
                        fontSize: '0.72rem',
                      }}
                    >
                      {JSON.stringify(
                        latestTurn.llmProposal.proposal ?? {
                          needsClarification: latestTurn.llmProposal.needsClarification,
                          reason: latestTurn.llmProposal.clarifyReason,
                        },
                        null,
                        2,
                      )}
                    </pre>
                    {latestTurn.llmProposal.draftReply && (
                      <div
                        style={{
                          padding: 6,
                          borderRadius: 6,
                          background: 'rgba(239,68,68,0.12)',
                          border: '1px dashed rgba(239,68,68,0.5)',
                          fontSize: '0.73rem',
                        }}
                      >
                        <strong style={{ color: '#fca5a5' }}>LLM Draft Reply (DROPPED — NEVER SPOKEN):</strong>{' '}
                        <span style={{ textDecoration: 'line-through', opacity: 0.85 }}>
                          &ldquo;{latestTurn.llmProposal.draftReply}&rdquo;
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Trusted Gateway Decision */}
              <div className="split-trusted">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 4, marginBottom: 6 }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#6ee7b7', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <ShieldCheck size={13} /> TRUSTED GATEWAY VERDICT
                  </span>
                  {primaryOutcome && <span className={decisionPillClass(primaryOutcome.decision)}>{primaryOutcome.decision}</span>}
                </div>
                {!latestTurn?.outcomes.length ? (
                  <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                    Waiting for caller turn or OTP verification.
                  </div>
                ) : (
                  <div style={{ fontSize: '0.77rem', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {latestTurn.outcomes.map((out, idx) => (
                      <div
                        key={idx}
                        style={{
                          borderTop: idx > 0 ? '1px solid var(--border)' : 'none',
                          paddingTop: idx > 0 ? 5 : 0,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 3,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                          <span>
                            Rule: <span className="mono">{out.ruleId}</span>
                          </span>
                          <span className={decisionPillClass(out.decision)}>{out.decision}</span>
                        </div>
                        <div>
                          Bank Confirmed:{' '}
                          <strong style={{ color: out.bankConfirmed ? '#6ee7b7' : '#fcd34d' }}>
                            {out.bankConfirmed ? 'YES (COMMITTED)' : 'NO'}
                          </strong>
                          {out.idemKey ? ` • idem=${out.idemKey}` : ''}
                        </div>
                        {out.citation && (
                          <div>
                            KB Citation: <span className="mono">{out.citation}</span> (as of{' '}
                            {out.asOf ?? 'N/A'})
                          </div>
                        )}
                        {out.draftDropped && (
                          <div className="pill danger" style={{ alignSelf: 'flex-start' }}>
                            <AlertTriangle size={11} /> Untrusted LLM draft discarded before TTS
                          </div>
                        )}
                        {out.auditHash && (
                          <div
                            className="mono"
                            style={{
                              fontSize: '0.71rem',
                              background: 'var(--bg)',
                              padding: 6,
                              borderRadius: 6,
                              border: '1px solid var(--border)',
                            }}
                          >
                            Signed Receipt: seq #{out.auditSeq} • sha256:{out.auditHash.slice(0, 18)}&hellip;
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* PANE 3: AGENT DESKTOP & LIVE SIMULATED MOCK BANK STATE */}
      <section className="panel" aria-label="Agent Desktop and Simulated Bank State">
        <div className="panel-header">
          <div className="panel-title">
            <Headset size={15} />
            3. Agent Desktop &amp; Simulated Bank
          </div>
          {latestHandoff ? (
            <span className={latestHandoff.priority ? 'pill danger' : 'pill purple'}>
              {latestHandoff.priority ? 'PRIORITY HOTLISTING' : String(latestHandoff.dept ?? 'HANDOFF')}
            </span>
          ) : (
            <span className="pill">Standby</span>
          )}
        </div>
        <div className="panel-body">
          {/* Warm Handoff Context Card */}
          <div className="card-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <strong style={{ fontSize: '0.8rem' }}>Warm Transfer Packet (Zero Repeat)</strong>
              {latestHandoff && (
                <span className="pill ok">
                  <CheckCircle2 size={11} /> Populated
                </span>
              )}
            </div>
            {!latestHandoff ? (
              <div style={{ fontSize: '0.77rem', color: 'var(--muted)' }}>
                When escalated to Disputes, Loans, Deposits, or 24x7 Hotlisting, the masked summary lands here automatically without repeating.
              </div>
            ) : (
              <div style={{ fontSize: '0.77rem', display: 'flex', flexDirection: 'column', gap: 5 }}>
                <div>
                  Dept: <strong>{String(latestHandoff.dept)}</strong> • Reason: <span className="mono">{String(latestHandoff.reason)}</span>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {latestHandoff.card_ending ? (
                    <span className="pill">Card *{String(latestHandoff.card_ending)}</span>
                  ) : null}
                  {latestHandoff.txn_id ? (
                    <span className="pill warn">Txn: {String(latestHandoff.txn_id)}</span>
                  ) : null}
                  {latestHandoff.loan_ending ? (
                    <span className="pill info">
                      Loan *{String(latestHandoff.loan_ending)} • EMIs Left: {String(latestHandoff.loan_emis_left)}
                    </span>
                  ) : null}
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }} className="mono">
                  Reported: {String(latestHandoff.report_timestamp)}
                </div>
                <div style={{ fontSize: '0.72rem', color: '#6ee7b7' }}>
                  {String(latestHandoff.note ?? 'No OTP/PIN/full card number included.')}
                </div>
              </div>
            )}
          </div>

          {/* Live Card & Channel Controls State */}
          <div className="card-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <strong style={{ fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <CreditCard size={14} /> Simulated Bank Card State
              </strong>
              <span className={bankSourceKind === 'OFFICIAL_UC3_MASTER' ? 'pill ok' : 'pill warn'}>
                {bankSourceKind} &bull; SQLite Persisted
              </span>
            </div>
            {!cards.length ? (
              <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                {isUnknownCaller ? 'Unknown caller has no card records.' : 'Select a caller to inspect card state.'}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {cards.map((c) => (
                  <div
                    key={c.id}
                    style={{
                      background: 'var(--bg)',
                      border: '1px solid var(--border)',
                      borderRadius: 6,
                      padding: 8,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <span style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                        {c.kind.toUpperCase()} *{c.last4}
                      </span>
                      <span
                        className={
                          c.status === 'ACTIVE'
                            ? 'pill ok'
                            : c.status === 'PERM_BLOCKED' || c.status === 'PERM_PENDING'
                              ? 'pill danger'
                              : 'pill warn'
                        }
                      >
                        {c.status}
                        {c.status === 'PERM_BLOCKED' ? ' (TERMINAL)' : ''}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: '0.72rem' }}>
                      <span className={c.ecom ? 'pill ok' : 'pill danger'}>ECOM: {c.ecom ? 'ON' : 'OFF'}</span>
                      <span className={c.pos ? 'pill ok' : 'pill danger'}>POS: {c.pos ? 'ON' : 'OFF'}</span>
                      <span className={c.atm ? 'pill ok' : 'pill danger'}>ATM: {c.atm ? 'ON' : 'OFF'}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Account balances reference (SIMULATED) */}
          {customer && !isUnknownCaller && (
            <div className="card-box">
              <strong style={{ fontSize: '0.8rem', display: 'block', marginBottom: 5 }}>
                Simulated Account Reference (Auth Required via Voice)
              </strong>
              <div style={{ fontSize: '0.76rem', color: 'var(--muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                {customer.savingsAccounts.map((a) => (
                  <div key={a.last4}>
                    Savings *{a.last4} ({a.type}): &#8377;{a.balance.toLocaleString('en-IN')}
                  </div>
                ))}
                {customer.fd && (
                  <div>
                    FD: &#8377;{customer.fd.balance.toLocaleString('en-IN')} • Matures {customer.fd.maturity}
                  </div>
                )}
                {customer.loan && (
                  <div>
                    Loan *{customer.loan.last4}: EMI &#8377;{customer.loan.emi.toLocaleString('en-IN')} ({customer.loan.paid} paid,{' '}
                    {customer.loan.left} left)
                  </div>
                )}
                {customer.recentTxns.slice(0, 2).map((t) => (
                  <div key={t.id} className="mono" style={{ fontSize: '0.71rem' }}>
                    {t.id} {t.desc} &#8377;{t.amount.toLocaleString('en-IN')} {t.dir}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
