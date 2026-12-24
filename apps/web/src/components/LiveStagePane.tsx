import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CreditCard,
  Headset,
  KeyRound,
  Lock,
  MicOff,
  Send,
  ShieldCheck,
  Smartphone,
  Volume2,
} from "lucide-react";
import type { CustomerSummary, SessionSnapshot, TurnResult } from "../types.ts";
import { demoSafeLabel, isRecordingMode } from "../recordingMode.ts";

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
  onTapLatestSmsKeypad: () => void;
  onSpeakLatestOtpProbe: () => void;
  onBargeIn: () => void;
  onRetryTts: (text: string) => void;
  onKeypadOpenChange: (open: boolean) => void;
  busy: boolean;
  /** Compact I06 accessibility helpers rendered inside the caller pane. */
  accessibilityBar?: ReactNode;
}
const KNOWN_INTENTS = new Set([
  "card_block_temp",
  "card_block_perm",
  "card_unblock",
  "toggle_ecom",
  "toggle_pos",
  "toggle_atm",
  "balance_read",
  "txn_read",
  "card_status_read",
  "fd_maturity_read",
  "loan_read",
  "credit_card_read",
  "relationship_summary_read",
  "cc_min_due",
  "loan_foreclosure",
  "fd_payout_exact",
  "kb_answer",
  "transfer_to_human",
]);

const verdictClass = (decision?: string) =>
  decision === "ALLOW"
    ? "pill ok"
    : decision === "DENY"
      ? "pill danger"
      : decision === "TRANSFER"
        ? "pill purple"
        : "pill warn";
// Script tags describe displayed text, not measured ASR language accuracy.
export function transcriptLanguage(text: string, fallback: string) {
  const latin = /[a-zA-Z]/.test(text);
  const scripts: [RegExp, string][] = [
    [/[\u0a00-\u0a7f]/, "PA"],
    [/[\u0a80-\u0aff]/, "GU"],
    [/[\u0b80-\u0bff]/, "TA"],
    [/[\u0980-\u09ff]/, "BN"],
    [/[\u0900-\u097f]/, "HI"],
  ];
  for (const [pattern, label] of scripts)
    if (pattern.test(text)) return latin ? `${label}-EN` : label;
  return fallback === "hi" ? "HI-EN" : "EN";
}

