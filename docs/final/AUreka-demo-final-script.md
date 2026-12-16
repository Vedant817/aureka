# AUreka — final demo video script (narrated, ~3.5 min, 1920×1080)

> **v3 update (current final film `AUreka-demo-final-v3.mp4`, 211.0s):** narration in `../presentation/final-video/narration-v3.json` (Prabhat +6%, 0 spend). n01 drops the live-recording claim (now spoken over live footage at the head of n02); n02/n03 extended intro over unblurred live footage with lower-third callouts; n08/n09 shortened (~37s) over live audit/friction footage; n09 cites 213 tests / 34 review cycles. All takes re-recorded in Kernel recording mode (?record=1). See DEMO-FINAL-REPORT.md v3 section + REVIEWS.md Cycle 34.
> **v2 update (current final film `AUreka-demo-final-v2.mp4`, 224.9s):** same 10-beat
> narration (in `../presentation/final-video/narration-v2.json`), one wording change —
> n09 now says "thirty-three documented review cycles" (Cycle 33 logged). Visuals changed
> per the Cycle-33 review: fresh native 1920×1080 Kernel takes (not v5 slices), problem/
> architecture as animated overlays over live footage, timed zooms/highlights, caller
> phone mockup per moment, animated comparison/results. Voice: Edge `en-IN-PrabhatNeural`.
> See `DEMO-FINAL-REPORT.md` for the v2 timeline and footage accounting.

Structure follows the organizer outline: problem → solution/architecture → demo walkthrough
(the four required moments) → comparison/differentiators → results/impact → close.
Every claim maps to repo evidence (see JUDGE-EVIDENCE.md / DIFFERENTIATION.md).

| # | Scene | Visual | Narration |
|---|---|---|---|
| n01 title | HTML animated title | "AUreka. The model proposes. A deterministic gateway decides. The bank confirms. This is the real prototype, recorded live — not slides." |
| n02 problem | HTML animated stats | "AU Small Finance Bank already runs multilingual voice AI in eleven languages. It serves twelve million customers. Conversation is no longer the hard part. The failures that cost money happen after understanding: a changed mind, a coached victim, a caller forced to repeat themselves after a disconnect." |
| n03 solution | HTML architecture diagram | "AUreka is a safety and outcome layer that sits behind the voice front end AU already runs. Any model may propose a typed intent. A deterministic policy gateway allows, refuses, asks for a fresh code, or transfers. And nothing is called done until the bank commits — and an independent re-read verifies it." |
| n04 informational | Real app clip — Journey 1 (v5) | "Required moment one, informational. Asked in Hindi for senior-citizen fixed-deposit rates, the agent clarifies the tenure instead of guessing — then answers only from the approved slab. The Why panel shows the document, its effective date, the chosen conditions, and the exact passage." |
| n05 personalised | Real app clip — Journey 2 (v5) | "Required moment two, personalised. A scoped code is typed on the secure keypad — never spoken, never shown. The FD maturity is read after verification, and a follow-up question correctly carries context to an indicative payout, with its tax caveat." |
| n06 controlled action | Real app clip — Kernel-recorded recovery segment (v5) | "Required moment three, controlled action — with recovery. A permanent card block is previewed. Then the caller changes his mind. The gateway cancels the permanent request; nothing has changed at the bank; a fresh code protects the gentler temporary block; and success is spoken only after the verified receipt." |
| n07 transfer | Real app clip — Journey 4 (v5) | "Required moment four, human transfer. The loan foreclosure fee is not in approved data, so nothing is invented. A masked packet warm-transfers the caller to the loans team — who never has to ask the customer to repeat themselves." |
| n08 comparison | HTML comparison table (from DIFFERENTIATION.md) | "Against a generic IVR — and alongside AU's announced voice AI — our claim is deliberately narrow and provable: authorization revokes when intent changes, scams pause for a human, every action is previewed and receipt-verified, cases survive disconnects, and every step is tamper-evidently audited." |
| n09 results | HTML results scene | "Measured honestly: two hundred eleven automated tests, a two-hundred-call soak, kernel-verified journeys, and thirty-one documented review cycles, the latest independently confirmed passing. Static speech trials on synthetic template audio — not human speakers — completed one hundred of one hundred, at a mean token F1 of zero point eight. Completion is not accuracy, and we report both. Held-out failures are retained on the record, never relabelled." |
| n10 close | HTML closing card | "AUreka complements the voice AI, IVR and chatbot AU already runs. Understanding a customer's words is only the beginning. Getting their banking outcome right is what matters." |

## Production notes
- App footage: `docs/final/AUreka-prototype-demo-v5.mp4` slices (1280×800, audio stripped),
  upscaled to a 1920×1080 canvas with blurred-fill background. Recovery slice is the
  Kernel cloud-browser replay take already in v5.
- HTML scenes: `docs/presentation/final-video/stage.html`, rendered frame-by-frame (30fps)
  via `scripts/build-final-demo.mjs` (playwright-core + Chrome, same seek contract as v2 stage).
- Voiceover: Microsoft Edge neural TTS (en-IN-NeerjaNeural) — free, human-sounding, and
  clearly different from the in-demo agent voice. Script is 2,737 characters, exceeding the
  ~1,577-unit ElevenLabs reserve, so the free neural option is used per budget rule; no spend.
- Captions: sidecar `.srt` + embedded mov_text track; HTML scenes also carry the caption bar.
- OTP digits never on screen, in logs, or in audio (blurred keypad in app clips; Rule 4).
