# AUreka demo: report

## v8: recommended submission film

> Repository restructure (19 Dec 2026): superseded demo films (v1 to v7 and prototype-demo cuts) and their build intermediates were removed from the tree. This film, its captions and cue log are the retained submission film. Removed files remain recoverable from git history.

[Watch the film on YouTube (unlisted)](https://youtu.be/cI9y59bzTSo) · [Cue checks](sync-final.md) · Local film file removed from the tree after submission (19 Dec 2026); the submitted zip remains in git history.

The caller changes a permanent block to a temporary one. The cut opens on that correction and ends on the recorded card status. It also shows the public rate source, private deposit, callback and simulated loan handoff. The app footage comes from the earlier cloud captures with typed input, cropped and retimed for clarity. Edge provides the English narration. The animated waveform follows that narration. The bank, customers and transfer are simulated.

The 188.598-second film uses H.264 at 1920 × 1080 and 30 fps with AAC audio. Captions are already visible. Leave optional subtitles off during playback. Full decode passed. Integrated loudness was −16.1 LUFS with a −4.8 dBTP peak and no silence of 1.2 seconds or longer at −45 dB.

For a fresh render on Windows, run `python build-film.py voice`, `python build-film.py` and `python verify-film.py` from `docs/presentation/final-video` with Pillow, Edge TTS, FFmpeg and Segoe UI available. Voice generation uses the network and timing can vary. The review covers the hash in the cue log.

V7 residual backlog re-checked against v8 frames (output-seek extraction, 17 Dec 2026): foreclosure question is carried by the title card ("Foreclosure fee kitni padegi?" + TRANSFER/MISSING_DATA_TRANSFER verdict card), not by a transcript bubble at the fold, closed by design. Success cue opens on the committed verdict ("Receipt verified / BANK_COMMITTED_EXECUTION / Verified match"), no pre-commit readback, closed. `TEMP_BLOCKED` first appears on its own card-record cue, not during the preview cues, closed. Case-to-balance boundary is a clean cut, no ghosting at sampled boundary frames, closed. Title cue caption band carries its cue text at start/mid/end, closed; no hide-band change needed. Panel cues clear the caption band with visible space above the band in sampled frames, closed. Packet segment remains drift-held: each packet framing is essentially static for its ~5s cue (waveform/progress only), reframed once between its two cues, still open, cosmetic. Round-3 frame audit (17 Dec): cues 30-31 hold 10.17s total (99.6-99.9% pixel-identical app region, output-seek frames); a trim cannot be clean: captions are burned into PNG base art (no subtitle stream) and narration leaves only 0.12-0.15s tails, so trimming desyncs captions or cuts words. No candidate produced; the only clean fix is a builder zoom-drift re-render of clips 34-35 bundled with a future v9 + re-review. No agent-voice audio: single Edge narration voice, single AAC stream: still open, disclosed here and in the film's narration-only design.

## v7 (previous film)

| Field | Value |
|---|---|
| File | `docs/final/AUreka-demo-final-v7.mp4` (+ `.srt`, embedded `mov_text`, burned clause captions on a solid band) |
| Length | 198.6s (3m19s): within the 2:50-3:30 target, tightened from v6's 208.9s |
| Resolution / codec | 1920×1080, 30fps, H.264 + AAC; sha256 `2cc05728283248f3cb7fee9c6261e0269ddd2c56324e3c04a145232eeb0accbb` |
| Voice | Microsoft Edge neural TTS (Prabhat narration; Neerja agent glimpses): **0 ElevenLabs spend** |
| Sync (v7 focus) | Every SRT cue (43) verified at start/mid/end (`docs/final/sync-v7.md`). v6's three P1-class defects fixed: slab cue now shows the Why-panel passage (7.50%) in zoom with no caller bubble covering it; fresh-code cue held wide on the Request-changed banner + WAITING keypad (no zoom onto demo controls/MOCK panel, keypad header box ends above the caption band); foreclosure cue held wide with question + TRANSFER verdict + populated packet for its full duration. Callout cards belong to their cue at start/mid/end; no leftover bubbles or card-edge fragments |
| Edge integrity | v5/v6 guarantees kept: step zooms (whole elements, +24px pad), no edge slicing, exactly one app status bar per frame, solid caption band, clause-boundary captions; static text boxes removed where the source scrolls (Moment 2 wide throughout) |
| Audio (measured) | **−15.94 LUFS integrated, −3.31 dBTP** (ffmpeg loudnorm); no silence >1.2s at −45dB |
| Numbers | Single consistent set everywhere (panel, narration, captions): **217 tests** (11+22+4+52+87+15+26 by execution), 28 tooling checks, 200/200 soak, **0 verification codes ever spoken, shown or logged**, 11 languages / 12.24M sourced, trials 100/100 F1 0.80 labelled synthetic/not-human. No internal review-cycle count is cited in narration or panel |
| Safety | No OTP/PIN/CVV digits (keypad dots / `[KEYPAD:****]` only); leakage 0, secrets 0; locked eval sets untouched. Gates: typecheck clean, 217/217 tests, e2e PASS |
| Review | Cycle 39 independent review (grok-4.7 xhigh, different from Cycles 36-38): **FAIL 6/10 (3 P1 + P2s on boundary frames) → three fix rounds (incl. take-offset recalibration 28.0→26.6 and merging verdict+bank into one wide segment) → confirmation PASS 9/10, 0 P1/P2**. Logged in `docs/REVIEWS.md` Cycle 39. v1-v6 kept in place |

### v7 timeline (final-cut seconds, after 0.35s crossfades)

| Beat | Start | Dur | Visual |
|---|---|---|---|
| n01 title | 0.0 | 5.1 | HTML animated title |
| n02 problem | 4.75 | 18.3 | Live footage full-frame (dimmed), stat-chip lower-third |
| n03 architecture | 22.7 | 23.2 | Live audit/friction full-frame (dimmed), 3-stage lower-third |
| n04 informational | 45.55 | 22.9 | Kernel take + step-zoom Why panel (slab passage unobstructed) |
| n05 personalised | 68.1 | 18.3 | Kernel take wide throughout (maturity/payout bubbles readable); masked dots |
| n06 controlled action | 86.05 | 44.1 | Manual take: keypad header zoom, wide banner/verdict/bank/call-back, case zoom, balance wide |
| n07 human transfer | 129.8 | 31.0 | Wide loan/foreclosure (verdict+packet), then packet zoom |
| n08 comparison | 160.45 | 12.4 | Side panel (dimmed live app behind) |
| n09 results | 172.5 | 20.9 | Side panel over live dashboard (217 / 200/200 / 0 codes) |
| n10 close | 193.05 | 6.0 | HTML closing card |

Known honest limits: agent voice is scripted Edge-TTS glimpses; caption strip covers panel footnotes while a cue is active (P3, reviewer-noted); takes are 20fps conformed to 30fps; step zooms cut-land via 0.3s sub-xfades; title/close are animated HTML cards; foreclosure transcript bubble sits at the transcript fold in the source take (phone card carries the full question text).

## v6 (superseded, kept in place)

| Field | Value |
|---|---|
| File | `docs/final/AUreka-demo-final-v6.mp4` (+ `.srt`, embedded `mov_text`, burned clause captions on a solid band) |
| Length | 208.9s (3m29s): within the 2:50-3:30 target |
| Resolution / codec | 1920×1080, 30fps, H.264 + AAC; sha256 `531684cfde156251bdc4a7cdde528eeb3d9dd04ea0ca8625212ce9441ec77eea` |
| Voice | Microsoft Edge neural TTS (Prabhat narration; Neerja agent glimpses): **0 ElevenLabs spend** |
| Sync (v6 focus) | Every SRT cue (48) has a required-evidence entry in `docs/presentation/final-video/sync-v6.md`; each cue midpoint shows its evidence. Moment 3 re-recorded as a manual paced Kernel take (verdict scroll-into-view dwell, bank dwell, case-card scroll, balance-reply dwell) with step zooms on keypad ×2, Request-changed banner, Trusted Gateway Verdict card (Verified match + BANK_COMMITTED_EXECUTION), bank card (TEMP_BLOCKED) and case card; Moment 4 zooms the populated Warm Transfer Packet. Callout cards match the current cue topic at every midpoint (incl. the cross-call continuity card under its own narrated cue) |
| Edge integrity | v5 guarantees kept: step zooms (constant z, whole elements, +24px pad, windows in element gaps), no edge slicing, exactly one app status bar per frame (caption card, no phone frame), solid caption band, clause-boundary captions |
| Audio (measured) | **−15.92 LUFS integrated, −2.92 dBTP** (ffmpeg loudnorm); no silence >1.2s at −45dB |
| Numbers | Single consistent set: **217 tests** (11+22+4+52+87+15+26 by execution), 28 tooling checks, 200/200 soak, **38 cycles**, 11 languages / 12.24M sourced, trials 100/100 F1 0.80 labelled synthetic/not-human |
| Safety | No OTP/PIN/CVV digits (keypad dots / `[KEYPAD:****]` only; keypad pad digits are the pad itself); leakage 0, secrets 0; locked eval sets untouched. Gates: typecheck clean, 217/217 tests, e2e PASS |
| Review | Cycle 38 independent review (subq-savant-1.4-free, different from Cycles 36-37): **FAIL 7/10 (45/48 cues; P1 cue 20, P2 cues 15+33) → two fix rounds → confirmation PASS 10/10, 100% cues matched, 0 P1/P2**. Logged in `docs/REVIEWS.md` Cycle 38. v1-v5 kept in place |

### v6 timeline (final-cut seconds, after 0.35s crossfades)

| Beat | Start | Dur | Visual |
|---|---|---|---|
| n01 title | 0.0 | 5.2 | HTML animated title |
| n02 problem | 4.85 | 27.6 | Live footage full-frame (dimmed), stat-chip lower-third |
| n03 architecture | 32.1 | 30.7 | Live audit/friction full-frame (dimmed), 3-stage lower-third |
| n04 informational | 62.45 | 22.0 | Kernel take + step-zoom Why panel; caption card w/ gloss |
| n05 personalised | 84.1 | 18.6 | Kernel take + step-zoom maturity bubble, scroll tail; masked dots |
| n06 controlled action | 102.35 | 45.6 | Manual paced take: keypad/banner/verdict/bank/case step zooms, call-back + balance |
| n07 human transfer | 147.6 | 22.4 | Loan read → foreclosure refused → step-zoom Warm Transfer Packet |
| n08 comparison | 169.65 | 14.7 | Side panel (dimmed live app behind) |
| n09 results | 184.0 | 19.2 | Side panel over live dashboard (217 / 200/200 / 38) |
| n10 close | 202.85 | 6.0 | HTML closing card |

Known honest limits: agent voice is scripted Edge-TTS glimpses; caption strip covers panel footnotes while a cue is active (P3, reviewer-noted); takes are 20fps conformed to 30fps; step zooms cut-land via 0.3s sub-xfades (deliberate: eased sweeps sliced neighbouring UI); title/close are animated HTML cards.

## v5 (superseded, kept in place)

| Field | Value |
|---|---|
| File | `docs/final/AUreka-demo-final-v5.mp4` (+ `.srt`, embedded `mov_text`, burned clause captions on a solid band) |
| Length | 179.8s (3m00s): within the 2:50-3:30 target |
| Resolution / codec | 1920×1080, 30fps, H.264 + AAC; sha256 `3b8102d3c094c42c6993688c11854f377e3b667eed3faa347494ad2715bb30d9` |
| Voice | Microsoft Edge neural TTS (Prabhat narration; Neerja agent glimpses, tempo-fitted ×1.35-1.4 where noted in Cycle 37), **0 ElevenLabs spend** |
| Structure | Title (5.2s) → problem/architecture lower-thirds → four required moments → comparison/results side panels → outro (6.0s). Full-cover total 11.2s |
| App share (frame-measured) | **94.4% app-present** (independent reviewer: 85/90 frames every-2s purple-cover classification, median share 87%). Author coverage geometry agrees (~93% of 1fps frames ≥50% app; only title/outro full-cover). Cards: problem 16%, differentiators 35%, results 30% of frame (≤40%) |
| Edge integrity (v5 focus) | No zoom rect slices a visible text box: overlay beats are full-frame z=1 (dimmed/softened app behind cards, eq −0.18 / sat 0.8 / boxblur); clip zooms are STEP zooms (constant z, sub-xfades only: no ease/creep sweep) with windows placed in element gaps (x[21,981] why/request-changed, x[0,985] maturity keeping Send Turn whole, x[925,1920] packet) + ≤14px pan drift; verdict is box-only at z=1 ending inside the committed moment. Builder throws if a padded box exceeds its zoom window. Verified at every previously-flagged timestamp (0:16, 0:22, 0:28.5, 1:14.8, 1:31.6, 1:54.2, 2:26) by author + independent reviewer |
| Caller view | Caption card (no phone frame/status bar/keypad grid) docked bottom-left, opaque, English gloss under Hindi captions, exactly one app status bar per frame; never reaches policy column |
| Captions | Full-width strip (82% opaque black, gated to cue windows) + ASS back-colour 90% opaque; clause-boundary breaks only (sentence/comma/semicolon/colon), balanced splits, <1.1s cues merged (44 cues, max 77 chars, min 1.45s, ≤2 lines × ≤42 chars) |
| Audio (measured) | **−16.00 LUFS integrated, −2.92 dBTP** (ffmpeg loudnorm); longest silence 1.03s (all joins ≤1.2s); agent clips lock at claimed times (cross-correlation 0.23-0.95 tempo-aware templates), zero audible overlaps |
| Numbers | Single consistent set: **217 tests** (11+22+4+52+87+15+26 by execution), 28 tooling checks, 200/200 soak, 36 cycles, 11 languages / 12.24M sourced, trials 100/100 F1 0.80 labelled synthetic/not-human |
| Safety | No OTP/PIN/CVV digits (keypad dots / `[KEYPAD:****]` only); token grep 0 (pinggy/OFFLINE_DEV/DEGRADED/Operator Token/unavailable); leakage 0, secrets 0; locked eval sets untouched |
| Review | Cycle 37 independent judge review (grok-4.7, different from Cycle 36's muse-ember): **FAIL 7.5/10 (one P1: edge slicing) → fixes → confirmation PASS 9.0/10, 0 P1/P2**. Logged in `docs/REVIEWS.md` Cycle 37. v1-v4 kept in place |

### v5 timeline (final-cut seconds, after 0.35s crossfades)

| Beat | Start | Dur | Visual |
|---|---|---|---|
| n01 title | 0.0 | 5.2 | HTML animated title |
| n02 problem | 4.85 | 27.6 | Live footage full-frame (dimmed), stat-chip lower-third |
| n03 architecture | 32.1 | 30.7 | Live audit/friction full-frame (dimmed), 3-stage lower-third |
| n04 informational | 62.45 | 20.7 | Kernel take + step-zoom Why panel; caption card w/ gloss |
| n05 personalised | 82.8 | 18.6 | Kernel take + step-zoom maturity bubble, scroll tail; masked dots |
| n06 controlled action | 101.05 | 23.0 | Recovery preset: request-changed step-zoom + verdict box-only |
| n07 human transfer | 123.7 | 17.0 | Loan read → foreclosure refused → step-zoom Warm Transfer Packet |
| n08 comparison | 140.35 | 14.7 | Side panel (dimmed live app behind) |
| n09 results | 154.7 | 19.4 | Side panel over live dashboard (217 / 200/200 / 36) |
| n10 close | 173.75 | 6.0 | HTML closing card |

Known honest limits: agent voice is scripted Edge-TTS glimpses (tempo-fitted ×1.35-1.4 in n05/n07; one clean clip per reply cluster); caption strip covers panel footnotes while a cue is active (P3, reviewer-noted); takes are 20fps conformed to 30fps; step zooms cut-land via 0.3s sub-xfades rather than eased camera moves (deliberate: eased sweeps sliced neighbouring UI).

## v4 (superseded, kept in place)

| Field | Value |
|---|---|
| File | `docs/final/AUreka-demo-final-v4.mp4` (+ `.srt`, embedded `mov_text`, burned clause captions ≤2 lines) |
| Length | 191.3s (3m11s): within the 3:00-3:40 target |
| Resolution / codec | 1920×1080, 30fps, H.264 + AAC; sha256 `aae52fc8d721a2d9da97d7eda81e39a76823718cff258a7824d5e6bca5172eb6` |
| Voice | Microsoft Edge neural TTS (Prabhat narration +6%; Neerja agent glimpses): **0 ElevenLabs spend**, reserve untouched; no Sarvam/Google keys |
| Structure | Title (5.8s) → problem/architecture lower-third callouts over live footage → four required moments → comparison/results side panels over live audit/friction footage → outro (6.5s). Full-cover cards total 12.3s (≤25s spec); panels ≤40% of frame with sharp app moving behind |
| App share (frame-measured) | **93.7% of 1fps-sampled frames are ≥50% app-visible** (179/191; coverage-geometry method: overlay rects from builder plans: lower-third band 1488×230 = 16.5% of frame, side panels 1050×560 = 28.4%, phone dock 340×697 = 11.4%; only title/outro are full-cover). Independent reviewer (purple-cover pixel classification over 64 grid frames) measured 93.8% app-present on the same cut |
| Clean recording surface | Recording mode (`?record=1`) hides the whole dev surface in-app: provider pills/budget/Operator Token/Kill Switch/Reset Bank/selects, DEGRADED + error banners, scenario bar, DPDP erasure card, anchor file path, OTel OFFLINE_DEV footnote; `demoSafeLabel` strips `OFFLINE_DEV` from proposal/policy/inspector labels in recording renders (normal app renders unchanged; guard tests in web suite). Takes recorded in Kernel **kiosk** sessions: no browser chrome/URLs in any frame. Visual grep of sampled frames for `pinggy` / `OFFLINE_DEV` / `DEGRADED` / `Operator Token` / `unavailable` = **0 hits** (author + independent reviewer) |
| Highlights | Boxes snap to element rects +12px: DOM rects captured live at record time (request-changed `[64,35,875,125]`, verdict card `[1020,0,828,183]`) and native-frame border measures (Why card `[64,649,875,151]`, maturity bubble `[81,218,777,97]`, borders exactly reproduce the prior DOM rect, Warm Transfer Packet `[1020,468,828,148]`). Builder geometrically verifies phone ∩ highlight = ∅ at 0.25s sampling; all five holds pixel-verified, 0 phone-present overlaps |
| Caller view | Phone mockup docked bottom-left, 100% opaque (slide-only, no alpha fade), English gloss line under every Hindi/Hinglish caption, touch ripples only (no desktop cursor anywhere: recording CSS); right edge x=384 never reaches the policy column (x≥1000) |
| Numbers | Single consistent set everywhere (card, narration, captions): **217 tests** (counted by execution: bank 11 + kb 22 + audit 4 + gateway 52 + voice 87 + server 15 + web 26), 200/200 degraded-soak calls, 36 documented review cycles. Synthetic speech trials labelled synthetic/not-human (100/100 completed, mean token-F1 0.80: completion is not accuracy) |
| Motion / silence (measured) | 0 blank seconds, 0 dull seconds (min Laplacian variance 173 across 191 1fps samples); longest near-static run 1s (<0.35) / 2s (<2.0); silence joins ≤2.23s (−35dB); dissolves 0.35s beat / 0.3s sub-join (10.5 / 9 frames) |
| Safety | No OTP/PIN/CVV digits anywhere (keypad dots only; `[KEYPAD:****]` in transcript); leakage 0, secrets 0; locked eval sets untouched. Gates: typecheck clean, 217/217 tests, e2e PASS |
| Review | Cycle 36 independent judge review (muse-ember-1.1-free, different from Cycle 35's subq-savant): **FAIL 7.0/10 → fixes → confirmation PASS 9.0/10, 0 P1/P2** (verdict-box slicing, agent-clip overlaps, anchor-path leak, all fixed and independently confirmed). Logged in `docs/REVIEWS.md` Cycle 36. v1/v2/v3 kept in place |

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

Known honest limits: agent voice is scripted Edge-TTS glimpses (tempo-fitted ×1.35-1.4 in n05/n07; one clean clip per reply cluster after the Cycle 36 overlap fix, dropped clips a04a/a05b/a07a documented in REVIEWS.md); takes are 20fps recordings conformed to 30fps; the verdict drawbox window is brief (~0.6s) because the preset resets to call 2 immediately after the committed execution; burned captions sit over the lower UI by design; title/close are animated HTML cards (12.3s of full-cover total).

## v3 (superseded, kept in place)

| Field | Value |
|---|---|
| File | `docs/final/AUreka-demo-final-v3.mp4` (+ `.srt`, embedded `mov_text`, burned clause captions ≤2 lines × ~42 chars) |
| Length | 210.2s (3m30s): within the 3:30-4:00 target |
| Resolution / codec | 1920×1080, 30fps, H.264 + AAC |
| Voice | Microsoft Edge neural TTS `en-IN-PrabhatNeural` at +6% rate (free; narration-only film: no in-demo agent audio is demonstrated) |
| Spend | **0 ElevenLabs units**; reserve untouched. No Sarvam/Google keys used |
| Structure | Title → problem (lower-third callouts over live footage) → architecture (lower-third over live footage) → four required moments (informational, personalised, controlled action + recovery, human transfer) → comparison → results → close |
| App footage (frame-measured) | **66.7% of 1fps-sampled frames** classified app-visible-unblurred by a strict pixel classifier (white workspace >28% + plum app accents >0.4% + Laplacian sharpness ≥40; 140/210 frames). At plum >0.2% the same frames measure 79.2%: zoomed app crops undercount because anti-aliased plum text falls outside the strict plum range. Independent reviewer measured 79.5% strict / 82.9% loose on the same cut. By editor timeline, app-behind beats (incl. overlay/panel beats over sharp live footage) are 87.6% of gross runtime. Pure full-frame interaction is the four moment beats (~40% of runtime) |
| Blur/blank/motion (measured) | 0 blank seconds, 0 dull/blurred seconds (min Laplacian variance 168 across 210 1fps samples), longest near-static run 2s at author threshold (<0.35 mean diff) / 3s at reviewer threshold (<2.0); joins measure 1.3-2.4s silence (longest gap 2.8s at title→problem, reviewer settings −35dB) |
| App footage source | Fresh native 1920×1080 Kernel cloud-browser takes in **recording mode** (`?record=1`): `docs/presentation/final-video/takes/`: visible cursor (dashboard lane only), real clicks/typing/scrolling; secure-keypad hint reads “digits go straight to the gateway. Never spoken.” and Test-Rule OTP controls are not rendered |
| Highlights | Smooth eased zooms (2.0-2.5×, in/hold-creep/out) onto Why panel, maturity read, request-changed banner, verified-match receipt, and the TRANSFER verdict card; orange drawboxes during holds. Builder geometrically verifies phone bbox ∩ highlight bbox = ∅ (0.25s sampling); frame check found orange present in every hold with 0 phone-present overlaps |
| Caller view | Animated phone mockup with touch ripples on the keypad (no desktop cursor on the phone); slides away before every highlight. Moment-title chips at each required moment |
| Voice mix | Narration (Prabhat) plus eight foregrounded agent-voice turns (Neerja, distinct voice) at reply-appearance times, narration ducked −13dB under them, cross-correlation confirmed present/dominant at all eight marks in Cycle 35 confirmation |
| Script | `narration-v3.json` (10 beats): intro extended with sourced problem framing; comparison+results shortened to ~37s total over live audit/friction footage; n09 cites 213 tests / 35 review cycles (Cycle 35 logged in `docs/REVIEWS.md`) |
| Safety | No OTP/PIN/CVV digits anywhere (frames, captions, audio). Recording mode + guard test (`containsCodeHint`, web suite) fail the build if a recording-mode DOM shows a 4-6 digit code hint. Note on the v2 review's quoted “use 1234” hint: that string exists nowhere in source (grep) and was not seen in sampled v1/v2 keypad frames (actual hint: “No verification request yet. Digits stay hidden.” / purpose label only): recording mode was added regardless and all takes re-recorded |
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

`docs/final/AUreka-demo-final-v2.mp4` (224.9s): scored 6/10 by independent frame review (OTP-hint claim, phone occlusion, no zooms, 62% slides). Its Cycle 33 review (PASS 7.5/10 on the then-current findings) is in `docs/REVIEWS.md`. v2 details below the fold of git history; see Cycle 33 entry.

## v1 (superseded, kept in place)

`docs/final/AUreka-demo-final.mp4` (231.8s): slice-based cut, 5.5/10 frame review. See Cycle 32.
