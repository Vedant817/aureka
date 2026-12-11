# AUreka Prototype STATUS — live checklist

Last updated: 11 Dec 2026, 16:11 IST · Last commit: `aecfe21` (pushed, master in sync) ·
Deadline: 20 Dec 2026 18:29 UTC (23:59 IST) · Internal freeze: 19 Dec 23:59 IST ·
Full trace: [REQUIREMENTS-TRACE.md](REQUIREMENTS-TRACE.md) · Historical gates: `docs/STATUS.md` (strict gate still red, failures retained).

Next step: (1) seeded deterministic synthetic generator (100 customers / ~1,742 txns + edge cases)
behind the existing official loader; then (2) public-AU KB rebuild with URL+fetch-date citations.

## Done (verified locally unless noted)
- [x] UC3 PDF re-read; REQUIREMENTS-TRACE.md + this STATUS.md created (11 Dec)
- [x] Gateway: LLM-proposes/gateway-decides, intent-scoped OTP, confirmations, kill switch, fault matrix
- [x] Audit: hash chain + HMAC anchor + `verify-chain`; friction store
- [x] Mock bank loader (official Excel adapter, zero code change) + account→card mapping; card controls idempotent
- [x] Voice: ElevenLabs Scribe/TTS live smoke (1 turn, 4048ms server-first-body — target context only), barge-in local, keypad privacy tests
- [x] UI: 4 journeys local Edge E2E + axe 4-widths clean; explainer animation embedded in deck (aecfe21)
- [x] Leakage check (4-gram+Jaccard, 6 locks) + secret scan wired as pre-commit

## In progress / next (in order)
- [ ] Synthetic generator: seeded, deterministic, 100 customers, ~1,742 txns, reserved fake mobiles, edge cases (dormant, overdue EMI, blocked card, multi-card, FD maturing soon), SIMULATED everywhere; fixture test for official adapter
- [ ] KB rebuild from public AU pages (CASA/TD, loans, MF/insurance/3-in-1, rates) w/ source URL + fetch date/chunk; unconfirmed rate → check-and-report/transfer
- [ ] Robustness: supervisor restart/backoff, global unhandled-rejection handler, per-provider circuit breakers + deterministic fallback, timeouts/retries+jitter audit, docker compose one-command, readiness endpoint
- [ ] Degraded modes explicit in UI (no LLM / no TTS / no ASR) with live-mode banner; confirm deterministic-only completes 4 journeys
- [ ] Audio benchmark: ElevenLabs TTS generated calls en/hi/Hinglish + ≥2 more Indian langs, noise/accent variants, honest ASR accuracy; TTFR/turn p50-p95 per lang, backend wait, cost/call → `docs/prototype/BENCHMARK.md`
- [ ] LLM free comparison first-run: Ollama 7–9B quant vs current 4B vs ElevenLabs Agents (only if credit cost proven ≤ budget); no Sarvam/Gemini runtime
- [ ] Soak: 200+ scripted calls + 2h idle-then-call, zero crashes, memory bound; results saved
- [ ] Kernel cloud-browser evidence per flow (screenshots/axe/console/HAR) under `docs/evidence/prototype/2026-12-11/<flow>/`
- [ ] Jury UI polish (live call, lang tags, decision timeline, digit-free keypad, audit-chain viewer, analytics; WCAG 2.2 AA)
- [ ] Submission package script + clean-dir unzip/run verify; demo script; 3–4 min real-voice demo video; deck results slide
- [ ] Per-commit gate: typecheck, lint, tests, `check:leakage`, secret scan, review pass (CodeRabbit/equivalent) → `docs/REVIEWS.md`

## BLOCKED
- BLOCKED(tooling): `ollama` not installed on this PC (11 Dec probe) — needed for local LLM comparison; install or record fallback.
- BLOCKED(tooling/billing): `cloudflared` absent; Kernel sessions via tunnel only while testing, close after; do not start if billing uncertain. Browserbase BLOCKED(auth) (owner sign-in + Free/no-card confirm pending) — zero sessions so far.
- BLOCKED(quota): Groq 99/100 calls used (see docs/STATUS.md ledger); NVIDIA/Ollama Round-3 first-runs logged (2/8 each) — report as-is.
- BLOCKED(external): official AU pack (Excel/KBs/recordings) absent — assumed never arrives; synthetic + adapter path proceeds.

## Flagged for Vedant (do not quietly fix)
- Escalation-scoring: correct handoff counted as failure (set-2 proxies, v3 h04/h49, v5 p62/p63); invented card suffixes in test cases. Breakdowns in `docs/SCENARIO-LIVE-FIRST-RUN.md` / `docs/STATUS.md`.
- Runtime LLM choice: currently NVIDIA free proposer selected; master goal requires Ollama 7–9B-quant vs 4B comparison (and no Sarvam/Gemini). Needs a recorded decision after first-run numbers.
- v5 strict gate remains red incl. p06 reported leak-case flag — NEEDS VEDANT REVIEW before any harness/spec change.

## Preflight (11 Dec 2026 IST)
node v26.12.1 · npm 11.20.0 · docker 29.10.1 present · ollama absent · cloudflared absent.
Skills: none loaded this step (docs-only trace/status; browser/UI skills load at Kernel/UI steps).
Validation gate for this docs commit: `npm run check:leakage` + `npm run scan:secrets`.
