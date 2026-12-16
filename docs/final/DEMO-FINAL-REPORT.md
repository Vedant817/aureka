# AUreka final demo — report

## v3 (current final film)

| Field | Value |
|---|---|
| File | `docs/final/AUreka-demo-final-v3.mp4` (+ `.srt`, embedded `mov_text`, burned clause captions ≤2 lines × ~42 chars) |
| Length | 210.2s (3m30s) — within the 3:30–4:00 target |
| Resolution / codec | 1920×1080, 30fps, H.264 + AAC |
| Voice | Microsoft Edge neural TTS `en-IN-PrabhatNeural` at +6% rate (free; narration-only film — no in-demo agent audio is demonstrated) |
| Spend | **0 ElevenLabs units**; reserve untouched. No Sarvam/Google keys used |
| Structure | Title → problem (lower-third callouts over live footage) → architecture (lower-third over live footage) → four required moments (informational, personalised, controlled action + recovery, human transfer) → comparison → results → close |
| App footage (frame-measured) | **66.7% of 1fps-sampled frames** classified app-visible-unblurred by a strict pixel classifier (white workspace >28% + plum app accents >0.4% + Laplacian sharpness ≥40; 140/210 frames). At plum >0.2% the same frames measure 79.2% — zoomed app crops undercount because anti-aliased plum text falls outside the strict plum range. Independent reviewer measured 79.5% strict / 82.9% loose on the same cut. By editor timeline, app-behind beats (incl. overlay/panel beats over sharp live footage) are 87.6% of gross runtime. Pure full-frame interaction is the four moment beats (~40% of runtime) |
| Blur/blank/motion (measured) | 0 blank seconds, 0 dull/blurred seconds (min Laplacian variance 168 across 210 1fps samples), longest near-static run 2s at author threshold (<0.35 mean diff) / 3s at reviewer threshold (<2.0); joins measure 1.3–2.4s silence (longest gap 2.8s at title→problem, reviewer settings −35dB) |
| App footage source | Fresh native 1920×1080 Kernel cloud-browser takes in **recording mode** (`?record=1`): `docs/presentation/final-video/takes/` — visible cursor (dashboard lane only), real clicks/typing/scrolling; secure-keypad hint reads “digits go straight to the gateway. Never spoken.” and Test-Rule OTP controls are not rendered |
| Highlights | Smooth eased zooms (2.0–2.5×, in/hold-creep/out) onto Why panel, maturity read, request-changed banner, verified-match receipt, and the TRANSFER verdict card; orange drawboxes during holds. Builder geometrically verifies phone bbox ∩ highlight bbox = ∅ (0.25s sampling); frame check found orange present in every hold with 0 phone-present overlaps |
| Caller view | Animated phone mockup with touch ripples on the keypad (no desktop cursor on the phone); slides away before every highlight. Moment-title chips at each required moment |
| Voice mix | Narration (Prabhat) plus eight foregrounded agent-voice turns (Neerja, distinct voice) at reply-appearance times, narration ducked −13dB under them — cross-correlation confirmed present/dominant at all eight marks in Cycle 35 confirmation |
| Script | `narration-v3.json` (10 beats): intro extended with sourced problem framing; comparison+results shortened to ~37s total over live audit/friction footage; n09 cites 213 tests / 35 review cycles (Cycle 35 logged in `docs/REVIEWS.md`) |
| Safety | No OTP/PIN/CVV digits anywhere (frames, captions, audio). Recording mode + guard test (`containsCodeHint`, web suite) fail the build if a recording-mode DOM shows a 4–6 digit code hint. Note on the v2 review's quoted “use 1234” hint: that string exists nowhere in source (grep) and was not seen in sampled v1/v2 keypad frames (actual hint: “No verification request yet. Digits stay hidden.” / purpose label only) — recording mode was added regardless and all takes re-recorded |
| Review | Cycle 35 independent judge review (subq-savant, different from Cycle 34's grok-4.7): **PASS 8.0/10 → confirmation PASS 9.0/10, 0 P1s** on the final cut. All P2s fixed and independently confirmed (agent voice foregrounded, static holds, caption truncation, moment-4 zoom, counts 213/35, measured silence claims). Logged in `docs/REVIEWS.md` Cycle 35 |

### v3 timeline (final-cut seconds, after 0.5s crossfades)

| Beat | Start | Dur | Visual |
|---|---|---|---|
| n01 title | 0.0 | 10.5 | HTML animated title (gradient pan, bobbing chips, clause captions) |
| n02 problem | 10.0 | 31.4 | Live workspace/audit footage, stat-chip lower-third (12.24M etc.) |
| n03 architecture | 40.9 | 36.0 | Live audit/friction footage, 3-stage lower-third |
| n04 informational | 76.4 | 22.2 | Kernel take + 2.0× Why-panel zoom; phone w/ ripples slides away |
| n05 personalised | 98.1 | 19.7 | Kernel take + 2.2× maturity zoom; masked keypad dots |
| n06 controlled action | 117.3 | 24.5 | Recovery preset at 1.25×: request-changed + verified-match zooms |
| n07 human transfer | 141.3 | 18.5 | Loan read → foreclosure refused → 2.0× TRANSFER verdict zoom |
| n08 comparison | 159.3 | 16.3 | Panel over live audit-chain footage |
| n09 results | 175.1 | 20.8 | Panel over live friction/dashboard footage (213 / 200/200 / 35) |
| n10 close | 195.4 | 15.6 | HTML closing card (complements AU's systems) |

Known honest limits: agent voice is scripted TTS glimpses under narration (not a live two-way conversation recording); takes are 20fps recordings conformed to 30fps; burned captions sit over the lower UI by design; title/close are animated HTML cards (~12% of runtime); the masked-packet panel itself sits below the fold in the transfer take, so the zoom frames the equivalent TRANSFER verdict card (same event, same screen).

## v2 (superseded, kept in place)

`docs/final/AUreka-demo-final-v2.mp4` (224.9s) — scored 6/10 by independent frame review (OTP-hint claim, phone occlusion, no zooms, 62% slides). Its Cycle 33 review (PASS 7.5/10 on the then-current findings) is in `docs/REVIEWS.md`. v2 details below the fold of git history; see Cycle 33 entry.

## v1 (superseded, kept in place)

`docs/final/AUreka-demo-final.mp4` (231.8s) — slice-based cut, 5.5/10 frame review. See Cycle 32.
