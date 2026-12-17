# Accessibility settings wiring (I06)

`apps/web/src/components/AccessibilitySettings.tsx` is a new component. It is **not** imported from `App.tsx` or `main.tsx` (those files are owned by another change).

## Wire later

1. Import `AccessibilitySettings` and `accessibilityRootProps`.
2. Hold `largeText` in the caller pane. Spread `accessibilityRootProps(largeText)` on the pane root so screen readers and CSS see `data-large-text="on"|"off"`.
3. Suggested CSS, not added to `styles.css` in this change:

```css
[data-large-text="on"] { font-size: 1.25rem; }
[data-large-text="on"] button { min-height: 48px; }
```

4. `onRepeat` must call the existing approved-speech replay (`synthesizeForSession` / the retry-TTS handler for the last bot line). It must not send keypad digits, a verification code, or unapproved model text.
5. `slowerSpeech` is a UI hint. The voice layer already slows TTS when simple-language mode is on (`SIMPLE_TTS_RATE` = 0.85) for providers that accept `rate`. Connect the toggle to `setSimpleLanguage` only if product wants the two switches to be the same flag.

## Voice behaviour already implemented

- Simple mode shortens long sentences and asks TTS for rate 0.85 where the provider opts include `rate`.
- "Please repeat that" / "dobara bolo" / "phir se bolo" / "punha sanga" replays the last approved bot line and does not open a new proposal.
- Trusted-person handoff adds `trusted_person` on the handoff packet only after `recordTrustedPersonConsent({ consented: true })`.
