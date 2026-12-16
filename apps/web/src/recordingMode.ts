/**
 * Demo/recording mode (default OFF).
 *
 * When enabled via the `VITE_RECORDING_MODE` build env flag or the
 * `?record=1` URL query parameter, the UI hides simulated-code hints and
 * dev-only test controls so screen recordings never show a code-shaped
 * hint on screen. Honest simulation labelling (SIMULATED / MOCK) is NOT
 * hidden — recording mode only removes hint/test affordances.
 */
export function recordingSearch(): string {
  try {
    const w = (globalThis as { window?: { location?: { search?: string } } }).window;
    return w?.location?.search ?? '';
  } catch {
    return '';
  }
}

export function recordingParam(name: string, search: string = recordingSearch()): string | null {
  try {
    return new URLSearchParams(search).get(name);
  } catch {
    return null;
  }
}

/** Cursor is hidden in recordings so no desktop pointer appears in demo footage. */
export const RECORDING_CSS = "*{cursor:none!important}";

export function recordingCss(search: string = recordingSearch()): string {
  return isRecordingMode(search) ? RECORDING_CSS : "";
}

/** Injects the recording CSS once (browser only; no-op during SSR/tests). */
export function applyRecordingCursor(): void {
  if (!isRecordingMode()) return;
  const doc = (globalThis as { document?: Document }).document;
  if (!doc?.head || doc.getElementById("aureka-recording-css")) return;
  const el = doc.createElement("style");
  el.id = "aureka-recording-css";
  el.textContent = RECORDING_CSS;
  doc.head.appendChild(el);
}

export function isRecordingMode(search: string = recordingSearch()): boolean {
  try {
    if (new URLSearchParams(search).get('record') === '1') return true;
  } catch {
    // malformed search string: fall through to the env flag
  }
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  const flag = env?.VITE_RECORDING_MODE;
  return flag === 'true' || flag === '1';
}

/**
 * Detects a "code hint": text that presents a 4–6 digit sequence as a
 * verification code (e.g. "use 1234", "code is 123456"). Legitimate
 * 4-digit content such as masked card last-4s ("DEBIT *4821") or amounts
 * does not match because no code presentation is attached.
 */
const CODE_HINT_PATTERNS: RegExp[] = [
  /\buse\s+`?\d{4,6}\b/i,
  /\b(code|otp|pin|cvv|verification code)\b[^0-9<]{0,32}\b\d{4,6}\b/i,
  /\b\d{4,6}\b[^0-9<]{0,24}\b(code|otp|pin|cvv)\b/i,
  /\benter\s+`?\d{4,6}\b[^0-9<]{0,24}\b(code|otp|pin)/i,
];

export function containsCodeHint(text: string): boolean {
  return CODE_HINT_PATTERNS.some((re) => re.test(text));
}

/**
 * Recording-mode label sanitiser: strips the OFFLINE_DEV smoke-engine token
 * from provider/model labels so demo frames never show dev-mode markers.
 * Non-recording renders are untouched (label honesty preserved in the app).
 */
export function demoSafeLabel(text: string, recording: boolean = isRecordingMode()): string {
  if (!recording) return text;
  return text
    .replace(/OFFLINE_DEV \(SMOKE ENGINE\)/g, "Deterministic core")
    .replace(/\s*\(OFFLINE_DEV\)/g, "")
    .replace(/OFFLINE_DEV/g, "deterministic core");
}
