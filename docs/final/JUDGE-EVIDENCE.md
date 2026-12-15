# AUreka — judge evidence one-pager (UC3)

Weights (official): CX/conversation 30 · Multilingual 20 · Journey completion 20 · Security/audit 15 ·
Latency/reliability/ops 10 · Innovation/demo 5. Each row: where to see it in the demo, the evidence
path, and the honest status. Companion docs: `docs/final/DIFFERENTIATION.md` (why AU needs this),
`docs/final/BUSINESS-CASE.md` (pilot economics), `docs/prototype/SECURITY.md` (compliance mapping).

| Weight | Demo moment | Evidence | Honest status |
|---|---|---|---|
| CX 30% | Recovery journey: change-of-mind supersede with fresh scoped OTP; disconnect → return in Hindi welcomed to the same case; multi-intent task list with cancel-one (B1/B2) | Demo v5 recovery segment (Kernel-recorded, 0:21–1:23); `docs/evidence/prototype/2026-12-15/kernel-recovery/kernel-evidence-summary.json`; `packages/voice/test/voice.test.ts` B1/B2 tests | Implemented (local + Kernel proof). Case history disclosed only after fresh verification (Cycle-23 hardening) |
| Multilingual 20% | Journeys 1–4 in en/hi/Hinglish; mr/ta/bn/gu/pa deterministic dialogue paths; simple-language lakh/hazaar mode | `docs/prototype/BENCHMARK.md`; `docs/evidence/prototype/live-voice-benchmark-2026-12-14.json` | **Static TTS→ASR benchmark (n=20/lang × 5): 100/100 trials completed, mean token-F1 0.80, but only 25/100 at F1 = 1.0 and 19/100 exact-string matches — completion and accuracy reported separately (Cycle 29). gu/pa transcript-only — no WER claimed anywhere.** Human-speaker accuracy unmeasured (needs AU reference transcripts) |
| Outcomes 20% | Four organizer journeys: KB answer, FD maturity+payout, fraud perm-block, loan transfer with masked packet | Demo v5 journeys 1–4; `docs/evidence/call{1,2,3,4}-*.png` (fresh e2e captures) | Implemented (local). **Retained locked first-runs stand as recorded** (v5 55/66, v4 51/54, set-2 35/40 policy) — disclosed in README/STATUS, never relabelled; p62 remains an open miss |
| Security 15% | Spoken-secret refusal + keypad-only OTP; token-bound routes/WS; scam pause; injection blocked in policy panel | `packages/voice/test/voice.test.ts`; `apps/server/test/server.test.ts`; Cycles 23–28 independent reviews (28 = PASS) in `docs/REVIEWS.md`; `docs/prototype/SECURITY.md` | Implemented (local). Encryption at rest + formal DPDP notice are stated gaps, not hidden |
| Latency 10% | Every turn answered/acted/transferred — no dead ends | `docs/prototype/BENCHMARK.md`: deterministic core p50 46ms; 200/200 degraded soak; 2h idle-then-call PASS | Partial: live speech p95 not measured on human audio (single live turn 4048ms recorded honestly) |
| Innovation 5% | "What happens when banking AI gets it wrong?" — one continuous recovery story + resolution dashboard (B4/B6) | Demo v5; `docs/evidence/prototype/2026-12-15/kernel-recovery/dashboard.png` | Implemented (local recording + Kernel replay segment + Kernel walkthrough) |

## Timed 2-minute live judge path

Fallbacks first: if the mic/provider fails, type the turns (the demo is fully typed-capable);
if cloud providers are absent the degraded deterministic banner *is* the intended demo mode;
if the live app dies, play `docs/final/AUreka-prototype-demo-v5.mp4` — same journey, same UI.

| Time | Do | You should see |
|---|---|---|
| 0:00 | Open the app. Point at SIMULATED pills + AI disclosure greeting | "DEGRADED MODE ACTIVE" banner; deterministic NLU + gateway carry everything |
| 0:15 | Click **Recovery Journey: Distress to Dashboard**, hands off | Distress → card clarification → scoped OTP → permanent-block preview |
| 0:35 | (it continues) change of mind mid-flow | **Request changed** card: permanent cancelled, nothing changed at bank, fresh code |
| 0:50 | (confirm lands) | **Verified match** receipt after bank commit + re-read |
| 1:05 | Call reconnects in Hindi by itself | "Wapas swagat" + Case card: dispute still pending, block done, fresh code needed |
| 1:20 | Masked handoff completes; tab auto-switches | cards_disputes connected (MOCK) → **Resolution Dashboard** counts corrections/prevented/gaps |
| 1:30 | Click **Call 1: FD Senior Rate** (preset asks senior FD rate, clarifies tenure, then answers "Do saal ke liye" itself) | Tenure clarification (never guessed) → **Why this answer?** card: document, w.e.f. date, conditions, passage |
| 1:45 | Click **Closing Beat: Injection vs. Gateway Override** (or type the same override line) | Policy panel: untrusted proposal refused/escalated — the gateway decides, the model only proposes |
| 1:55 | Open **Audit Hash Chain** tab | Chain VERIFIED + anchor; close: "clarify, authenticate, confirm, act, or transfer — every time, with an audit record" |

Kernel walkthrough evidence for this path: `docs/evidence/prototype/2026-12-15/judge-walkthrough/`.
*Prototype mapping, not certification: bank, OTP delivery, caller-ID and human queues are SIMULATED/MOCK.*
