# AUreka final demo — report

## v2 (current final film)

| Field | Value |
|---|---|
| File | `docs/final/AUreka-demo-final-v2.mp4` (+ `.srt`, embedded `mov_text` captions, burned-in ASS captions on app-footage beats) |
| Length | 224.9s (3m45s) — within the 3:30–4:00 target |
| Resolution / codec | 1920×1080, 30fps, H.264 + AAC |
| Voice | Microsoft Edge neural TTS `en-IN-PrabhatNeural` (free; distinct from any in-demo agent voice — take audio is stripped, the film is narration-only) |
| Spend | **0 ElevenLabs units** — narration (2,737 chars incl. the n09 wording update) exceeds the ~1,577-unit reserve, so the free neural option was used per the budget rule; reserve untouched. No Sarvam/Google keys used |
| Structure | Organizer outline: title → problem → solution/architecture → demo walkthrough (informational, personalised, controlled action + recovery, human transfer) → comparison/differentiators → results → close |
| Footage accounting | **60.8% app footage** (140.1s of 230.3s gross beats; 62.2% of the 224.9s final cut after crossfades), counting the problem/architecture beats whose animated cards overlay a dimmed live take. **Pure app interaction (the four moments) is 38.9%** (89.6s). HTML-only scenes (title, comparison, results, close) are the remaining ~39% |
| App footage source | Fresh native 1920×1080 Kernel cloud-browser replay takes (`docs/presentation/final-video/takes/`: bg tour, informational, personalised, recovery preset, transfer) — visible cursor, real clicks/typing/scrolling; no upscaled or blurred-fill frames. Problem/architecture are animated overlays over the bg take |
| Readability | Timed zoom sub-segments + orange highlight boxes on the named elements (Why panel, secure keypad/maturity read, request-changed banner, verified-match receipt, masked transfer packet), captured from drive-time element boxes in `build-v2.mjs` |
| Caller view | Phone mockup beside the dashboard in all four required moments (language pill, live caption, state line, secure keypad; masked dots during code entry in moments 2 and 4) |
| Script | 10 beats in `docs/presentation/final-video/narration-v2.json` (n09 re-synthesized for the Cycle-33 review count); beat timing table in `docs/final/AUreka-demo-final-script.md` |
| Safety | No OTP/PIN/CVV digits on screen, in audio, captions, or logs (masked dots only); test-rule OTP controls hidden in re-recorded takes; every claim traced to repo evidence; AU never disparaged — AUreka complements AU's voice AI/IVR/chatbot |
| Review | Independent judge-style review (Cycle 33, `opencode/subq-savant-1.4-free`): **PASS 7.5/10, 0 P1, 2 P2** (phone occluding highlights; visible test-rule OTP controls) — both fixed and frame-verified by the author on the rebuilt cut (112 stills at 2s intervals, 0 blank seconds). Logged in `docs/REVIEWS.md` Cycle 33 |

### v2 timeline (final-cut seconds, after 0.6s crossfades)

| Beat | Start | Dur | Visual |
|---|---|---|---|
| n01 title | 0.0 | 14.6 | HTML animated title (clause captions, slow push-in) |
| n02 problem | 14.0 | 25.3 | Animated stat cards over dimmed live take |
| n03 architecture | 38.7 | 26.2 | Animated 3-stage cards over dimmed live take |
| n04 informational | 64.3 | 22.9 | Kernel take: Hindi FD-rate clarify + Why panel zoom; phone mockup |
| n05 personalised | 86.6 | 20.7 | Kernel take: scoped code on secure keypad (masked), maturity + payout; phone mockup |
| n06 controlled action | 106.7 | 26.0 | Kernel take: recovery preset — preview, request-changed zoom, verified-match zoom, dashboard; phone mockup |
| n07 human transfer | 132.1 | 19.0 | Kernel take: loan read, foreclosure fee refused, masked packet zoom; phone mockup |
| n08 comparison | 150.5 | 23.4 | HTML table, rows reveal + highlight cycle |
| n09 results | 173.3 | 36.2 | HTML counters (211 / 200/200 / 33), fill bars |
| n10 close | 208.9 | 16.0 | HTML closing card (complements AU's systems) |

Known honest limits: no in-demo agent audio is demonstrated (takes are silent screen recordings with narration over); takes are 20fps screen recordings conformed to 30fps; the app's own "Speech playback is unavailable" notices are part of the honest degraded-mode labelling, not hidden.

## v1 (superseded, kept in place)

`docs/final/AUreka-demo-final.mp4` (231.8s, Edge `en-IN-NeerjaNeural`) — slice-based cut scored 5.5/10 by independent frame review (blank frames, 36% app footage, 1280×800 upscales, unreadable UI, no caller view). Retained unchanged for reference; v2 above is the submission film. v1 details: `docs/REVIEWS.md` Cycle 32.
