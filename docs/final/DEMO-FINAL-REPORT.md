# AUreka final demo — report

## v4 (current final film)

| Field | Value |
|---|---|
| File | `docs/final/AUreka-demo-final-v4.mp4` (+ `.srt`, embedded `mov_text`, burned clause captions ≤2 lines) |
| Length | 191.3s (3m11s) — within the 3:00–3:40 target |
| Resolution / codec | 1920×1080, 30fps, H.264 + AAC; sha256 `aae52fc8d721a2d9da97d7eda81e39a76823718cff258a7824d5e6bca5172eb6` |
| Voice | Microsoft Edge neural TTS (Prabhat narration +6%; Neerja agent glimpses) — **0 ElevenLabs spend**, reserve untouched; no Sarvam/Google keys |
| Structure | Title (5.8s) → problem/architecture lower-third callouts over live footage → four required moments → comparison/results side panels over live audit/friction footage → outro (6.5s). Full-cover cards total 12.3s (≤25s spec); panels ≤40% of frame with sharp app moving behind |
| App share (frame-measured) | **93.7% of 1fps-sampled frames are ≥50% app-visible** (179/191; coverage-geometry method: overlay rects from builder plans — lower-third band 1488×230 = 16.5% of frame, side panels 1050×560 = 28.4%, phone dock 340×697 = 11.4%; only title/outro are full-cover). Independent reviewer (purple-cover pixel classification over 64 grid frames) measured 93.8% app-present on the same cut |
| Clean recording surface | Recording mode (`?record=1`) hides the whole dev surface in-app: provider pills/budget/Operator Token/Kill Switch/Reset Bank/selects, DEGRADED + error banners, scenario bar, DPDP erasure card, anchor file path, OTel OFFLINE_DEV footnote; `demoSafeLabel` strips `OFFLINE_DEV` from proposal/policy/inspector labels in recording renders (normal app renders unchanged; guard tests in web suite). Takes recorded in Kernel **kiosk** sessions — no browser chrome/URLs in any frame. Visual grep of sampled frames for `pinggy` / `OFFLINE_DEV` / `DEGRADED` / `Operator Token` / `unavailable` = **0 hits** (author + independent reviewer) |
| Highlights | Boxes snap to element rects +12px: DOM rects captured live at record time (request-changed `[64,35,875,125]`, verdict card `[1020,0,828,183]`) and native-frame border measures (Why card `[64,649,875,151]`, maturity bubble `[81,218,777,97]` — borders exactly reproduce the prior DOM rect — Warm Transfer Packet `[1020,468,828,148]`). Builder geometrically verifies phone ∩ highlight = ∅ at 0.25s sampling; all five holds pixel-verified, 0 phone-present overlaps |
| Caller view | Phone mockup docked bottom-left, 100% opaque (slide-only, no alpha fade), English gloss line under every Hindi/Hinglish caption, touch ripples only (no desktop cursor anywhere — recording CSS); right edge x=384 never reaches the policy column (x≥1000) |
| Numbers | Single consistent set everywhere (card, narration, captions): **217 tests** (counted by execution: bank 11 + kb 22 + audit 4 + gateway 52 + voice 87 + server 15 + web 26), 200/200 degraded-soak calls, 36 documented review cycles. Synthetic speech trials labelled synthetic/not-human (100/100 completed, mean token-F1 0.80 — completion is not accuracy) |
| Motion / silence (measured) | 0 blank seconds, 0 dull seconds (min Laplacian variance 173 across 191 1fps samples); longest near-static run 1s (<0.35) / 2s (<2.0); silence joins ≤2.23s (−35dB); dissolves 0.35s beat / 0.3s sub-join (10.5 / 9 frames) |
| Safety | No OTP/PIN/CVV digits anywhere (keypad dots only; `[KEYPAD:****]` in transcript); leakage 0, secrets 0; locked eval sets untouched. Gates: typecheck clean, 217/217 tests, e2e PASS |
| Review | Cycle 36 independent judge review (muse-ember-1.1-free, different from Cycle 35's subq-savant): **FAIL 7.0/10 → fixes → confirmation PASS 9.0/10, 0 P1/P2** (verdict-box slicing, agent-clip overlaps, anchor-path leak — all fixed and independently confirmed). Logged in `docs/REVIEWS.md` Cycle 36. v1/v2/v3 kept in place |

### v4 timeline (final-cut seconds, after 0.35s crossfades)

| Beat | Start | Dur | Visual |
|---|---|---|---|
| n01 title | 0.0 | 5.8 | HTML animated title |
| n02 problem | 5.45 | 28.9 | Live footage (typing → workspace → audit), stat-chip lower-third |
| n03 architecture | 34.0 | 32.1 | Live audit/friction footage, 3-stage lower-third |
| n04 informational | 65.75 | 22.0 | Kernel take + 2.0× Why-panel zoom; phone w/ gloss + ripples |
| n05 personalised | 87.4 | 19.4 | Kernel take + 2.2× maturity zoom, scroll tail to verdict; masked keypad dots |
| n06 controlled action | 106.45 | 24.5 | Recovery preset at 1.25×: request-changed + committed-verdict zooms |
| n07 human transfer | 130.6 | 18.4 | Loan read → foreclosure refused → 2.0× Warm Transfer Packet zoom |
| n08 comparison | 148.65 | 16.1 | Side panel over live audit/friction footage |
| n09 results | 164.4 | 20.7 | Side panel over live dashboard footage (217 / 200/200 / 36) |
| n10 close | 184.75 | 6.5 | HTML closing card |

Known honest limits: agent voice is scripted Edge-TTS glimpses (tempo-fitted ×1.35–1.4 in n05/n07; one clean clip per reply cluster after the Cycle 36 overlap fix — dropped clips a04a/a05b/a07a documented in REVIEWS.md); takes are 20fps recordings conformed to 30fps; the verdict drawbox window is brief (~0.6s) because the preset resets to call 2 immediately after the committed execution; burned captions sit over the lower UI by design; title/close are animated HTML cards (12.3s of full-cover total).

## v3 (superseded, kept in place)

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
