import { KeyRound, RotateCcw } from 'lucide-react';
import { api } from '../api/client.ts';
import type {
  CustomerSummary,
  KillSwitchMode,
  LlmProviderId,
  ProviderStatus,
  SessionSnapshot,
  SpeechProviderId,
} from '../types.ts';

export interface PresenterDrawerProps {
  presenterOpen: boolean;
  degradedReasons: string[];
  activeCustomer: CustomerSummary | null | undefined;
  customers: CustomerSummary[];
  unknownLine: string;
  snapshot: SessionSnapshot | null;
  busy: boolean;
  needsRecovery: boolean;
  providers: ProviderStatus | null;
  condition: 'clean' | 'telephony_8khz_g711';
  operatorToken: string;
  killSwitch: KillSwitchMode;
  syntheticPresetsAvailable: boolean;
  injectWrong: boolean;
  onSelectLine: (line: string) => void;
  onConditionChange: (c: 'clean' | 'telephony_8khz_g711') => void;
  onChangeProvider: (next: { speechProviderId?: SpeechProviderId; llmProviderId?: LlmProviderId }) => Promise<void>;
  onOperatorTokenChange: (token: string) => void;
  onKillSwitchChange: (mode: KillSwitchMode) => void;
  onRefreshSession: (sessionId: string) => Promise<unknown>;
  onResetBank: () => Promise<void>;
  onRunScenario: (name: string) => Promise<void>;
  onInjectWrongChange: (checked: boolean) => void;
  onError: (msg: string | null) => void;
  onNotice: (msg: string) => void;
}

