import { useEffect, useState } from 'react';
import { api, type PrivacyNotice, type ConsentRecordResult } from '../api/client.ts';
import { isRecordingMode } from '../recordingMode.ts';

/**
 * S06 minimal DPDP notice surface, shown before a call starts.
 * Prototype only: records purpose-limited consent in the masked audit log
 * via POST /api/privacy/consent. It does not gate the Start Call button
 * programmatically and is hidden in recording/demo mode (the locked demo
 * journeys call startNewCall directly). The spoken greeting disclosure in
 * the gateway remains the in-call notice.
 */

const FALLBACK_PURPOSES: PrivacyNotice['purposes'] = [
  { id: 'voice_call_processing', label: 'Voice call processing', description: 'Handle your spoken or typed banking request through the policy gateway.' },
  { id: 'call_recording_disclosure', label: 'Call recording / transcript', description: 'Keep a masked transcript and audit record of this call.' },
  { id: 'friction_analytics', label: 'Friction analytics', description: 'Pseudonymised, aggregated service-quality analytics.' },
];

export function ConsentNotice({ onRecorded }: { onRecorded?: (r: ConsentRecordResult) => void }) {
  const [notice, setNotice] = useState<PrivacyNotice>({
    noticeVersion: 'dpdp-notice-v1',
    title: 'Privacy notice — AUreka prototype voice banking (SIMULATED)',
    purposes: FALLBACK_PURPOSES,
  });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .privacyNotice()
      .then((n) => {
        if (!cancelled) setNotice(n);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (isRecordingMode()) return null;

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const record = async (granted: boolean) => {
    setBusy(true);
    setStatus(null);
    try {
      const res = await api.recordConsent({
        granted,
        purposes: granted ? [...selected] : [],
        noticeVersion: notice.noticeVersion,
      });
      setStatus(
        granted
          ? 'Consent recorded for the selected purposes (prototype audit record). You can withdraw at any time.'
          : 'Consent withdrawal recorded (prototype audit record). Automated processing will stop on the call and a human handoff will be offered.',
      );
      onRecorded?.(res);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Could not record consent. You can still start the call; the spoken disclosure applies.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card-box" aria-label="Privacy notice and consent" style={{ margin: '10px 18px 0' }}>
      <strong>{notice.title}</strong>
      <p className="small">
        This prototype processes your call to answer banking questions and check actions. Keypad verification
        digits go straight to the gateway and are never shown to the AI. Choose the purposes you consent to
        before starting a call; declining stops automated processing and offers a human handoff.
      </p>
      <div>
        {notice.purposes.map((p) => (
          <label key={p.id} className="small" style={{ display: 'block', marginTop: 4 }}>
            <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} />{' '}
            <strong>{p.label}</strong> — {p.description}
          </label>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        <button className="primary" disabled={busy || selected.size === 0} onClick={() => void record(true)}>
          Record consent
        </button>
        <button disabled={busy} onClick={() => void record(false)}>
          Decline / withdraw
        </button>
      </div>
      {status && (
        <p className="small" role="status" style={{ marginTop: 6 }}>
          {status}
        </p>
      )}
      <p className="small muted" style={{ marginTop: 4 }}>
        Notice version {notice.noticeVersion}. Prototype notice only — not a certified consent-manager flow.
      </p>
    </section>
  );
}