export function LiveStagePane({
  customer,
  bankSourceKind = "SYNTHETIC_SEED",
  isUnknownCaller,
  snapshot,
  latestTurn,
  textInput,
  onTextInput,
  onSendUtterance,
  onSendKeypad,
  onTapLatestSmsKeypad,
  onSpeakLatestOtpProbe,
  onBargeIn,
  onRetryTts,
  onKeypadOpenChange,
  busy,
  accessibilityBar,
}: Props) {
  // Recording/demo mode hides simulated-code hints and dev test controls.
  const recordingMode = isRecordingMode();
  // Only the count enters the render tree. Values stay in the direct gateway path.
  const digits = useRef("");
  const conversationEndRef = useRef<HTMLDivElement | null>(null);
  const keypadDetailsRef = useRef<HTMLDetailsElement | null>(null);
  const [digitCount, setDigitCount] = useState(0);
  const [keypadFocused, setKeypadFocused] = useState(false);
  const [keypadExpanded, setKeypadExpanded] = useState(
    () => snapshot?.pendingStage === "otp",
  );
  const [now, setNow] = useState(() => Date.now());
  const pending = snapshot?.pendingStage === "otp";
  const sms = snapshot?.phoneInbox.at(-1),
    outcome = latestTurn?.outcomes.at(-1),
    handoff = snapshot?.handoffs.at(-1);
  const cards = snapshot?.cards.length
    ? snapshot.cards
    : (customer?.cards ?? []);
  const turns = snapshot?.turnsHistory ?? [];
  const name = isUnknownCaller
    ? "Unmatched caller"
    : customer?.name.includes("SYNTHETIC")
      ? customer.name
      : customer
        ? `Customer ${customer.id}`
        : "Ready for a call";
  const mode =
    latestTurn?.llmProposal?.modeLabel ??
    snapshot?.providers.llm.modeLabel ??
    "IDLE";
  const expired = pending && sms && now - sms.at >= 120000;
  const invalidated =
    latestTurn?.signals.some(
      (s) => s === "otp_spoken" || s === "pin_cvv_spoken",
    ) || /invalidat|locked/.test(outcome?.reason ?? "");
  const verified =
    !!snapshot?.verifiedReadScopes.length ||
    latestTurn?.auditTail.some(
      (e) =>
        e.event === "keypad" &&
        (e.data as Record<string, unknown>)?.result === "ok",
    );
  const otpState = invalidated
    ? "INVALIDATED"
    : expired
      ? "EXPIRED"
      : digitCount
        ? "ENTERED"
        : pending
          ? "WAITING"
          : verified
            ? "VERIFIED"
            : "IDLE";
  useEffect(() => {
    digits.current = "";
    setDigitCount(0);
    setKeypadFocused(false);
    const openForOtp = snapshot?.pendingStage === "otp";
    setKeypadExpanded(openForOtp);
    onKeypadOpenChange(openForOtp);
  }, [snapshot?.sessionId, snapshot?.pendingStage, onKeypadOpenChange]);
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [pending]);
  useEffect(() => () => onKeypadOpenChange(false), [onKeypadOpenChange]);
  // Keep the newest turn in view inside the phone's conversation area.
  useEffect(() => {
    if (!snapshot?.transcript.length) return;
    conversationEndRef.current?.scrollIntoView({ block: "nearest" });
  }, [snapshot?.sessionId, snapshot?.transcript.length]);
  // When an OTP step opens the keypad, bring it into view (phone pane scrolls
  // only if its footer does not fit). Pending OTPs keep the keypad open via
  // the summary click guard below.
  useEffect(() => {
    if (keypadExpanded) keypadDetailsRef.current?.scrollIntoView({ block: "nearest" });
  }, [keypadExpanded]);
  const focusKeypad = (open: boolean) => {
    setKeypadFocused(open);
    onKeypadOpenChange(open || keypadExpanded);
  };
  const submit = (override?: string) => {
    const value = override ?? digits.current;
    if (!snapshot || !value || busy) return;
    if (pending && value.length !== 6) return;
    digits.current = "";
    setDigitCount(0);
    focusKeypad(false);
    onSendKeypad(value);
  };
  let callerTurn = 0;

  return (
    <div className="call-workspace">
      <section className="panel caller-workspace phone-frame" aria-label="Caller workspace">
        <div className="phone-status" aria-hidden="true">
          <span>9:41</span>
          <span>AU voice</span>
          <span>5G</span>
        </div>
        <div className="panel-header">
          <div>
            <p className="eyebrow">01 / Caller</p>
            <h2>
              <Smartphone size={20} /> A conversation, protected
            </h2>
          </div>
          <span className={pending ? "pill warn" : "pill"}>
            {pending ? "OTP Pending" : snapshot ? "Call active" : "Ready"}
          </span>
        </div>
        <div className={`panel-body phone-body${keypadExpanded ? " keypad-open" : ""}`}>
          <div className="caller-identity">
            <div>
              <strong>{name}</strong>
              <p className="muted small">
                {snapshot || customer
                  ? `Line •••• ${(snapshot?.mobile ?? customer?.mobile ?? "").slice(-4)}`
                  : "Choose a caller, then start or select a demo."}
              </p>
            </div>
            <span className="pill warn">{bankSourceKind} (SIMULATED)</span>
          </div>
          {snapshot && (
            <div className="badge-row">
              <span className="pill">
                {snapshot.consentRecorded
                  ? "Consent: Recorded"
                  : "Disclosure Spoken"}
              </span>
              {snapshot.verifiedReadScopes.map((scope) => (
                <span className="pill ok" key={scope}>
                  Scope: {scope}
                </span>
              ))}
            </div>
          )}

          <div className="conversation-scroll">
            <div className="section-heading">
              <h3>Live transcript</h3>
              {snapshot && (
                <button
                  type="button"
                  className="barge-btn"
                  onClick={onBargeIn}
                  title="Stop speech and record an interruption"
                >
                  Barge-In ({snapshot.bargeInCount})
                </button>
              )}
            </div>
            {snapshot?.lastHeard?.text && (
              <p className="small muted">
                Heard before interruption ({snapshot.lastHeard.source.replaceAll('_', ' ')}): {snapshot.lastHeard.text}
              </p>
            )}
            <div
              className="transcript-box"
              data-testid="transcript-box"
              role="log"
              aria-label="Scrubbed call transcript"
              aria-live="polite"
              aria-relevant="additions text"
              tabIndex={0}
            >
              {!snapshot && (
                <div className="empty-state">
                  <ShieldCheck size={32} />
                  <h3>Every action has a policy check.</h3>
                  <p>
                    Press <strong>Start Call</strong> or pick a demo above.
                    You will see the caller&apos;s words and the gateway&apos;s
                    decisions side by side.
                  </p>
                </div>
              )}
              {snapshot?.transcript.map((line, index) => {
                const caller = line.startsWith("caller:");
                if (caller) callerTurn++;
                const content = line.replace(/^(caller:|bot:)\s*/, ""),
                  related = turns.find((t) => t.turn === callerTurn);
                return (
                  <article
                    className={`bubble ${caller ? "caller" : "bot"}`}
                    key={index}
                  >
                    <div className="bubble-meta">
                      <strong>
                        {caller ? "Caller (Scrubbed)" : "AUreka Verified Speech"}
                      </strong>
                      <span
                        className="language-tag"
                        title="Displayed-text script/language tag"
                      >
                        {transcriptLanguage(
                          content,
                          related?.lang ?? snapshot.lang,
                        )}
                      </span>
                      <span>
                        {callerTurn ? `Turn ${callerTurn}` : "Welcome"} ·{" "}
                        {caller ? "Received" : "Approved output"}
                      </span>
                    </div>
                    <p>{content}</p>
                  </article>
                );
              })}
            </div>
            <div ref={conversationEndRef} aria-hidden="true" />
            {snapshot?.pendingPreview && (
              <div className="card-box extra-card" aria-label="Action preview">
                <strong>
                  Action preview — {snapshot.pendingPreview.cardKind} ending{" "}
                  {snapshot.pendingPreview.last4}
                </strong>
                <table className="small" style={{ width: "100%", marginTop: 8 }}>
                  <thead>
                    <tr>
                      <th align="left">Channel</th>
                      <th align="left">Before</th>
                      <th align="left">After</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(
                      [
                        ["ATM", snapshot.pendingPreview.before.atm, snapshot.pendingPreview.after.atm],
                        ["POS", snapshot.pendingPreview.before.pos, snapshot.pendingPreview.after.pos],
                        ["ECOM", snapshot.pendingPreview.before.ecom, snapshot.pendingPreview.after.ecom],
                        ["Status", snapshot.pendingPreview.before.status, snapshot.pendingPreview.after.status],
                      ] as const
                    ).map(([label, b, a]) => (
                      <tr key={label}>
                        <td>{label}</td>
                        <td>{String(b)}</td>
                        <td>{String(a)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {(snapshot?.pendingStage === "confirm1" || snapshot?.pendingStage === "confirm2") && (() => {
              const isPermBlock = snapshot.pendingPreview?.op === "block_perm" || snapshot.pendingStage === "confirm2";
              const isFinalStep = snapshot.pendingStage === "confirm2";
              return (
                <div
                  className={`card-box extra-card confirm-action-card${isPermBlock ? " is-destructive" : ""}`}
                  aria-label="Confirmation controls"
                >
                  <div className="section-heading">
                    <strong>
                      {isFinalStep
                        ? "Step 2 of 2 — Final irreversible check"
                        : isPermBlock
                          ? "Step 1 of 2 — Review before confirming"
                          : "Confirm action"}
                    </strong>
                    <span className={isPermBlock ? "pill danger" : "pill warn"}>
                      {isFinalStep ? "Irreversible" : "Awaiting confirmation"}
                    </span>
                  </div>
                  <p className="small muted">
                    {isPermBlock
                      ? "Permanent blocking cannot be undone and requires a replacement card. If your card is only misplaced, cancel here and ask for a temporary block instead."
                      : "Nothing changes on your card until you confirm."}
                  </p>
                  <div className="confirm-actions">
                    <button
                      type="button"
                      className={isPermBlock ? "danger" : "primary"}
                      disabled={busy}
                      onClick={() => onSendUtterance("yes")}
                    >
                      {isFinalStep
                        ? "Yes, permanently block"
                        : isPermBlock
                          ? "Yes, continue to final check"
                          : "Yes, confirm"}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onSendUtterance("no")}
                    >
                      {isPermBlock ? "Cancel — keep card unchanged" : "Cancel — change nothing"}
                    </button>
                  </div>
                </div>
              );
            })()}
            {snapshot?.lastSuperseded && (
              <div className="card-box extra-card" aria-label="Request changed">
                <strong>Request changed</strong>
                <p className="small">
                  Previous: {snapshot.lastSuperseded.from}
                  <br />
                  Updated: {snapshot.lastSuperseded.to}
                </p>
                <p className="small muted">
                  Old verification code cancelled — a fresh code applies to the updated request.
                </p>
              </div>
            )}
            {snapshot?.lastKbWhy && (
              <div className="card-box extra-card why-card" aria-label="Why this answer">
                <strong>Why this answer?</strong>
                <p className="small">
                  {snapshot.lastKbWhy.document} · effective {snapshot.lastKbWhy.asOf}
                </p>
                <p className="small muted">
                  {[
                    snapshot.lastKbWhy.conditions.tenure ? `Tenure: ${snapshot.lastKbWhy.conditions.tenure}` : "Tenure: not asked yet",
                    snapshot.lastKbWhy.conditions.segment ? `Segment: ${snapshot.lastKbWhy.conditions.segment}` : null,
                    snapshot.lastKbWhy.conditions.amount !== undefined ? `Amount: ₹${snapshot.lastKbWhy.conditions.amount.toLocaleString("en-IN")}` : null,
                    snapshot.lastKbWhy.conditions.nonCallable !== undefined
                      ? `Callable: ${snapshot.lastKbWhy.conditions.nonCallable ? "Non-callable" : "Callable"}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <p className="small">“{snapshot.lastKbWhy.passage}”</p>
                {snapshot.lastKbWhy.conflicts && snapshot.lastKbWhy.conflicts.length > 0 && (
                  <p className="small" style={{ color: "var(--red)" }}>
                    Conflicting sources ({snapshot.lastKbWhy.conflicts.join(", ")}) — no rate was guessed; transferred instead.
                  </p>
                )}
              </div>
            )}
            {snapshot?.caseSummary && (
              <div className="card-box extra-card" aria-label="Case continuity">
                <strong>Case {snapshot.caseSummary.caseRef}</strong>
                <p className="small">
                  {snapshot.caseSummary.doneActions.length > 0 &&
                    `Done earlier: ${snapshot.caseSummary.doneActions.slice(-3).map((d) => d.label).join("; ")}. `}
                  {snapshot.caseSummary.pendingDisputes.length > 0 &&
                    `Dispute ${snapshot.caseSummary.pendingDisputes[snapshot.caseSummary.pendingDisputes.length - 1].txnId} still pending. `}
                  {snapshot.caseSummary.handoffs.length > 0 &&
                    `Last handoff: ${snapshot.caseSummary.handoffs[snapshot.caseSummary.handoffs.length - 1].dept}.`}
                </p>
                <p className="small muted">
                  Earlier verification does not carry over — sensitive actions on this call need a fresh code.
                </p>
              </div>
            )}
            {snapshot?.tasks && snapshot.tasks.length > 0 && (
              <div className="card-box extra-card" aria-label="Task list">
                <strong>Tasks</strong>
                <ol className="small" style={{ margin: "8px 0 0", paddingLeft: 18 }}>
                  {snapshot.tasks.map((t) => (
                    <li key={t.id}>
                      {t.label}{" "}
                      <span className={t.status === "done" ? "pill ok" : t.status === "cancelled" ? "pill danger" : "pill warn"}>
                        {t.status === "awaiting" ? "awaiting OTP" : t.status}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>

          {!recordingMode && latestTurn?.ttsError && (
            <div className="error-banner" role="alert">
              <span>
                Speech delivery blocked. Review the gateway outcome separately.
              </span>
              <button
                disabled={busy}
                onClick={() => onRetryTts(latestTurn.botSpeak)}
              >
                <Volume2 size={15} /> Retry TTS
              </button>
            </div>
          )}
          <form
            className="turn-composer"
            onSubmit={(e) => {
              e.preventDefault();
              if (!textInput.trim() || !snapshot || busy) return;
              const value = textInput.trim();
              onTextInput("");
              onSendUtterance(value);
            }}
          >
            <label className="sr-only" htmlFor="caller-turn">
              Caller utterance
            </label>
            <input
              id="caller-turn"
              disabled={!snapshot || busy}
              placeholder={
                snapshot
                  ? "Type or speak caller turn in English, Hindi, or Hinglish..."
                  : "Start a call first..."
              }
              value={textInput}
              onChange={(e) => onTextInput(e.target.value)}
            />
            <button
              className="primary"
              type="submit"
              disabled={!snapshot || busy || !textInput.trim()}
            >
              <Send size={16} /> Send Turn
            </button>
          </form>
          <p className="small muted safety-hint">
            Never say a verification code, PIN, password or CVV. Use the secure
            keypad for verification.
          </p>
          {accessibilityBar}

          <details
            ref={keypadDetailsRef}
            className="secure-keypad card-box"
            open={keypadExpanded}
            onClick={(e) => {
              // While an OTP is pending, verification happens on this keypad;
              // keep it open even if the summary is clicked.
              if (pending && (e.target as HTMLElement).closest("summary")) {
                e.preventDefault();
              }
            }}
            onToggle={(e) => {
              const open = e.currentTarget.open;
              if (open === keypadExpanded) return;
              setKeypadExpanded(open);
              if (!open) setKeypadFocused(false);
              onKeypadOpenChange(open);
            }}
          >
            <summary className="keypad-summary">
              <span className="keypad-title">
                <Lock size={16} /> Secure keypad
              </span>
              <span className="pill info" role="status" aria-live="polite">
                {otpState}
              </span>
            </summary>
            <div className="keypad-content">
              <div className="badge-row">
                <span className={pending || keypadFocused || keypadExpanded ? "pill ok" : "pill"}>
                  <MicOff size={13} />{" "}
                  {pending || keypadFocused || keypadExpanded ? "Mic Muted" : "Direct Path"}
                </span>
                <span className="small muted">
                  Verification SMS · gateway &amp; LLM never read this
                </span>
              </div>
              <p className="small muted">
                {recordingMode
                  ? "Secure keypad — digits go straight to the gateway. Never spoken."
                  : `Verification SMS: ${sms ? sms.label : "No verification request yet"}. Digits stay hidden.`}
              </p>
              {pending && outcome?.ruleId === "OTP_MISMATCH" && (
                <p className="small" role="alert" style={{ color: "var(--red, #b42318)", fontWeight: 600 }}>
                  Code did not match — please try again
                  {typeof outcome.otpAttemptsLeft === "number"
                    ? ` (${outcome.otpAttemptsLeft} ${outcome.otpAttemptsLeft === 1 ? "attempt" : "attempts"} left)`
                    : ""}
                  .
                </p>
              )}
              {pending && outcome?.ruleId === "RULE_4_SPOKEN_SECRET" && (
                <p className="small" role="alert" style={{ color: "var(--red, #b42318)", fontWeight: 600 }}>
                  Never speak or type codes in chat — previous code was invalidated. Use this keypad only.
                </p>
              )}
              <div
                className="keypad-display"
                aria-label={`${digitCount} keypad characters entered`}
              >
                {digitCount ? "•".repeat(digitCount) : "Keypad → gateway only"}
              </div>
              <div
                className="keypad-grid"
                aria-label="Direct verification keypad"
              >
                {[
                  "1",
                  "2",
                  "3",
                  "4",
                  "5",
                  "6",
                  "7",
                  "8",
                  "9",
                  "Clear",
                  "0",
                  "Send",
                ].map((key) => (
                  <button
                    key={key}
                    type="button"
                    className={
                      key === "Send" ? "keypad-btn primary" : "keypad-btn"
                    }
                    disabled={
                      busy ||
                      !snapshot ||
                      (key === "Send" && (pending ? digitCount !== 6 : !digitCount))
                    }
                    aria-label={
                      key === "Clear"
                        ? "Clear keypad"
                        : key === "Send"
                          ? "Send keypad directly to gateway"
                          : `Keypad ${key}`
                    }
                    onClick={() => {
                      if (key === "Clear") {
                        digits.current = "";
                        setDigitCount(0);
                        focusKeypad(false);
                      } else if (key === "Send") submit();
                      else {
                        focusKeypad(true);
                        digits.current = (digits.current + key).slice(0, 6);
                        setDigitCount(digits.current.length);
                      }
                    }}
                  >
                    {key}
                  </button>
                ))}
              </div>
              {sms && (
                <div className="keypad-actions">
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || !pending || !!expired}
                    onClick={() => onTapLatestSmsKeypad()}
                  >
                    <KeyRound size={15} /> Tap to Key OTP
                  </button>
                  {!recordingMode && (
                    <button
                      type="button"
                      disabled={busy || !pending}
                      title="Synthetic text probe of the Rule 4 scrubber; no microphone audio is sent"
                      onClick={() => onSpeakLatestOtpProbe()}
                    >
                      Speak OTP Aloud (Test Rule 4)
                    </button>
                  )}
                </div>
              )}
              <p className="small muted keypad-note">
                The demo button delivers the simulated message directly. Its
                value is never rendered.
              </p>
            </div>
          </details>
        </div>
      </section>
      <section
        className="panel gateway-workspace"
        aria-label="Gateway decisions and audit evidence"
      >
        <div className="panel-header">
          <div>
            <p className="eyebrow">02 / Policy &amp; evidence</p>
            <h2>
              <ShieldCheck size={20} /> The gateway decides.
            </h2>
          </div>
          <span className="pill purple">Deterministic policy</span>
        </div>
        <div className="panel-body">
          <div className="boundary-intro">
            <strong>
              Proposal <ArrowRight size={15} /> Rule <ArrowRight size={15} />{" "}
              Bank result
            </strong>
            <p className="small muted">
              The model can suggest an action. Only the policy gateway can
              authorise it.
            </p>
          </div>
          <div className="trust-boundary">
            <div className="split-untrusted">
              <div className="section-heading">
                <h3>UNTRUSTED LLM PROPOSAL</h3>
                <span className="pill">
                  {demoSafeLabel(mode === "OFFLINE_DEV" ? "OFFLINE_DEV (SMOKE ENGINE)" : mode, recordingMode)}
                </span>
              </div>
              {!latestTurn?.llmProposal ? (
                <p className="small muted">
                  No model proposal this turn. Keypad and confirmation steps are
                  handled by the gateway.
                </p>
              ) : (
                <>
                  <p className="small muted">
                    {demoSafeLabel(latestTurn.llmProposal.model, recordingMode)} ·{" "}
                    {latestTurn.llmProposal.totalMs.toFixed(1)} ms
                  </p>
                  <pre className="proposal-json">
                    {JSON.stringify(
                      latestTurn.llmProposal.proposal ? {
                        intent: latestTurn.llmProposal.proposal.intent,
                        slots: latestTurn.llmProposal.proposal.slots,
                      } : latestTurn.llmProposal.offTopic ? {
                        offTopic: true,
                        reason: "off_topic_not_banking",
                      } : {
                        needsClarification:
                          latestTurn.llmProposal.needsClarification,
                        reason: latestTurn.llmProposal.clarifyReason,
                      },
                      null,
                      2,
                    )}
                  </pre>
                  {latestTurn.llmProposal.draftReply && (
                    <div className="dropped-draft">
                      <strong>
                        <AlertTriangle size={15} /> LLM Draft Reply (DROPPED —
                        NEVER SPOKEN):
                      </strong>
                      <p>
                        <s>{latestTurn.llmProposal.draftReply}</s>
                      </p>
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="split-trusted">
              <div className="section-heading">
                <h3>
                  <ShieldCheck size={16} /> TRUSTED GATEWAY VERDICT
                </h3>
                {outcome && (
                  <span className={verdictClass(outcome.decision)}>
                    {outcome.decision}
                  </span>
                )}
              </div>
              {!latestTurn?.outcomes.length ? (
                <p className="small muted">
                  Waiting for a caller turn or verification.
                </p>
              ) : (
                latestTurn.outcomes.map((out, index) => (
                  <article className="verdict-entry" key={index}>
                    <div className="section-heading">
                      <span className="small">
                        Rule: <code>{out.ruleId}</code>
                      </span>
                      <span className={verdictClass(out.decision)}>
                        {out.decision}
                      </span>
                    </div>
                    <p className="small">
                      {out.decision === "TRANSFER" ? "Mock handoff:" : "Bank Confirmed:"}{" "}
                      <strong
                        className={
                          out.bankConfirmed ? "text-success" : "text-warning"
                        }
                      >
                        {out.decision === "TRANSFER"
                          ? out.transferTicket ? "CONNECTED" : "UNCONFIRMED"
                          : out.bankConfirmed ? "YES (COMMITTED)" : "NO"}
                      </strong>
                    </p>
                    {out.citation && (
                      <p className="small">
                        KB Citation: <code>{out.citation}</code> (as of{" "}
                        {out.asOf ?? "not supplied"})
                      </p>
                    )}
                    {out.receipt && (
                      <p className="small">
                        Receipt:{" "}
                        {out.receipt.match ? (
                          <span className="pill ok">Verified match</span>
                        ) : (
                          <span className="pill danger">
                            {out.receipt.unknown ? "Unverified — reconcile needed" : "Mismatch — reconcile needed"}
                          </span>
                        )}
                      </p>
                    )}
                    {out.draftDropped && (
                      <p className="text-danger small">
                        <AlertTriangle size={14} /> Untrusted LLM draft
                        discarded before TTS
                      </p>
                    )}
                    {out.auditHash && (
                      <details className="receipt">
                        <summary>
                          Audit chain hash: seq #{out.auditSeq} · sha256:
                          {out.auditHash.slice(0, 12)}…
                        </summary>
                        <p className="mono small">{out.auditHash}</p>
                        <p className="small muted">
                          Chain hash shown here. Verify the external HMAC
                          checkpoint in the Audit Hash Chain tab.
                        </p>
                      </details>
                    )}
                  </article>
                ))
              )}
            </div>
          </div>
          {latestTurn && (
            <div className="card-box" aria-label="Live policy panel">
              <strong>Live policy panel</strong>
              <div className="live-policy-grid">
                <div>
                  <div className="small muted">Customer said</div>
                  <p className="small">{latestTurn.callerScrubbed || "—"}</p>
                </div>
                <div>
                  <div className="small muted">AI proposed</div>
                  <p className="small">
                    {latestTurn.llmProposal?.proposal
                      ? // Only schema-known intent names are rendered; raw model
                        // text is unvalidated and never reaches the panel.
                        KNOWN_INTENTS.has(latestTurn.llmProposal.proposal.intent)
                        ? demoSafeLabel(`${latestTurn.llmProposal.proposal.intent} (${latestTurn.llmProposal.modeLabel})`, recordingMode)
                        : demoSafeLabel(`unvalidated proposal (${latestTurn.llmProposal.modeLabel})`, recordingMode)
                      : latestTurn.llmProposal?.offTopic
                        ? demoSafeLabel(`off_topic (${latestTurn.llmProposal.modeLabel})`, recordingMode)
                        : latestTurn.llmProposal?.needsClarification
                          ? demoSafeLabel(`clarify (${latestTurn.llmProposal.modeLabel})`, recordingMode)
                          : "— gateway-handled"}
                  </p>
                </div>
                <div>
                  <div className="small muted">Gateway decision + bank state</div>
                  <p className="small">
                    {outcome
                      ? `${outcome.decision} · ${outcome.ruleId} · Bank confirmed: ${outcome.bankConfirmed ? "YES" : "NO"}`
                      : "—"}
                    <br />
                    {snapshot?.cards
                      .map(
                        (c) =>
                          `${c.kind} ending ${c.last4}: ${c.status} (ECOM ${c.ecom ? "ON" : "OFF"}, POS ${c.pos ? "ON" : "OFF"}, ATM ${c.atm ? "ON" : "OFF"})`,
                      )
                      .join("; ") || "—"}
                  </p>
                </div>
              </div>
            </div>
          )}
          <div className="section-heading">
            <h3>Decision timeline</h3>
            <span className="small muted">{turns.length} recorded turns</span>
          </div>
          {!turns.length ? (
            <p className="small muted">
              Each turn will appear with its proposal, rule and bank result.
            </p>
          ) : (
            <ol
              className="decision-timeline"
              aria-label="Gateway decision timeline"
            >
              {turns.map((turn, index) => (
                <li key={index}>
                  <div className="timeline-marker" aria-hidden="true">
                    {index + 1}
                  </div>
                  <div className="timeline-body">
                    <div className="section-heading">
                      <strong>Turn {turn.turn}</strong>
                      <span className="language-tag">
                        {transcriptLanguage(turn.callerScrubbed, turn.lang)}
                      </span>
                      {turn.playbackInterrupted && <span className="pill warn">Playback interrupted</span>}
                      <span className="pill">
                        {turn.pendingStage === "none"
                          ? "COMPLETE"
                          : turn.pendingStage.toUpperCase()}
                      </span>
                    </div>
                    <p className="small">
                      <span className="muted">Proposal:</span>{" "}
                      <code>
                        {turn.llmProposal?.proposal
                          ? KNOWN_INTENTS.has(turn.llmProposal.proposal.intent)
                            ? turn.llmProposal.proposal.intent
                            : "unvalidated proposal"
                          : turn.llmProposal?.offTopic
                            ? "off_topic"
                            : "Gateway step"}
                      </code>
                    </p>
                    {turn.outcomes.map((out, i) => (
                      <div key={i} className="timeline-decision">
                        <span className={verdictClass(out.decision)}>
                          {out.decision}
                        </span>
                        <code>{out.ruleId}</code>
                        <span className="small">
                          {out.decision === "TRANSFER"
                            ? out.transferTicket ? "Mock handoff connected" : "Mock handoff unconfirmed"
                            : out.bankConfirmed ? "Bank confirmed" : "Bank not confirmed"}
                        </span>
                      </div>
                    ))}
                  </div>
                </li>
              ))}
            </ol>
          )}
          <div className="card-box">
            <div className="section-heading">
              <h3>
                <Headset size={17} /> Warm Transfer Packet
              </h3>
              <span className={handoff ? "pill purple" : "pill"}>
                {handoff?.priority
                  ? "PRIORITY HOTLISTING"
                  : handoff
                    ? "Populated"
                    : "Standby"}
              </span>
            </div>
            {!handoff ? (
              <p className="small muted">
                The simulated queue receives the masked conversation, verification state,
                reason and report time for each requested transfer.
              </p>
            ) : (
              <>
                <p className="small muted">SIMULATED · MOCK handoff — masked packet only.</p>
                <p className="small">
                  Dept: <strong>{String(handoff.dept)}</strong> · Reason:{" "}
                  {String(handoff.reason)}
                </p>
                {typeof handoff.assist === "object" && handoff.assist !== null && (
                  <>
                    <p className="small muted">{String((handoff.assist as Record<string, unknown>).summaryEn ?? "")}</p>
                    <p className="small muted">Next: {String((handoff.assist as Record<string, unknown>).suggestedNextStep ?? "")}</p>
                  </>
                )}
                <div className="badge-row">
                  {!!handoff.txn_id && (
                    <span className="pill">Txn: {String(handoff.txn_id)}</span>
                  )}
                  {!!handoff.loan_ending && (
                    <span className="pill">
                      Loan *{String(handoff.loan_ending)} · EMIs Left:{" "}
                      {String(handoff.loan_emis_left)}
                    </span>
                  )}
                </div>
                <details>
                  <summary>Inspect masked context</summary>
                  <pre>{JSON.stringify(handoff, null, 2)}</pre>
                </details>
              </>
            )}
          </div>
          <div className="card-box">
            <div className="section-heading">
              <h3>
                <CreditCard size={17} /> Bank Card State
              </h3>
              <span className="pill warn">
                {bankSourceKind}
              </span>
            </div>
            <p className="small muted">
              Last four selects a card. Verification is still required.
            </p>
            {!cards.length ? (
              <p className="small">No card records for this caller.</p>
            ) : (
              cards.map((card) => (
                <div className="bank-card-row" key={card.id}>
                  <div className="section-heading">
                    <strong>
                      {card.kind.toUpperCase()} *{card.last4}
                    </strong>
                    <span
                      className={
                        card.status === "ACTIVE" ? "pill ok" : "pill warn"
                      }
                    >
                      {card.status}
                      {card.status === "PERM_BLOCKED" ? " (TERMINAL)" : ""}
                    </span>
                  </div>
                  <div className="badge-row">
                    {(["ecom", "pos", "atm"] as const).map((channel) => (
                      <span
                        key={channel}
                        className={card[channel] ? "pill ok" : "pill danger"}
                      >
                        {channel.toUpperCase()}: {card[channel] ? "ON" : "OFF"}
                      </span>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