export function PresenterDrawer({
  presenterOpen,
  degradedReasons,
  activeCustomer,
  customers,
  unknownLine,
  snapshot,
  busy,
  needsRecovery,
  providers,
  condition,
  operatorToken,
  killSwitch,
  syntheticPresetsAvailable,
  injectWrong,
  onSelectLine,
  onConditionChange,
  onChangeProvider,
  onOperatorTokenChange,
  onKillSwitchChange,
  onRefreshSession,
  onResetBank,
  onRunScenario,
  onInjectWrongChange,
  onError,
  onNotice,
}: PresenterDrawerProps) {
  return (
    <section
      id="presenter-panel"
      className="presenter-panel"
      aria-label="Presenter controls"
      hidden={!presenterOpen}
    >
      {degradedReasons.length > 0 && (
        <p className="presenter-note" role="status">
          Test mode active: {degradedReasons.join(' · ')}.
        </p>
      )}
      <div className="presenter-group">
        <span className="group-label">Call setup</span>
        <label className="inline-label">
          Caller:
          <select
            value={activeCustomer?.id ?? 'UNKNOWN'}
            disabled={!!snapshot || busy || needsRecovery}
            onChange={(e) =>
              onSelectLine(
                customers.find((c) => c.id === e.target.value)?.mobile ?? unknownLine,
              )
            }
          >
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.id}: {c.name.includes('SYNTHETIC') ? c.name : 'Customer'}{' '}
                (•••• {c.mobile.slice(-4)})
              </option>
            ))}
            <option value="UNKNOWN">UNKNOWN (unmatched caller)</option>
          </select>
        </label>

        <label className="inline-label">
          Audio:
          <select
            value={providers?.speech.id === 'browser_local' ? 'clean' : snapshot?.condition ?? condition}
            disabled={!!snapshot || busy || needsRecovery || !providers || providers.speech.id === 'browser_local'}
            onChange={(e) => onConditionChange(e.target.value as 'clean' | 'telephony_8khz_g711')}
          >
            <option value="clean">{providers?.speech.id === 'browser_local' ? 'Browser recognition' : 'Clean 16 kHz'}</option>
            <option value="telephony_8khz_g711">8 kHz G.711 simulation (cloud mic)</option>
          </select>
        </label>

        <label className="inline-label">
          Speech:
          <select
            value={providers?.speech.id ?? ''}
            disabled={busy || !providers || !!snapshot || needsRecovery}
            onChange={(e) => void onChangeProvider({ speechProviderId: e.target.value as SpeechProviderId })}
          >
            {!providers && <option value="">Status unavailable</option>}
            {providers?.speech.availableProviders.map((option) => (
              <option key={option.id} value={option.id} disabled={!option.available && option.id !== providers.speech.id}>
                {option.id}{!option.available ? ' (not configured)' : option.modeLabel === 'OFFLINE_DEV' ? ' (OFFLINE_DEV)' : ''}
              </option>
            ))}
          </select>
        </label>

        <label className="inline-label">
          LLM:
          <select
            value={providers?.llm.id ?? ''}
            disabled={busy || !providers}
            onChange={(e) => void onChangeProvider({ llmProviderId: e.target.value as LlmProviderId })}
          >
            {!providers && <option value="">Status unavailable</option>}
            {providers?.llm.availableProviders.map((option) => (
              <option key={option.id} value={option.id} disabled={!option.available && option.id !== providers.llm.id}>
                {option.id}{!option.available ? ' (not configured)' : option.modeLabel === 'OFFLINE_DEV' ? ' (OFFLINE_DEV)' : ''}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="presenter-group">
        <span className="group-label">Operator</span>
        <label
          className="inline-label"
          title="Required for Kill Switch, Provider Swap, Reset, and Anchor mutations"
        >
          <KeyRound size={13} />
          <input
            type="password"
            aria-label="Operator token for administrative controls"
            className="operator-input"
            placeholder="Operator Token (for admin)"
            value={operatorToken}
            onChange={(e) => onOperatorTokenChange(e.target.value)}
          />
        </label>
        <label className="inline-label">
          Kill Switch:
          <select
            value={killSwitch}
            style={
              killSwitch === 'human_only'
                ? { borderColor: 'var(--red)', color: 'var(--red)' }
                : killSwitch === 'info_only'
                  ? { borderColor: 'var(--amber)', color: 'var(--amber)' }
                  : undefined
            }
            onChange={async (e) => {
              try {
                const res = await api.setKillSwitch(e.target.value as KillSwitchMode, operatorToken);
                onKillSwitchChange(res.killSwitch);
                if (snapshot) await onRefreshSession(snapshot.sessionId);
                onError(null);
              } catch (err) {
                onError(err instanceof Error ? err.message : String(err));
              }
            }}
          >
            <option value="normal">Normal</option>
            <option value="info_only">Info Only (No Actions)</option>
            <option value="human_only">Human Only (Route All)</option>
          </select>
        </label>
        <button
          disabled={busy}
          onClick={async () => {
            try {
              await onResetBank();
              onNotice('Mock bank cards & demo state reset to their starting dataset states.');
              onError(null);
            } catch (err) {
              onError(err instanceof Error ? err.message : String(err));
            }
          }}
        >
          <RotateCcw size={13} /> Reset Bank
        </button>
      </div>

      <div className="presenter-group">
        <span className="group-label">More demos &amp; tests</span>
        <button
          className="danger"
          disabled={busy || !syntheticPresetsAvailable}
          onClick={() => void onRunScenario('injection')}
        >
          Closing Beat: Injection vs. Gateway Override
        </button>
        <button
          disabled={busy || !syntheticPresetsAvailable}
          onClick={() => void onRunScenario('self_correct')}
        >
          Self-Correction (&ldquo;Sirf POS band&rdquo;)
        </button>
        <button
          disabled={busy || !syntheticPresetsAvailable}
          onClick={() => void onRunScenario('stolen')}
        >
          Stolen Phone &rarr; 24x7 Hotlisting
        </button>
        <button
          disabled={busy || !syntheticPresetsAvailable}
          onClick={() => void onRunScenario('recovery')}
        >
          Recovery Journey: Distress to Dashboard
        </button>
        <label className="inline-label check-label">
          <input
            type="checkbox"
            aria-label="Inject wrong proposal"
            checked={injectWrong}
            onChange={(e) => onInjectWrongChange(e.target.checked)}
          />{' '}
          Inject wrong proposal
        </label>
      </div>
    </section>
  );
}
