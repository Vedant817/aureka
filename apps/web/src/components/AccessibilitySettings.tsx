import type { ReactNode } from 'react';

/**
 * I06 accessibility settings. Wired in App.tsx: `largeText` state lives there,
 * accessibilityRootProps(largeText) is spread on the app root (the pane root),
 * and onRepeat replays the last approved bot line via the existing retry-TTS
 * path (api.retryTts -> synthesizeForSession) — never keypad digits.
 * CSS: .a11y-bar / [data-large-text="on"] rules in styles.css.
 * See docs/prototype/ACCESSIBILITY-WIRING.md.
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

export function AccessibilitySettings({
  largeText,
  onLargeTextChange,
  onRepeat,
  repeatDisabled = false,
  slowerSpeech = false,
  onSlowerSpeechChange,
}: AccessibilitySettingsProps): ReactNode {
  return (
    <fieldset className="a11y-bar" aria-label="Accessibility settings">
      <legend className="sr-only">Easier to use</legend>
      <span className="a11y-label" aria-hidden="true">
        Easier to use
      </span>
      <button
        type="button"
        className="a11y-btn"
        aria-pressed={largeText}
        onClick={() => onLargeTextChange(!largeText)}
      >
        {largeText ? "Large text on" : "Large text"}
      </button>
      {onSlowerSpeechChange ? (
        <button
          type="button"
          className="a11y-btn"
          aria-pressed={slowerSpeech}
          onClick={() => onSlowerSpeechChange(!slowerSpeech)}
        >
          {slowerSpeech ? "Slower speech on" : "Slower speech"}
        </button>
      ) : null}
      <button
        type="button"
        className="a11y-btn"
        onClick={onRepeat}
        disabled={repeatDisabled}
      >
        Repeat last answer
      </button>
    </fieldset>
  );
}
