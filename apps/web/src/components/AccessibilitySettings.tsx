import type { CSSProperties } from "react";

/**
 * I06 accessibility settings. NEW component — not wired into App.tsx or main.tsx.
 *
 * Wiring (do this in the caller workspace when that file is free):
 * 1. Import { AccessibilitySettings, accessibilityRootProps } from "./components/AccessibilitySettings.tsx".
 * 2. Keep largeText in caller-pane state. Spread accessibilityRootProps(largeText) on the caller pane root.
 * 3. Pass onRepeat to the existing approved-speech replay (synthesizeForSession / onRetryTts of the last bot line).
 *    Do not send keypad digits or a verification code through this button.
 * 4. Optional CSS already expected: [data-large-text="on"] { font-size: 1.25rem; }
 *    See docs/prototype/ACCESSIBILITY-WIRING.md.
 */
export interface AccessibilitySettingsProps {
  largeText: boolean;
  onLargeTextChange: (enabled: boolean) => void;
  onRepeat: () => void;
  repeatDisabled?: boolean;
  /** Optional slower-speech hint. The voice layer owns the actual TTS rate. */
  slowerSpeech?: boolean;
  onSlowerSpeechChange?: (enabled: boolean) => void;
}

export function accessibilityRootProps(largeText: boolean): {
  "data-large-text": "on" | "off";
  className: string;
} {
  return {
    "data-large-text": largeText ? "on" : "off",
    className: largeText ? "aureka-large-text" : "",
  };
}

const panel: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 12,
  alignItems: "center",
  padding: 12,
  border: "1px solid var(--border, #e4d7ea)",
  borderRadius: 16,
  background: "var(--surface, #fff)",
  color: "var(--text, #1a1020)",
  fontFamily: "var(--font-body, system-ui, sans-serif)",
};

const button: CSSProperties = {
  minHeight: 48,
  minWidth: 48,
  padding: "10px 16px",
  borderRadius: 12,
  border: "1px solid var(--brand, #6d276d)",
  background: "var(--brand-soft, #f6eef6)",
  color: "var(--brand-deep, #4e1b52)",
  font: "inherit",
  fontSize: "1.05rem",
  cursor: "pointer",
};

export function AccessibilitySettings({
  largeText,
  onLargeTextChange,
  onRepeat,
  repeatDisabled = false,
  slowerSpeech = false,
  onSlowerSpeechChange,
}: AccessibilitySettingsProps) {
  return (
    <fieldset style={panel} aria-label="Accessibility settings">
      <legend style={{ fontWeight: 700 }}>Easier to use</legend>
      <button
        type="button"
        style={button}
        aria-pressed={largeText}
        onClick={() => onLargeTextChange(!largeText)}
      >
        {largeText ? "Large text on" : "Large text"}
      </button>
      {onSlowerSpeechChange ? (
        <button
          type="button"
          style={button}
          aria-pressed={slowerSpeech}
          onClick={() => onSlowerSpeechChange(!slowerSpeech)}
        >
          {slowerSpeech ? "Slower speech on" : "Slower speech"}
        </button>
      ) : null}
      <button type="button" style={button} onClick={onRepeat} disabled={repeatDisabled}>
        Repeat last answer
      </button>
    </fieldset>
  );
}
