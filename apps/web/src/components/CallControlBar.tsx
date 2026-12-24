import {
  Activity,
  BookOpen,
  Globe,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { Lang, SessionSnapshot } from '../types.ts';

export type WorkspaceTabId = 'stage' | 'audit' | 'friction' | 'kb';

export interface CallControlBarProps {
  snapshot: SessionSnapshot | null;
  needsRecovery: boolean;
  recovering: boolean;
  busy: boolean;
  micActive: boolean;
  asrUsable: boolean;
  vadRms: number;
  recordingMode: boolean;
  lang: Lang;
  bankProvenancePresent: boolean;
  syntheticPresetsAvailable: boolean;
  tab: WorkspaceTabId;
  onStartCall: () => void;
  onEndCall: () => void;
  onToggleMic: () => void;
  onRecoverCall: () => void;
  onChangeLanguage: (lang: Lang) => Promise<void>;
  onRunScenario: (name: string) => void;
  onTabChange: (tab: WorkspaceTabId) => void;
}

export function CallControlBar({
  snapshot,
  needsRecovery,
  recovering,
  busy,
  micActive,
  asrUsable,
  vadRms,
  recordingMode,
  lang,
  bankProvenancePresent,
  syntheticPresetsAvailable,
  tab,
  onStartCall,
  onEndCall,
  onToggleMic,
  onRecoverCall,
  onChangeLanguage,
  onRunScenario,
  onTabChange,
}: CallControlBarProps) {
  return (
    <>
      <section className="call-bar" aria-label="Call controls">
        <div className="call-primary">
          {!snapshot && !needsRecovery ? (
            <button
              className="primary start-btn"
              disabled={busy}
              onClick={onStartCall}
            >
              <Phone size={16} /> Start Call
            </button>
          ) : (
            <>
              <button className="danger" onClick={onEndCall}>
                <PhoneOff size={16} /> End Call
              </button>
              {snapshot && (
                <button
                  onClick={onToggleMic}
                  disabled={!micActive && (needsRecovery || !asrUsable || Boolean(snapshot.inFlightTurns))}
                  className={micActive ? 'primary' : ''}
                >
                  {micActive ? <Mic size={16} /> : <MicOff size={16} />}
                  {micActive
                    ? snapshot.pendingStage === 'otp'
                      ? 'Mic paused for keypad'
                      : 'Mic Live (VAD)'
                    : 'Enable Mic'}
                </button>
              )}
              {(needsRecovery || recovering) && (
                <button onClick={onRecoverCall} disabled={busy || recovering}>
                  <RotateCcw size={16} /> Refresh call state
                </button>
              )}
              {snapshot && (
                <div className="vad-meter-track" title="Live Mic RMS Energy">
                  <div
                    className="vad-meter-fill"
                    style={{
                      width: `${Math.min(100, Math.round(vadRms * 1200))}%`,
                    }}
                  />
                </div>
              )}
            </>
          )}

          {!recordingMode && (
            <label className="inline-label lang-picker">
              <Globe size={15} />
              <span className="lang-label">Language</span>
              <select
                aria-label="Lang:"
                value={snapshot?.lang ?? lang}
                disabled={busy || needsRecovery || Boolean(snapshot?.inFlightTurns)}
                onChange={(e) => void onChangeLanguage(e.target.value as Lang)}
              >
                <option value="en">English</option>
                <option value="hi">हिंदी / Hinglish</option>
              </select>
            </label>
          )}
        </div>

        {!recordingMode && (
          <div className="demo-picker" role="group" aria-label="Locked demo scenarios">
            <span className="demo-picker-label">
              <Sparkles size={12} /> Or try a demo call:
            </span>
            {!syntheticPresetsAvailable && bankProvenancePresent && (
              <span className="small muted">
                For an imported dataset, select a caller and start a call.
              </span>
            )}
            <button
              disabled={busy || !syntheticPresetsAvailable}
              aria-label="Call 1: FD Senior Rate (KB + Honest Refusal)"
              title="Call 1: FD Senior Rate — grounded KB answer and honest refusal"
              onClick={() => onRunScenario('call1')}
            >
              Call 1: FD Senior Rate
            </button>
            <button
              disabled={busy || !syntheticPresetsAvailable}
              aria-label="Call 2: FD Maturity + “Usse” Scope Reuse"
              title="Call 2: FD Maturity — one scoped OTP, follow-up scope reuse"
              onClick={() => onRunScenario('call2')}
            >
              Call 2: FD Maturity
            </button>
            <button
              disabled={busy || !syntheticPresetsAvailable}
              aria-label="Call 3: Fraud Misuse → OTP → Perm Block → Disputes"
              title="Call 3: Fraud misuse — preview, permanent block, disputes handoff"
              onClick={() => onRunScenario('call3')}
            >
              Call 3: Fraud misuse
            </button>
            <button
              disabled={busy || !syntheticPresetsAvailable}
              aria-label="Call 4: Loan EMI & Foreclosure → Loans"
              title="Call 4: Loan EMI — no invented charges, warm handoff to Loans"
              onClick={() => onRunScenario('call4')}
            >
              Call 4: Loan EMI
            </button>
          </div>
        )}
      </section>

      <nav className="tab-nav" aria-label="Workspace views">
        <div className="control-group">
          <button
            type="button"
            aria-pressed={tab === 'stage'}
            aria-label="Live call & gateway"
            className={tab === 'stage' ? 'active-tab' : ''}
            onClick={() => onTabChange('stage')}
          >
            Live call
          </button>
          <button
            type="button"
            aria-pressed={tab === 'audit'}
            aria-label="Audit chain — hash chain & external anchor"
            className={tab === 'audit' ? 'active-tab' : ''}
            onClick={() => onTabChange('audit')}
          >
            <ShieldCheck size={14} /> Audit chain
          </button>
          <button
            type="button"
            aria-pressed={tab === 'friction'}
            aria-label="Friction analytics & OTel latency"
            className={tab === 'friction' ? 'active-tab' : ''}
            onClick={() => onTabChange('friction')}
          >
            <Activity size={14} /> Friction analytics
          </button>
          <button
            type="button"
            aria-pressed={tab === 'kb'}
            aria-label="Knowledge base — coverage & swap CLI"
            className={tab === 'kb' ? 'active-tab' : ''}
            onClick={() => onTabChange('kb')}
          >
            <BookOpen size={14} /> Knowledge base
          </button>
        </div>
      </nav>
    </>
  );
}
