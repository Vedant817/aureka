# Accessibility settings wiring (I06)

**Status: WIRED (commit pending, 2026-12-17).** `apps/web/src/components/AccessibilitySettings.tsx` is now imported and rendered by `apps/web/src/App.tsx` on the Live call & gateway (stage) tab, above `LiveStagePane`.

## What was wired

1. `App.tsx` imports `AccessibilitySettings` and `accessibilityRootProps` and holds `largeText` state (`useState(false)`).
2. `{...accessibilityRootProps(largeText)}` is spread on the app root element (`div.app-shell`, merged with the existing `app-shell` class), so the pane root carries `data-large-text="on"|"off"` and the `aureka-large-text` class. The component returns `data-large-text` plus that class only when on.
3. CSS added to `apps/web/src/styles.css` (suggested rules from this doc, now present verbatim):
   ```css
   [data-large-text="on"] { font-size: 1.25rem; }
   [data-large-text="on"] button { min-height: 48px; }
   ```
4. `onRepeat` replays the last approved bot line through the existing approved-speech replay: `repeatLastBotSpeech` passes `latestTurn.botSpeak` to `handleRetryTts`, which is the same handler `LiveStagePane`'s "Retry TTS" button uses (`api.retryTts` → `POST /api/call/:id/tts` → `synthesizeForSession`, which refuses any text that is not previously approved bot speech; see `packages/voice/src/dialogueManager.ts`). It never sends keypad digits, a verification code, or new model text. The button is disabled (`repeatDisabled`) until a `latestTurn.botSpeak` exists, and while busy/needs-recovery.
5. Slower speech is connected to the existing simple-language flag — there is one source of truth. `App.tsx` keeps `simpleLanguage` state + `simpleLanguageRef` and an `applySimpleLanguage(enabled)` helper that updates both and calls `api.setSimpleLanguage(sid, enabled)` when a call is live. The scenario-bar "Simple language" checkbox and the accessibility "Slower speech" button both call that helper, and the accessibility button reads the same `simpleLanguage` value. No parallel flag was created. (Turning slower speech on therefore also enables simple-language sentence shortening / lakh–hazaar wording, which is the same server-side mode the voice layer keys its slower TTS rate off — `SIMPLE_TTS_RATE` = 0.85.)
6. Screen-reader improvements:
   - The settings `fieldset` already carries `aria-label="Accessibility settings"` (checked in the component, unchanged).
   - A visually hidden (`sr-only`) polite live region (`role="status"`, `aria-live="polite"`, `aria-atomic="true"`) on the stage tab announces the last approved bot line (`latestTurn.botSpeak`). Note the transcript box in `LiveStagePane` is already a polite `role="log"` live region; this region adds a concise last-bot-line announcement without restructuring that pane.

## What remains / limits

- Repeat is disabled before the first bot turn (`latestTurn` is null until the first turn result). The spoken greeting alone cannot be repeated from this button unless a turn exists — the greeting is not stored in `latestTurn.botSpeak`. The voice-layer "Please repeat that" handling (below) still covers spoken repeat requests during a call.
- Large-text CSS raises the root `font-size` and button minimum height; elements sized in `rem` scale with the root font size only where they inherit it — a full rem-base rescale (setting the size on `html`) was deliberately not done, to keep the change surgical.
- The live region duplicates announcements from the transcript `role="log"` in `LiveStagePane`; if that proves noisy with a real screen reader, one of the two should be dropped (not done here to avoid restructuring the pane).

## Voice behaviour already implemented

- Simple mode shortens long sentences and asks TTS for rate 0.85 where the provider opts include `rate`.
- "Please repeat that" / "dobara bolo" / "phir se bolo" / "punha sanga" replays the last approved bot line and does not open a new proposal.
- Trusted-person handoff adds `trusted_person` on the handoff packet only after `recordTrustedPersonConsent({ consented: true })`.
